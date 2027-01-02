import {
  ApiError,
  away,
  type api as Api,
  type Kind,
  type Rec,
  type Session,
  type Value,
} from "./api";
import { keyOf, type Batch, type Disk, type Pending } from "./disk";
import { merge, same } from "./merge";

type Pull = { workspace: string; cursor: number; records: Rec[] };
type Push = { cursor: number; records: Rec[] };
export type Clash = Pending & { clash: Rec };
export type Status = {
  state: "idle" | "syncing" | "offline" | "error" | "full";
  at: number;
  error?: string;
};
const kinds: readonly string[] = [
  "daily",
  "tasks",
  "notes",
  "boards",
  "schedule",
  "loans",
  "items",
  "meetings",
  "files",
  "chats",
] satisfies Kind[];
const batchLimit = 24 * 1024 * 1024;
export const fileLimit = 20 * 1024 * 1024;

// One malformed row must not take a page down with it.
const text = (v: Value, ...keys: string[]) =>
  keys.every((k) => typeof v[k] === "string");
const sound: Record<Kind, (v: Value) => boolean> = {
  daily: (v) => text(v, "day", "title"),
  tasks: (v) =>
    text(v, "title", "body", "stage", "area") &&
    Array.isArray(v.files) &&
    Array.isArray(v.reminders),
  notes: (v) => text(v, "body") && Array.isArray(v.files),
  boards: (v) => text(v, "name"),
  schedule: (v) =>
    text(v, "title", "body", "day", "kind") && Array.isArray(v.minutesBefore),
  loans: (v) =>
    text(v, "platform", "title", "currency", "body") &&
    /^[A-Z]{3}$/.test(v.currency as string) &&
    Array.isArray(v.installments),
  meetings: (v) =>
    text(v, "title", "summary") &&
    Array.isArray(v.lines) &&
    Array.isArray(v.notes) &&
    Array.isArray(v.actions) &&
    !!v.speakers &&
    typeof v.speakers === "object",
  items: (v) => text(v, "name"),
  files: () => true,
  chats: (v) => text(v, "content"),
};

/**
 * Every row is the server's last known version plus, at most, one local edit
 * on top. Edits show at once, survive restarts, and leave only when the server
 * has accepted exactly what was sent.
 */
export class Engine {
  private records = new Map<string, Rec>();
  private pending = new Map<string, Pending>();
  private meta = new Map<string, unknown>();
  private dirty = {
    records: new Set<string>(),
    pending: new Set<string>(),
    meta: new Set<string>(),
    files: new Map<string, string | null>(),
    reset: false,
  };
  private cache = new Map<Kind, unknown[]>();
  private subs = new Set<() => void>();
  private writing: Promise<void> = Promise.resolve();
  private flushTimer?: ReturnType<typeof setTimeout>;
  private syncTimer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private channel?: BroadcastChannel;
  private stopped = false;
  /** Failed attempts since the server last answered. */
  private misses = 0;
  private again = false;
  version = 0;
  status: Status = { state: "idle", at: 0 };

  constructor(
    public session: Session,
    private disk: Disk,
    private call: typeof Api,
    private name?: string,
  ) {}

  async start() {
    await this.load();
    if (this.name && typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(this.name);
      this.channel.onmessage = () => void this.follow().catch(() => {});
    }
  }
  private async load() {
    const saved = await this.disk.load();
    this.records = new Map(saved.records.map((r) => [keyOf(r), r]));
    this.pending = new Map(saved.pending.map((p) => [keyOf(p), p]));
    this.meta = saved.meta;
    this.status = { ...this.status, at: Number(saved.meta.get("at")) || 0 };
    this.changed();
  }
  /** Another tab saved something. */
  private async follow() {
    await this.flush();
    if (!this.stopped && !this.unsaved()) await this.load();
  }
  /** Stop for good. Nothing is written after this resolves. */
  async stop() {
    clearTimeout(this.syncTimer);
    await this.flush().catch(() => {});
    this.stopped = true;
    this.channel?.close();
  }
  async destroy() {
    this.stopped = true;
    clearTimeout(this.syncTimer);
    clearTimeout(this.flushTimer);
    this.channel?.close();
    await this.writing.catch(() => {});
    await this.disk.destroy();
  }

  // —— reading ——
  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  };
  private changed(kind?: Kind) {
    if (kind) this.cache.delete(kind);
    else this.cache.clear();
    this.version++;
    this.subs.forEach((f) => f());
  }
  private setStatus(next: Partial<Status>) {
    this.status = { ...this.status, error: undefined, ...next };
    this.version++;
    this.subs.forEach((f) => f());
  }
  get<T = Value>(kind: Kind, id: string): T | undefined {
    const k = kind + "/" + id;
    const p = this.pending.get(k);
    return ((p ? p.value : this.records.get(k)?.value) ?? undefined) as
      T | undefined;
  }
  /** Every row of a kind, trashed ones included, oldest first. */
  list<T>(kind: Kind): T[] {
    let rows = this.cache.get(kind);
    if (!rows) {
      const found = new Map<string, Value>();
      for (const [k, r] of this.records)
        if (r.kind === kind && r.value) found.set(k, r.value);
      for (const [k, p] of this.pending)
        if (p.kind === kind)
          if (p.value) found.set(k, p.value);
          else found.delete(k);
      rows = [...found.values()]
        .filter(sound[kind])
        .sort(
          (a, b) =>
            (Number(a.created) || 0) - (Number(b.created) || 0) ||
            (a.id < b.id ? -1 : 1),
        );
      this.cache.set(kind, rows);
    }
    return rows as T[];
  }
  setting<T>(key: string): T | undefined {
    return this.meta.get(key) as T | undefined;
  }
  set(key: string, value: unknown) {
    this.meta.set(key, value);
    this.dirty.meta.add(key);
    this.version++;
    this.subs.forEach((f) => f());
    this.schedule();
  }
  /**
   * Conversations are private to this device unless turned on. The server leaves
   * them out by default, so turning them on reads everything once: the cursor
   * has already passed any that were written meanwhile.
   */
  syncChats(on: boolean) {
    this.set("chats", on);
    this.set("chatsDue", on ? crypto.randomUUID() : undefined);
    this.soon(0);
  }
  get active() {
    return !this.stopped;
  }
  get canEdit() {
    return this.session.role !== "read";
  }
  private sendable(p: Pending) {
    return !p.clash && (p.kind !== "chats" || !!this.setting("chats"));
  }
  /** Edits still to be sent. */
  get waiting() {
    let n = 0;
    for (const p of this.pending.values())
      if (p.kind !== "chats" || this.setting("chats")) n++;
    return n;
  }
  get clashes(): Clash[] {
    return [...this.pending.values()].filter((p): p is Clash => !!p.clash);
  }

  // —— writing ——
  private write(kind: Kind, id: string, value: Value | null) {
    if (kind === "meetings" || !this.canEdit || this.stopped) return;
    const k = kind + "/" + id;
    const old = this.pending.get(k);
    const rec = this.records.get(k);
    const base = old ? old.base : (rec?.rev ?? 0);
    // Created and removed before the server ever heard of it.
    if (!value && !base && old?.sent === undefined && !old?.clash)
      this.pending.delete(k);
    else
      this.pending.set(k, {
        ...old,
        kind,
        id,
        base,
        was: old ? old.was : (rec?.value ?? null),
        value,
        seq: crypto.randomUUID(),
      });
    this.dirty.pending.add(k);
    this.changed(kind);
    this.schedule();
    this.soon();
  }
  put<T extends { id: string }>(kind: Kind, value: T) {
    this.write(kind, value.id, value as unknown as Value);
  }
  change<T extends { id: string }>(kind: Kind, id: string, fn: (v: T) => void) {
    const row = this.get<T>(kind, id);
    if (!row) return;
    const next = structuredClone(row);
    fn(next);
    if (!same(row, next)) this.put(kind, next);
  }
  remove(kind: Kind, id: string) {
    if (!this.get(kind, id)) return;
    if (kind === "files") this.dirty.files.set(id, null);
    this.write(kind, id, null);
  }
  async addFile(id: string, content: string) {
    this.dirty.files.set(id, content);
    // The row must never exist without its content on disk.
    await this.flush();
    this.put("files", { id });
  }
  async file(id: string) {
    return this.dirty.files.get(id) ?? (await this.disk.file(id));
  }
  resolve(c: Clash, choice: "mine" | "theirs" | "both") {
    const k = keyOf(c);
    const p = this.pending.get(k);
    if (!p?.clash) return;
    const theirs = p.clash;
    if (choice === "mine") {
      this.pending.set(k, {
        ...p,
        base: theirs.rev,
        was: theirs.value,
        clash: undefined,
        sent: undefined,
        seq: crypto.randomUUID(),
      });
    } else {
      this.pending.delete(k);
      if (choice === "both" && p.value) {
        const id = crypto.randomUUID();
        this.put(p.kind, { ...p.value, id });
      }
    }
    this.dirty.pending.add(k);
    this.changed(p.kind);
    this.schedule();
    this.soon();
  }
  /** Edits left behind by an earlier pairing of this same browser. */
  async adopt(
    rows: Pending[],
    file: (id: string) => Promise<string | undefined>,
  ) {
    for (const p of rows) {
      const k = keyOf(p);
      if (this.pending.has(k)) continue;
      if (p.kind === "files" && p.value) {
        const content = await file(p.id);
        if (content === undefined) continue;
        this.dirty.files.set(p.id, content);
      }
      this.pending.set(k, p);
      this.dirty.pending.add(k);
      const rec = this.records.get(k);
      if (rec && rec.rev !== p.base) this.reconcile(rec);
    }
    this.changed();
    await this.flush();
  }

  // —— saving ——
  private unsaved() {
    const d = this.dirty;
    return (
      d.records.size + d.pending.size + d.meta.size + d.files.size > 0 ||
      d.reset
    );
  }
  private schedule() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush().catch(() => {}), 120);
  }
  flush(): Promise<void> {
    const next = this.writing
      .catch(() => {})
      .then(async () => {
        if (this.stopped || !this.unsaved()) return;
        const d = this.dirty;
        this.dirty = {
          records: new Set(),
          pending: new Set(),
          meta: new Set(),
          files: new Map(),
          reset: false,
        };
        const batch: Batch = {
          records: [...d.records].flatMap((k) => this.records.get(k) ?? []),
          pending: [...d.pending].map((k) => [k, this.pending.get(k) ?? null]),
          meta: [...d.meta].map((k) => [k, this.meta.get(k)]),
          files: [...d.files],
          reset: d.reset,
        };
        try {
          await this.disk.commit(batch);
        } catch (e) {
          // Keep it queued: the next save tries all of it again.
          for (const k of d.records) this.dirty.records.add(k);
          for (const k of d.pending) this.dirty.pending.add(k);
          for (const k of d.meta) this.dirty.meta.add(k);
          for (const [k, v] of d.files)
            if (!this.dirty.files.has(k)) this.dirty.files.set(k, v);
          this.dirty.reset ||= d.reset;
          this.setStatus({ state: "full" });
          throw e;
        }
        this.channel?.postMessage(0);
      });
    this.writing = next;
    return next;
  }

  // —— syncing ——
  private soon(wait = 1200) {
    clearTimeout(this.syncTimer);
    if (!this.stopped)
      this.syncTimer = setTimeout(() => void this.sync(), wait);
  }
  sync(): Promise<void> {
    return (this.running ??= this.exclusive(() => this.round()).finally(() => {
      this.running = undefined;
      if (this.again) this.soon(0);
      this.again = false;
    }));
  }
  /**
   * The network is back. A request that is just failing must not swallow this:
   * it is followed by a fresh one.
   */
  wake() {
    this.misses = 0;
    if (this.running) this.again = true;
    else void this.sync();
  }
  private exclusive(work: () => Promise<void>) {
    // One tab at a time, so two tabs never send the same edit twice.
    return this.name && typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request(this.name, work).then(() => {})
      : work();
  }
  private async round() {
    if (this.stopped) return;
    clearTimeout(this.syncTimer);
    this.setStatus({ state: "syncing" });
    try {
      let refusals = 0;
      for (;;) {
        // After a push this pulls from the cursor before it, so rows other
        // devices wrote in between are never skipped.
        await this.pull();
        if (this.stopped) return;
        const batch = await this.collect();
        if (!batch.length) break;
        const seqs = new Map(batch.map((p) => [keyOf(p), p.seq]));
        try {
          const res = await this.call<Push>("/sync", {
            workspace: this.session.workspace,
            changes: batch.map(({ kind, id, base, value }) => ({
              kind,
              id,
              base,
              value,
            })),
          });
          for (const rec of res.records) this.accept(rec, seqs);
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 409) throw e;
          const rows = e.body.records as Rec[] | undefined;
          if (!Array.isArray(rows) || ++refusals > 5) throw e;
          for (const rec of rows) this.apply(rec);
        }
        this.schedule();
      }
      this.misses = 0;
      const at = Date.now();
      this.meta.set("at", at);
      this.dirty.meta.add("at");
      await this.flush();
      this.setStatus({ state: "idle", at });
      // Edited after the last batch was gathered.
      if (
        this.canEdit &&
        [...this.pending.values()].some((p) => this.sendable(p))
      )
        this.soon();
    } catch (e) {
      if (this.stopped || this.status.state === "full") return;
      // Soon at first: connections often return a moment after they claim to.
      if (away(e)) this.soon(Math.min(45000, 1000 * 2 ** this.misses++));
      this.setStatus(
        away(e)
          ? { state: "offline" }
          : { state: "error", error: e instanceof Error ? e.message : "" },
      );
    }
  }
  private async pull() {
    const cursor = Number(this.meta.get("cursor")) || 0;
    const chats = this.setting("chats") ? "&chats=1" : "";
    const due = this.setting<string>("chatsDue");
    let res = await this.call<Pull>(
      "/sync?since=" +
        (!this.meta.get("meetingsV1") || (chats && due) ? 0 : cursor) +
        chats +
        "&meetings=1",
    );
    // The server went back in time: a backup was restored there.
    const rewound = res.cursor < cursor;
    if (rewound)
      res = await this.call<Pull>("/sync?since=0" + chats + "&meetings=1");
    if (this.stopped) return;
    if (res.workspace !== this.session.workspace)
      throw new Error("workspace changed");
    if (rewound) {
      // Chats that were not asked for are not missing, only left out.
      const missing = (p: { kind: Kind }) => p.kind !== "chats" || !!chats;
      for (const [k, r] of this.records) if (missing(r)) this.records.delete(k);
      this.dirty.records.clear();
      for (const k of this.records.keys()) this.dirty.records.add(k);
      this.dirty.reset = true;
      const present = new Set(res.records.map(keyOf));
      for (const [k, p] of this.pending) {
        if (!missing(p)) continue;
        if (!present.has(k)) {
          p.base = 0;
          p.was = null;
          p.clash = undefined;
        } else p.base = -1;
        this.dirty.pending.add(k);
      }
    }
    for (const rec of res.records) this.apply(rec);
    this.meta.set("meetingsV1", true);
    this.dirty.meta.add("meetingsV1");
    this.meta.set("cursor", res.cursor);
    this.dirty.meta.add("cursor");
    // Turned off and on again meanwhile: that asks for another full read.
    if (chats && due && this.setting("chatsDue") === due) {
      this.meta.set("chatsDue", undefined);
      this.dirty.meta.add("chatsDue");
    }
    if (res.records.length || rewound) {
      this.changed();
      // Rows and cursor land in one transaction.
      await this.flush();
    }
  }
  private apply(rec: Rec) {
    if (!rec || !kinds.includes(rec.kind) || !Number.isInteger(rec.rev)) return;
    if (rec.value && rec.value.id !== rec.id) return;
    const row = this.store(rec);
    if (row) this.reconcile(row);
  }
  /** Keep a server row; file contents go to disk, not memory. */
  private store(rec: Rec): Rec | undefined {
    const k = keyOf(rec);
    if ((this.records.get(k)?.rev ?? 0) > rec.rev) return;
    let row = rec;
    if (rec.kind === "files") {
      const mine = this.pending.get(k);
      if (!rec.value) {
        if (!mine?.value) this.dirty.files.set(rec.id, null);
      } else if (typeof rec.value.content === "string")
        this.dirty.files.set(rec.id, rec.value.content);
      row = { ...rec, value: rec.value && { id: rec.id } };
    }
    this.records.set(k, row);
    this.dirty.records.add(k);
    this.cache.delete(rec.kind);
    return row;
  }
  /** The server's row moved while an edit was waiting. */
  private reconcile(rec: Rec) {
    const k = keyOf(rec);
    const p = this.pending.get(k);
    if (!p || p.base === rec.rev) return;
    this.dirty.pending.add(k);
    this.cache.delete(rec.kind);
    if (same(p.value, rec.value)) {
      this.pending.delete(k);
      return;
    }
    const rebase = (value: Value | null) =>
      this.pending.set(k, {
        ...p,
        value,
        base: rec.rev,
        was: rec.value,
        sent: undefined,
        clash: undefined,
        seq: crypto.randomUUID(),
      });
    // Our own push got through but its answer was lost.
    if (p.sent !== undefined && same(p.sent, rec.value)) {
      rebase(p.value);
      return;
    }
    // A file never changes, it only comes and goes; the local intent stands.
    const next =
      rec.kind === "files"
        ? p.value
        : merge(rec.kind, p.was, p.value, rec.value);
    if (next === undefined) this.pending.set(k, { ...p, clash: rec });
    else if (same(next, rec.value)) this.pending.delete(k);
    else rebase(next);
  }
  private accept(rec: Rec, seqs: Map<string, string>) {
    const k = keyOf(rec);
    const p = this.pending.get(k);
    const row = this.store(rec);
    if (!p || !row || !seqs.has(k)) return;
    if (p.seq === seqs.get(k)) this.pending.delete(k);
    else
      this.pending.set(k, {
        ...p,
        base: rec.rev,
        was: row.value,
        sent: undefined,
      });
    this.dirty.pending.add(k);
    this.changed(rec.kind);
  }
  private async collect() {
    if (!this.canEdit) return [];
    // Attachments first: no device should see a note before its files.
    const queue = [...this.pending.values()]
      .filter((p) => this.sendable(p))
      .sort((a, b) => +(b.kind === "files") - +(a.kind === "files"));
    const batch: Pending[] = [];
    let size = 0;
    for (const p of queue) {
      let value = p.value;
      if (p.kind === "files" && value) {
        const content = await this.file(p.id);
        if (content === undefined) {
          // Nothing to send without its content.
          this.pending.delete(keyOf(p));
          this.dirty.pending.add(keyOf(p));
          continue;
        }
        value = { id: p.id, content };
      }
      const bytes = value ? JSON.stringify(value).length * 1.1 + 200 : 200;
      if (batch.length && (size + bytes > batchLimit || batch.length >= 500))
        break;
      size += bytes;
      // The row may have been edited again while a file was being read.
      const now = this.pending.get(keyOf(p));
      if (!now || now.seq !== p.seq) continue;
      const sent = { ...now, sent: now.value };
      this.pending.set(keyOf(p), sent);
      this.dirty.pending.add(keyOf(p));
      batch.push({ ...sent, value });
    }
    // Remember what is on the wire before it goes.
    if (batch.length) await this.flush();
    return batch;
  }
}
