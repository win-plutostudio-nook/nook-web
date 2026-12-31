import { current, pick } from "./i18n";
// The same shapes as the desktop app: records sync between the two unchanged.
export const stages = {
  todo: ["待办", "To do"],
  doing: ["进行中", "Doing"],
  done: ["完成", "Done"],
  long: ["长期", "Ongoing"],
  hold: ["暂放", "On hold"],
  reject: ["不做", "Won’t do"],
} as const;
export const areas = {
  work: ["工作", "Work"],
  life: ["生活", "Life"],
} as const;
export type Area = keyof typeof areas;
export type Stage = keyof typeof stages;
export type Attachment = {
  id: string;
  name: string;
  type: string;
  size: number;
};
export interface Entity {
  id: string;
  created: number;
  deleted?: number;
}
export interface DailyItem extends Entity {
  day: string;
  title: string;
  done?: number;
  forwarded?: string;
  sourceId?: string;
  fromNote?: string;
  converted?: Area;
}
export interface Task extends Entity {
  noteIds?: string[];
  area: Area;
  stage: Stage;
  title: string;
  body: string;
  files: Attachment[];
  priority: 0 | 1 | 2 | 3;
  due?: number;
  dateOnly?: boolean;
  reminders: number[];
  alarmTimes?: { daysBefore: number; time: string }[];
  done?: number;
  archived?: number;
}
export interface Note extends Entity {
  title?: string;
  body: string;
  files: Attachment[];
  pinned: boolean;
  updated: number;
}
export interface Board extends Entity {
  name: string;
  scene: unknown;
  updated: number;
}
export interface Item extends Entity {
  name: string;
  bought?: number;
}
export type Repeat = {
  unit: "day" | "week" | "month" | "year";
  interval: number;
  until?: string;
};
// Local wall dates and times, never UTC dates. A repeating reminder has
// only one outstanding occurrence. day is the anchor, next the scheduled slot.
export type Appointment = {
  title: string;
  body: string;
  day: string;
  time?: string;
  endDay?: string;
  endTime?: string;
  minutesBefore: number[];
};
export interface ScheduleEntry extends Entity, Appointment {
  kind: "event" | "reminder";
  repeat?: Repeat;
  next?: string;
  once?: Appointment;
  noteIds?: string[];
  history?: (Appointment & { done: number })[];
  completed?: number;
}
// Currency amounts are integers in minor units (100 per unit).
export interface Installment {
  id: string;
  day: string;
  amount: number;
  estimated?: boolean;
  paid?: number;
  paidAt?: number;
}
export interface Loan extends Entity {
  platform: string;
  title: string;
  currency: string;
  body: string;
  installments: Installment[];
  alarm?: { daysBefore: number; time: string };
}
export const uid = () => crypto.randomUUID();
export const active = (t: Task) => !t.deleted && !t.archived;
export const pending = (t: Task) =>
  active(t) && (t.stage === "todo" || t.stage === "doing");
export function move(t: Task, stage: Stage, at = Date.now()) {
  t.stage = stage;
  if (stage === "long") {
    delete t.alarmTimes;
    delete t.due;
    delete t.dateOnly;
    t.reminders = [];
  }
  if (stage === "done") t.done ??= at;
  else delete t.done;
  delete t.archived;
}
export function task(title: string, area: Area, stage: Stage = "todo"): Task {
  const t: Task = {
    id: uid(),
    created: Date.now(),
    area,
    stage,
    title: title.trim(),
    body: "",
    files: [],
    priority: 2,
    reminders: [],
  };
  move(t, stage);
  return t;
}
export function note(body: string): Note {
  return {
    id: uid(),
    created: Date.now(),
    updated: Date.now(),
    body,
    files: [],
    pinned: false,
  };
}
export function board(name: string): Board {
  return {
    id: uid(),
    created: Date.now(),
    updated: Date.now(),
    name,
    scene: null,
  };
}
const pad = (n: number) => String(n).padStart(2, "0");
export function localDay(at: number) {
  const d = new Date(at);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
export function time(at: number) {
  const d = new Date(at);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}
export function dayStart(at: number, delta = 0) {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta).getTime();
}
// "12月16日" / "Dec 16", with the year only when it differs from now.
export function monthDay(at: number, now: number) {
  const date = new Date(at);
  const year = date.getFullYear() !== new Date(now).getFullYear();
  return current() === "zh"
    ? (year ? date.getFullYear() + "年" : "") +
        (date.getMonth() + 1) +
        "月" +
        date.getDate() +
        "日"
    : date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: year ? "numeric" : undefined,
      });
}
export function dueText(t: Task, now: number) {
  if (!t.due) return "";
  const diff = localDay(t.due);
  const label =
    diff === localDay(now)
      ? pick("今天", "Today")
      : diff === localDay(dayStart(now, -1))
        ? pick("昨天", "Yesterday")
        : diff === localDay(dayStart(now, 1))
          ? pick("明天", "Tomorrow")
          : monthDay(t.due, now);
  return t.dateOnly ? label : label + " " + time(t.due);
}
export const stageName = (s: Stage) => pick(stages[s][0], stages[s][1]);
export const areaName = (a: Area) => pick(areas[a][0], areas[a][1]);
