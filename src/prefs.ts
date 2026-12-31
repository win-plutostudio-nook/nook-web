import { setLanguage, type Language } from "./i18n";
export type Prefs = {
  theme: "system" | "light" | "dark";
  font: "hand" | "system";
  language: Language;
};
const key = "nook:prefs";
const defaults: Prefs = { theme: "system", font: "hand", language: "system" };
export function readPrefs(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return defaults;
  }
}
export const savePrefs = (p: Prefs) =>
  localStorage.setItem(key, JSON.stringify(p));
const night = matchMedia("(prefers-color-scheme: dark)");
export function applyPrefs(p: Prefs) {
  setLanguage(p.language);
  const root = document.documentElement;
  root.dataset.font = p.font;
  const dark = p.theme === "system" ? night.matches : p.theme === "dark";
  root.dataset.theme = dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#1d1a1c" : "#e8e9e4");
}
export function onNight(fn: () => void) {
  night.addEventListener("change", fn);
  return () => night.removeEventListener("change", fn);
}
