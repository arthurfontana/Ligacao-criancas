// Harness da foto viva: `npx vite --config tests/harness/vivo/vite.config.mts`
// A foto de teste fica em tests/harness/vivo/capturas/foto.png (pasta fora do git): use qualquer retrato de frente.
import { defineConfig } from "vite";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "../../..");

export default defineConfig({
  root: import.meta.dirname,
  // /mediapipe e /modelos (detecção do rosto) vêm do public/ do app
  publicDir: path.join(raiz, "public"),
  resolve: { alias: { "@": path.join(raiz, "src") } },
  server: { port: 5176, strictPort: true, fs: { allow: [raiz] } },
});
