import { createRoot } from "react-dom/client";
import App, { warm } from "./App";
import { insist, pause } from "./late";
import { settled, start } from "./session";
import { register } from "./update";
import hand from "./hand.css?url";
import "./styles.css";

// A file dropped beside a target must not replace the app.
for (const type of ["dragover", "drop"])
  window.addEventListener(type, (e) => {
    const data = (e as DragEvent).dataTransfer;
    if (data?.types.includes("Files")) {
      e.preventDefault();
      data.dropEffect = "none";
    }
  });
createRoot(document.getElementById("root")!).render(<App />);
void start();
const write = () =>
  insist(
    () =>
      new Promise<void>((done, fail) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = hand;
        link.onload = () => done();
        link.onerror = () => {
          link.remove();
          fail();
        };
        document.head.append(link);
      }),
  );
// Text is readable without the handwriting, so on a first visit it waits for
// the data. Later it is already stored here.
const shown = async () => {
  await pause(50);
  await document.fonts.ready;
};
const stored = !!navigator.serviceWorker?.controller;
if (stored) void write();
void settled().then(async (keep) => {
  if (!stored) {
    await Promise.race([write().then(shown), pause(15000)]);
  }
  // The rest is for later, and must not slow down what is on screen.
  warm();
  if (import.meta.env.PROD) register(keep).catch(() => {});
});
