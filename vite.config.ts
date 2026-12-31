import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  // React writes style attributes through the DOM; drawings carry a few inline.
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Lists the build for the service worker and pins down the page's sources. */
function shell(): Plugin {
  return {
    name: "nook-shell",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: csp },
        injectTo: "head-prepend",
      },
    ],
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const hash = createHash("sha256");
        const built = Object.values(bundle);
        for (const f of built)
          hash
            .update(f.fileName)
            .update(f.type === "chunk" ? f.code : f.source);
        const extra = [
          "/icon.svg",
          "/icon-180.png",
          "/icon-192.png",
          "/icon-512.png",
          "/manifest.webmanifest",
        ];
        for (const f of extra) hash.update(readFileSync("public" + f));
        const code = readFileSync("src/sw.js", "utf8");
        hash.update(code);
        const files = [...built.map((f) => "/" + f.fileName), ...extra];
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: code
            .replace("self.__FILES__", JSON.stringify(files))
            .replace(
              "self.__VERSION__",
              JSON.stringify(hash.digest("hex").slice(0, 12)),
            ),
        });
      },
    },
  };
}
export default defineConfig({
  plugins: [react(), shell()],
  server: {
    proxy: { "/api": process.env.NOOK_API ?? "http://127.0.0.1:1431" },
  },
  build: {
    target: ["es2022", "safari16.4"],
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
