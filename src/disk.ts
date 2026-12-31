import type { Kind, Rec, Value } from "./api";

/** A local edit the server has not accepted yet. */
export type Pending = {
  kind: Kind;
  id: string;
  /** Revision the edit started from, and what the row said then. */
  base: number;
  was: Value | null;
  value: Value | null;
  seq: string;
  /** Last value put on the wire, in case the answer never arrived. */
  sent?: Value | null;
  /** The server's version, when only a person can choose between the two. */
  clash?: Rec;
};
export type Batch = {
  records: Rec[];
  pending: [string, Pending | null][];
  meta: [string, unknown][];
  files: [string, string | null][];
  /** Start over from the server's copy. */
  reset?: boolean;
};
export type Saved = {
  records: Rec[];
  pending: Pending[];
  meta: Map<string, unknown>;
};
export interface Disk {
  load(): Promise<Saved>;
  commit(batch: Batch): Promise<void>;
  file(id: string): Promise<string | undefined>;
  destroy(): Promise<void>;
  close(): void;
}
export const keyOf = (r: { kind: string; id: string }) => r.kind + "/" + r.id;

/** Temporary devices: everything goes when the page does. */
export function memoryDisk(): Disk {
  const files = new Map<string, string>();
  return {
    load: async () => ({ records: [], pending: [], meta: new Map() }),
    async commit(batch) {
      for (const [id, content] of batch.files)
        if (content === null) files.delete(id);
        else files.set(id, content);
    },
    file: async (id) => files.get(id),
    destroy: async () => files.clear(),
    close() {},
  };
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
const answer = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function openDisk(name: string): Promise<Disk> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      for (const store of ["records", "pending", "meta", "files"])
        req.result.createObjectStore(store);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.onversionchange = () => db.close();
  return {
    async load() {
      const tx = db.transaction(["records", "pending", "meta"]);
      const [records, pending, keys, values] = await Promise.all([
        answer<Rec[]>(tx.objectStore("records").getAll()),
        answer<Pending[]>(tx.objectStore("pending").getAll()),
        answer(tx.objectStore("meta").getAllKeys()),
        answer<unknown[]>(tx.objectStore("meta").getAll()),
      ]);
      return {
        records,
        pending,
        meta: new Map(keys.map((k, i) => [String(k), values[i]])),
      };
    },
    async commit(batch) {
      const tx = db.transaction(
        ["records", "pending", "meta", "files"],
        "readwrite",
      );
      const end = done(tx);
      const [records, pending, meta, files] = [
        "records",
        "pending",
        "meta",
        "files",
      ].map((s) => tx.objectStore(s));
      if (batch.reset) records.clear();
      for (const r of batch.records) records.put(r, keyOf(r));
      for (const [k, p] of batch.pending)
        if (p) pending.put(p, k);
        else pending.delete(k);
      for (const [k, v] of batch.meta) meta.put(v, k);
      for (const [k, v] of batch.files)
        if (v === null) files.delete(k);
        else files.put(v, k);
      await end;
    },
    file: (id) =>
      answer<string | undefined>(
        db.transaction("files").objectStore("files").get(id),
      ),
    async destroy() {
      db.close();
      await dropDisk(name);
    },
    close: () => db.close(),
  };
}
export const dropDisk = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    // Another tab still holds it; the deletion runs once that tab lets go.
    req.onblocked = () => resolve();
  });
