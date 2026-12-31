import { createRoot } from "react-dom/client";
import App from "./App";
import { boot } from "./session";
import { register } from "./update";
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
void boot();
if (import.meta.env.PROD) void register().catch(() => {});
