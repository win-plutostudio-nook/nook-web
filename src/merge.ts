import type { Kind, Value } from "./api";

/** Deep equality that treats an absent field and undefined alike. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => same(x, b[i]))
    );
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)]))
    if (!same(x[k], y[k])) return false;
  return true;
}

// Fields that only make sense together move together: taking a stage from one
// device and a due date from another could describe a task neither one has.
const alone: Partial<Record<Kind, string[]>> = {
  tasks: ["title", "body", "files", "priority", "area", "noteIds"],
  notes: ["title", "body", "files", "pinned"],
  boards: ["name", "scene"],
  daily: ["title"],
  schedule: ["noteIds"],
  loans: ["platform", "title", "body", "alarm"],
  items: ["name"],
};

/**
 * Combine two edits of the same row when they touch different parts of it.
 * Returns undefined when a person has to choose.
 */
export function merge(
  kind: Kind,
  was: Value | null,
  mine: Value | null,
  theirs: Value | null,
): Value | null | undefined {
  if (same(mine, theirs)) return theirs;
  if (same(was, mine)) return theirs;
  if (same(was, theirs)) return mine;
  if (!mine || !theirs) return undefined;
  if (kind === "chats") return mergeChat(mine, theirs);
  const singles = alone[kind];
  if (!was || !singles || !same(mine.deleted, theirs.deleted)) return undefined;
  const parts = new Map<string, string[]>();
  for (const k of new Set([was, mine, theirs].flatMap(Object.keys))) {
    if (k === "updated") continue;
    const part = singles.includes(k) ? k : "";
    parts.set(part, [...(parts.get(part) ?? []), k]);
  }
  const out: Value = { ...theirs };
  for (const keys of parts.values()) {
    const differs = (x: Value, y: Value) => keys.some((k) => !same(x[k], y[k]));
    if (!differs(was, mine)) continue;
    if (differs(was, theirs) && differs(mine, theirs)) return undefined;
    for (const k of keys)
      if (mine[k] === undefined) delete out[k];
      else out[k] = mine[k];
  }
  if (typeof mine.updated === "number")
    out.updated = Math.max(mine.updated, Number(theirs.updated) || 0);
  return out;
}

type Said = { id: string; at: number };
// Messages are only ever added, so two copies of a chat are their union.
function mergeChat(a: Value, b: Value): Value | undefined {
  try {
    const [x, y] = [a, b].map((v) => JSON.parse(v.content as string));
    if (!Array.isArray(x.msgs) || !Array.isArray(y.msgs)) return;
    const [older, newer] = x.updated > y.updated ? [y, x] : [x, y];
    const msgs = new Map<string, Said>();
    for (const m of [...older.msgs, ...newer.msgs] as Said[]) msgs.set(m.id, m);
    const out = {
      ...older,
      ...newer,
      msgs: [...msgs.values()].sort((m, n) => m.at - n.at),
    };
    if (older.attachments || newer.attachments)
      out.attachments = { ...older.attachments, ...newer.attachments };
    // Someone kept talking after it was thrown away elsewhere.
    if (!x.deleted !== !y.deleted) {
      const [binned, kept] = x.deleted ? [x, y] : [y, x];
      if (kept.updated > binned.deleted) delete out.deleted;
      else out.deleted = binned.deleted;
    }
    return { id: a.id, content: JSON.stringify(out) };
  } catch {
    return;
  }
}
