import type { Engine } from "./engine";
import {
  active,
  dayStart,
  pending,
  task,
  uid,
  type Area,
  type Board,
  type DailyItem,
  type Entity,
  type Loan,
  type Note,
  type ScheduleEntry,
  type Task,
} from "./model";
import { digest } from "./noteDigest";
import { currentSlot } from "./planner";
import { pick } from "./i18n";
import type { Kind } from "./api";

export const live = <T extends Entity>(rows: T[]) =>
  rows.filter((r) => !r.deleted);

export function groups(tasks: Task[], now: number) {
  const out = { late: [] as Task[], doing: [] as Task[], today: [] as Task[] };
  for (const t of tasks) {
    if (!pending(t)) continue;
    if (t.due && t.due < now) out.late.push(t);
    else if (t.stage === "doing") out.doing.push(t);
    else if (t.due && t.due < dayStart(now, 1)) out.today.push(t);
  }
  for (const list of Object.values(out))
    list.sort(
      (a, b) =>
        (a.due ?? Infinity) - (b.due ?? Infinity) || a.priority - b.priority,
    );
  return out;
}

// A pasted list brings its bullets, numbers and checkboxes along.
export const lines = (text: string) =>
  text
    .split(/\r\n|\r|\n/)
    .map((line) =>
      line
        .replace(
          /^\s*(?:(?:[-*+•·]\s+)?\[[ xX]?\]\s+|[-*+•·]\s+|\d+(?:[.)]\s+|、\s*))/,
          "",
        )
        .trim(),
    )
    .filter(Boolean);
export function addDaily(engine: Engine, day: string, text: string) {
  lines(text).forEach((title, i) =>
    engine.put("daily", {
      id: uid(),
      day,
      title,
      created: Date.now() + i,
    } as DailyItem),
  );
}
const open = (r: DailyItem) => !r.deleted && !r.forwarded && !r.converted;
/** Yesterday keeps a record of what was carried forward from it. */
export function moveDaily(engine: Engine, id: string, day: string) {
  const row = engine.get<DailyItem>("daily", id);
  if (!row || !open(row) || row.done || row.day === day) return;
  if (day > row.day)
    engine.put("daily", {
      ...row,
      id: uid(),
      sourceId: id,
      forwarded: day,
    } as DailyItem);
  else {
    const before = engine
      .list<DailyItem>("daily")
      .find(
        (r) => r.sourceId === id && r.day === day && r.forwarded === row.day,
      );
    if (before) engine.remove("daily", before.id);
  }
  engine.change<DailyItem>("daily", id, (r) => void (r.day = day));
}
export function toTask(engine: Engine, id: string, area: Area) {
  const row = engine.get<DailyItem>("daily", id);
  if (!row || !open(row) || row.done) return;
  engine.change<DailyItem>("daily", id, (r) => void (r.converted = area));
  const t = task(row.title, area);
  engine.put("tasks", t);
  return t;
}

export type Trashed = {
  kind: Kind;
  id: string;
  name: string;
  at: number;
  type: string;
};
export function nameOf(kind: Kind, row: unknown): string {
  switch (kind) {
    case "notes":
      return digest(row as Note).name;
    case "boards":
      return (row as Board).name;
    case "schedule":
      return currentSlot(row as ScheduleEntry).title;
    case "loans": {
      const l = row as Loan;
      return [l.platform, l.title].filter(Boolean).join(" · ");
    }
    case "items":
      return (row as { name: string }).name;
    case "chats":
      return pick("对话", "Chat");
    default:
      return (row as { title?: string }).title ?? "";
  }
}
export const typeOf = (kind: Kind) =>
  ({
    tasks: pick("任务", "Task"),
    notes: pick("随记", "Note"),
    boards: pick("白板", "Whiteboard"),
    schedule: pick("日程", "Schedule"),
    loans: pick("还款", "Repayment"),
    daily: pick("清单", "List"),
    meetings: pick("会议", "Meetings"),
    items: pick("购物", "Shopping"),
    files: pick("附件", "File"),
    chats: pick("对话", "Chat"),
  })[kind];
export function trashed(engine: Engine): Trashed[] {
  const out: Trashed[] = [];
  for (const kind of [
    "tasks",
    "notes",
    "boards",
    "schedule",
    "loans",
    "daily",
    "items",
  ] as const)
    for (const row of engine.list<Entity>(kind))
      if (row.deleted)
        out.push({
          kind,
          id: row.id,
          name: nameOf(kind, row),
          at: row.deleted,
          type: typeOf(kind),
        });
  return out.sort((a, b) => b.at - a.at);
}
/** Gone for good, with its files and whatever pointed at it. */
export function purge(engine: Engine, kind: Kind, id: string) {
  const row = engine.get<Task>(kind, id);
  if (!row) return;
  if (kind === "notes") {
    for (const k of ["tasks", "schedule"] as const)
      for (const r of engine.list<Task>(k))
        if (r.noteIds?.includes(id))
          engine.change<Task>(k, r.id, (x) => {
            x.noteIds = x.noteIds!.filter((n) => n !== id);
          });
    for (const r of engine.list<DailyItem>("daily"))
      if (r.fromNote === id)
        engine.change<DailyItem>("daily", r.id, (x) => void delete x.fromNote);
  }
  engine.remove(kind, id);
  for (const f of row.files ?? []) engine.remove("files", f.id);
}
export const setDeleted = (engine: Engine, kind: Kind, id: string, on = true) =>
  engine.change<Entity>(kind, id, (r) => {
    if (on) r.deleted = Date.now();
    else delete r.deleted;
  });
export { active };
