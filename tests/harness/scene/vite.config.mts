// Harness da cena: `npx vite --config tests/harness/scene/vite.config.mts --port 5174`
import { defineConfig } from "vite";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "../../..");

export default defineConfig({
  root: import.meta.dirname,
  resolve: { alias: { "@": path.join(raiz, "src") } },
  server: { port: 5174, strictPort: true, fs: { allow: [raiz] } },
});
