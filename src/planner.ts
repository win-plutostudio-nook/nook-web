import {
  localDay,
  type Appointment,
  type Repeat,
  type ScheduleEntry,
} from "./model";

export const at = (day: string, clock = "09:00") =>
  new Date(day + "T" + clock).getTime();
const distance = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 86400000;
const days: Repeat = { unit: "day", interval: 1 };
const addDays = (day: string, n: number) => shift(day, days, n);

// Always compute from the original local calendar anchor. E.g., Jan 31 → Feb 28 → Mar 31.
export function shift(day: string, rule: Repeat, n: number) {
  const d = new Date(at(day, "12:00"));
  const count = rule.interval * n;
  if (rule.unit === "day" || rule.unit === "week") {
    d.setDate(d.getDate() + count * (rule.unit === "week" ? 7 : 1));
  } else {
    const original = d.getDate();
    d.setMonth(d.getMonth() + count * (rule.unit === "year" ? 12 : 1), 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(last, original));
  }
  return localDay(+d);
}

function firstIndex(anchor: string, rule: Repeat, from: string) {
  if (from <= anchor) return 0;
  const count =
    rule.unit === "week"
      ? distance(anchor, from) / 7
      : rule.unit === "day"
        ? distance(anchor, from)
        : ((Number(from.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 +
            Number(from.slice(5, 7)) -
            Number(anchor.slice(5, 7))) /
          (rule.unit === "year" ? 12 : 1);
  const n = Math.floor(count / rule.interval);
  return shift(anchor, rule, n) < from ? n + 1 : n;
}
function occurrence(s: Appointment, day: string): Appointment {
  const { title, body, time, minutesBefore, endTime, endDay } = s;
  return {
    title,
    body,
    day,
    time,
    minutesBefore: [...minutesBefore],
    endTime,
    endDay: endDay ? addDays(day, distance(s.day, endDay)) : undefined,
  };
}
export function currentSlot(entry: ScheduleEntry): Appointment {
  return entry.once
    ? occurrence(entry.once, entry.once.day)
    : occurrence(entry, entry.next ?? entry.day);
}
export type Occurrence = Appointment & {
  entry: ScheduleEntry;
  slot: string;
  projected: boolean;
};
export function occurrences(
  items: ScheduleEntry[],
  from: string,
  to: string,
): Occurrence[] {
  const rows: Occurrence[] = [];
  for (const entry of items) {
    if (entry.deleted || entry.completed) continue;
    const { repeat, day } = entry;
    const reminder = entry.kind === "reminder";
    const slot = entry.next ?? day;
    const span = entry.endDay ? distance(day, entry.endDay) : 0;
    if (reminder) {
      const appointment = currentSlot(entry);
      if (appointment.day >= from && appointment.day <= to)
        rows.push({ ...appointment, entry, slot, projected: false });
    } else if (!repeat) {
      if (day <= to && (entry.endDay ?? day) >= from)
        rows.push({
          ...occurrence(entry, day),
          entry,
          slot: day,
          projected: false,
        });
    }
    if (!repeat || repeat.interval < 1) continue;
    const start = reminder
      ? [from, addDays(slot, 1), addDays(entry.once?.day ?? slot, 1)]
          .sort()
          .at(-1)!
      : addDays(from, -span);
    for (let i = firstIndex(day, repeat, start); ; i++) {
      const key = shift(day, repeat, i);
      if (key.length !== 10 || key > to || (repeat.until && key > repeat.until))
        break;
      rows.push({
        ...occurrence(entry, key),
        entry,
        slot: key,
        projected: reminder,
      });
    }
  }
  return rows.sort(
    (a, b) =>
      a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""),
  );
}

function bounds(e: Appointment) {
  const start = at(e.day, e.time ?? "00:00");
  const end = e.endTime
    ? at(e.endDay ?? e.day, e.endTime)
    : e.time
      ? start + 3600000
      : at(addDays(e.endDay ?? e.day, 1), "00:00");
  return [start, end];
}

// Check actual intervals, including overnight events. Adjacent meetings are allowed.
export function conflicts(all: ScheduleEntry[], draft: ScheduleEntry) {
  if (draft.kind !== "event") return [];
  const from = draft.day;
  let to = draft.repeat ? addDays(from, 366) : from;
  if (draft.repeat?.until && draft.repeat.until < to) to = draft.repeat.until;
  const events = all.filter((e) => e.id !== draft.id && e.kind === "event");
  const matches = new Set<ScheduleEntry>();
  // Expand each series once, then compare intervals in start-time order.
  // Include the last overnight meeting even if it ends outside the window.
  const spans = occurrences([draft], from, to).map(bounds);
  if (!spans.length) return [];
  const last = localDay(spans.at(-1)![1] - 1);
  let i = 0;
  for (const other of occurrences(events, from, last)) {
    const [a, b] = bounds(other);
    while (i < spans.length && spans[i][1] <= a) i++;
    if (i === spans.length) break;
    if (spans[i][0] < b) matches.add(other.entry);
  }
  return [...matches];
}

export function nextDates(
  entry: ScheduleEntry,
  now: number,
): { keep?: string; reset?: string; ask: boolean } {
  const { repeat, day } = entry;
  if (!repeat || entry.completed) return { ask: false };
  const today = localDay(now);
  const slot = entry.next ?? day;
  const after = addDays(slot > today ? slot : today, 1);
  const valid = (s: string) =>
    s.length === 10 && (!repeat.until || s <= repeat.until) ? s : undefined;
  const keep = valid(shift(day, repeat, firstIndex(day, repeat, after)));
  const reset = valid(shift(today, repeat, 1));
  return {
    keep,
    reset,
    ask: today !== currentSlot(entry).day && keep !== reset,
  };
}
export function complete(entry: ScheduleEntry, now: number, reset = false) {
  if (entry.kind !== "reminder" || entry.completed || entry.deleted) return;
  const dates = nextDates(entry, now);
  const done = { ...currentSlot(entry), done: now };
  (entry.history ??= []).push(done);
  delete entry.once;
  const next = reset ? dates.reset : dates.keep;
  if (next) {
    if (reset) entry.day = localDay(now);
    entry.next = next;
  } else {
    entry.completed = now;
    delete entry.next;
  }
}
export function editEntry(
  entry: ScheduleEntry,
  patch: Appointment & { repeat?: Repeat },
  onlyThis: boolean,
) {
  const changes = occurrence(patch, patch.day);
  if (onlyThis && entry.kind === "reminder" && entry.repeat) {
    entry.once = changes;
    return;
  }
  const rule = patch.repeat;
  // A title/time edit must not turn a clamped February slot into a new anchor.
  const preserve =
    entry.next &&
    entry.next === patch.day &&
    rule &&
    rule.unit === entry.repeat?.unit &&
    rule.interval === entry.repeat.interval;
  const anchor = entry.day;
  delete entry.once;
  Object.assign(entry, changes, { repeat: rule });
  if (preserve) entry.day = anchor;
  else delete entry.next;
}
