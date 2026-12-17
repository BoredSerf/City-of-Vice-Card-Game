import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The prototype still owns the root index.html, so the app shell lives in web/.
export default defineConfig({
  root: here("./web"),
  base: "./",
  publicDir: here("./web/public"),
  server: { host: "127.0.0.1", fs: { allow: [here(".")] } },
  build: { outDir: here("./dist"), emptyOutDir: true },
});
