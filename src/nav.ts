import { useSyncExternalStore } from "react";
export const pages = [
  "today",
  "kanban",
  "calendar",
  "meetings",
  "loans",
  "notes",
  "boards",
  "ai",
  "trash",
  "settings",
] as const;
export type Page = (typeof pages)[number];
export type Route = { page: Page; id?: string };

function parse(): Route {
  const [page, id] = location.hash.replace(/^#\/?/, "").split("/");
  return (pages as readonly string[]).includes(page)
    ? { page: page as Page, id: id ? decodeURIComponent(id) : undefined }
    : { page: "today" };
}
let route = parse();
const subs = new Set<() => void>();
/** The address changed, by whichever means. */
function arrive() {
  const next = parse();
  if (next.page === route.page && next.id === route.id) return;
  route = next;
  subs.forEach((f) => f());
}
export const currentPage = () => route.page;
export const useRoute = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => route,
  );

// Open sheets each own a history entry, so Back closes the top one. Browsers
// disagree on what a replaced hash does to popstate and history.state (Safari
// kept the menu open), so whatever the app does itself it finishes itself. The event is only for Back and Forward.
type Entry = { close: () => void; guard: () => boolean };
const sheets: Entry[] = [];
const depth = () => Number(history.state?.sheets) || 0;

// Going back is asynchronous. What depends on the entry it lands on waits.
let landing: (() => void)[] | undefined;
let overdue: ReturnType<typeof setTimeout>;
function travel(steps: number, then?: () => void) {
  landing = then ? [then] : [];
  // There may be nothing to go back to: then this entry serves as it is.
  overdue = setTimeout(() => {
    history.replaceState({ sheets: sheets.length }, "");
    land();
  }, 1000);
  history.go(-steps);
}
function land() {
  clearTimeout(overdue);
  const next = landing ?? [];
  landing = undefined;
  arrive();
  for (const f of next) f();
  level();
}
/** Bring the history in line with the sheets that are open. */
function level() {
  if (landing) return;
  // One sheet replacing another takes over its entry.
  if (depth() < sheets.length) history.pushState({ sheets: sheets.length }, "");
  else if (depth() > sheets.length) travel(depth() - sheets.length);
}
/** Back or Forward, by the person. */
function moved() {
  arrive();
  while (sheets.length > depth()) {
    if (sheets.at(-1)!.guard()) return level();
    sheets.pop()!.close();
  }
  // Forward, onto the entry of a sheet that is no longer there.
  level();
}
window.addEventListener("popstate", () => (landing ? land() : moved()));
window.addEventListener("hashchange", () => {
  if (!landing) moved();
});
// Reloaded with a sheet open: that sheet is gone, so its entry goes too.
if (depth()) level();

/** Returns what to call when the sheet is gone. */
export function opened(entry: Entry) {
  sheets.push(entry);
  level();
  return () => {
    const i = sheets.indexOf(entry);
    if (i < 0) return;
    sheets.splice(i, 1);
    // Another sheet may be taking its place in this same moment.
    setTimeout(level);
  };
}
/** Closes a sheet, or lets it ask first. Once closed, asking again is nothing. */
export function dismiss(entry = sheets.at(-1)) {
  if (!entry || entry !== sheets.at(-1) || entry.guard()) return;
  sheets.pop();
  entry.close();
  level();
}
/** Leaves the top sheet without asking. */
export function leave() {
  const top = sheets.at(-1);
  if (top) top.guard = () => false;
  dismiss(top);
}

/** Opens a page and closes any sheet; from a sheet, it takes over its entry. */
export function go(page: Page, id?: string, replace = false) {
  if (landing) return void landing.push(() => go(page, id, replace));
  for (const s of [...sheets].reverse()) if (s.guard()) return;
  const above = depth();
  for (const s of sheets.splice(0).reverse()) s.close();
  const same = route.page === page && route.id === id;
  const write = () => {
    const hash = "#/" + page + (id ? "/" + encodeURIComponent(id) : "");
    if (above || replace) history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
    arrive();
  };
  if (same) level();
  else if (above > 1) travel(above - 1, write);
  else write();
}
