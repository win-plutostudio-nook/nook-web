// Runs before the app's own code arrives: the right colours for the first paint,
// and the question everything else waits for.
(() => {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("nook:prefs") || "{}") || {};
  } catch {}
  const root = document.documentElement;
  const dark =
    saved.theme === "dark" ||
    (saved.theme !== "light" &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.font = saved.font === "system" ? "system" : "hand";
  if (dark)
    document
      .querySelector('meta[name="theme-color"]')
      .setAttribute("content", "#1d1a1c");
  // Only what the server says about this session; session.ts takes it from here.
  const asked = fetch("/api/v1/session", {
    headers: { "X-Nook": "1" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  asked.catch(() => {});
  window.nookSession = asked;
})();
