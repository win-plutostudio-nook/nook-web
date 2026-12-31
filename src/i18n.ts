export type Lang = "zh" | "en";
export type Language = "system" | Lang;
let lang: Lang = "zh";
export const systemLang = (): Lang =>
  typeof navigator !== "undefined" &&
  /^zh\b/i.test(navigator.languages?.[0] || navigator.language || "")
    ? "zh"
    : "en";
export function setLanguage(pref: Language) {
  lang = pref === "system" ? systemLang() : pref;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = lang === "zh" ? "Nook · 间白" : "Nook";
}
export const current = () => lang;
export const pick = (zh: string, en: string) => (lang === "zh" ? zh : en);
export const locale = () => (lang === "zh" ? "zh-CN" : "en-US");
export const count = (n: number, zh: string, one: string, many = one + "s") =>
  lang === "zh" ? `${n} ${zh}` : `${n} ${n === 1 ? one : many}`;
