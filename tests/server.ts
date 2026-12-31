import { randomUUID } from "node:crypto";
import { ApiError, type Rec, type Session } from "../src/api";

/** The sync half of the contract: monotone revisions, atomic batches, 409s. */
export class Remote {
  workspace: string = randomUUID();
  rows = new Map<string, Rec>();
  cursor = 0;
  online = true;
  /** Accept the next push but lose the answer. */
  dropAnswer = false;
  pushes: Rec[][] = [];
  pulls: string[] = [];
  during?: () => void;
  put<T extends { id: string }>(kind: string, value: T) {
    const rec = {
      kind,
      id: value.id,
      rev: ++this.cursor,
      value,
    } as unknown as Rec;
    this.rows.set(kind + "/" + value.id, structuredClone(rec));
  }
  drop(kind: string, id: string) {
    const rec = { kind, id, rev: ++this.cursor, value: null } as Rec;
    this.rows.set(kind + "/" + id, rec);
  }
  value(kind: string, id: string) {
    return this.rows.get(kind + "/" + id)?.value as any;
  }
  session(over: Partial<Session> = {}): Session {
    return {
      id: randomUUID(),
      name: "Test",
      role: "write",
      temporary: false,
      workspace: this.workspace,
      expires: Date.now() + 1e9,
      todayEnabled: false,
      ...over,
    };
  }
  call = async (path: string, body?: any): Promise<any> => {
    if (!this.online) throw new ApiError(0, "offline");
    await Promise.resolve();
    if (!body) {
      const query = new URL(path, "http://x").searchParams;
      const since = Number(query.get("since"));
      this.pulls.push(path);
      return structuredClone({
        workspace: this.workspace,
        cursor: this.cursor,
        records: [...this.rows.values()]
          .filter(
            (r) =>
              r.rev > since &&
              (r.kind !== "chats" || query.get("chats") === "1"),
          )
          .sort((a, b) => a.rev - b.rev),
      });
    }
    const during = this.during;
    this.during = undefined;
    during?.();
    const { changes } = structuredClone(body);
    const at = (c: any) => this.rows.get(c.kind + "/" + c.id);
    const stale = changes.filter((c: any) => (at(c)?.rev ?? 0) !== c.base);
    if (stale.length)
      throw new ApiError(409, "conflict", {
        records: structuredClone(stale.flatMap((c: any) => at(c) ?? [])),
      });
    const records = changes.map(({ kind, id, value }: any) => {
      const rec = { kind, id, value, rev: ++this.cursor };
      this.rows.set(kind + "/" + id, rec);
      return rec;
    });
    this.pushes.push(records);
    if (this.dropAnswer) {
      this.dropAnswer = false;
      throw new ApiError(0, "offline");
    }
    return structuredClone({ cursor: this.cursor, records });
  };
}
