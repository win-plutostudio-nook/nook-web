import { useSyncExternalStore } from "react";
export const pages = [
  "today",
  "kanban",
  "calendar",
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
window.addEventListener("hashchange", () => {
  route = parse();
  subs.forEach((f) => f());
});
export const currentPage = () => route.page;
export const useRoute = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => route,
  );

// Open sheets each own a history entry, so Back closes the top one.
type Entry = { close: () => void; guard: () => boolean };
export const sheets: Entry[] = [];
const depth = () => Number(history.state?.sheets) || 0;
export const push = () => {
  // One sheet replacing another takes over its entry.
  if (depth() !== sheets.length)
    history.pushState({ sheets: sheets.length }, "", location.href);
};
window.addEventListener("popstate", () => {
  while (sheets.length > depth()) {
    if (sheets.at(-1)!.guard()) return push();
    sheets.pop()!.close();
  }
});
/** After a sheet leaves on its own, drop the entry it had. */
export const settle = () =>
  void setTimeout(() => {
    if (depth() > sheets.length) history.back();
  });
export function go(page: Page, id?: string, replace = false) {
  const hash = "#/" + page + (id ? "/" + encodeURIComponent(id) : "");
  if (hash === location.hash && !sheets.length) return;
  if (sheets.length || replace) {
    if (hash === location.hash) history.back();
    else location.replace(hash);
  } else location.hash = hash;
}
