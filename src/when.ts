import { current, pick } from "./i18n";
import {
  dayStart,
  localDay,
  monthDay,
  type Appointment,
  type Repeat,
} from "./model";
import { at, shift } from "./planner";

const daily: Repeat = { unit: "day", interval: 1 };
export const addDays = (day: string, n: number) => shift(day, daily, n);
const noon = (day: string) => new Date(at(day, "12:00"));
// Weeks start on Monday, as in the date picker.
export const weekStart = (day: string) =>
  addDays(day, -((noon(day).getDay() + 6) % 7));
export const monthStart = (day: string) => day.slice(0, 8) + "01";
export const monthShift = (month: string, n: number) =>
  shift(month, { unit: "month", interval: 1 }, n);
export const monthEnd = (day: string) =>
  addDays(monthShift(monthStart(day), 1), -1);
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const names = {
  zh: [..."日一二三四五六"].map((x) => "周" + x),
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};
export const weekday = (day: string) => names[current()][noon(day).getDay()];
export function dayLabel(day: string, now: number) {
  const near = [-1, 0, 1].find((n) => localDay(dayStart(now, n)) === day);
  if (near === undefined) return monthDay(+noon(day), now);
  return [
    pick("昨天", "Yesterday"),
    pick("今天", "Today"),
    pick("明天", "Tomorrow"),
  ][near + 1];
}
export function monthLabel(month: string) {
  return noon(month).toLocaleDateString("en-US", { month: "long" });
}
export function span(a: Appointment, now: number) {
  const end = a.endDay && a.endDay !== a.day ? a.endDay : "";
  const from = dayLabel(a.day, now) + (a.time ? " " + a.time : "");
  const to = [end && dayLabel(end, now), a.endTime].filter(Boolean).join(" ");
  return to ? from + " – " + to : from;
}
const units = {
  day: ["天", "day"],
  week: ["周", "week"],
  month: ["个月", "month"],
  year: ["年", "year"],
} as const;
export const unitLabel = (unit: Repeat["unit"], n: number) =>
  pick(units[unit][0], units[unit][1] + (n === 1 ? "" : "s"));
export function repeatLabel({ unit, interval }: Repeat) {
  if (interval === 1)
    return pick(
      "每" + units[unit][0].replace("个", ""),
      { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[unit],
    );
  return (
    pick(interval === 2 ? "每两" : `每 ${interval} `, `Every ${interval} `) +
    unitLabel(unit, interval)
  );
}
