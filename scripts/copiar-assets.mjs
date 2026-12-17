// Copia os arquivos do MediaPipe (detecção do rosto nas fotos, feita no próprio aparelho) para public/mediapipe.
// Roda antes do `dev` e do `build`. A pasta é gerada (não vai para o git): o .wasm tem ~15 MB.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const origem = join(raiz, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const destino = join(raiz, "public", "mediapipe");
const arquivos = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];

if (!existsSync(origem)) {
  console.warn("[assets] @mediapipe/tasks-vision não instalado: a detecção do rosto não vai funcionar.");
  process.exit(0);
}
mkdirSync(destino, { recursive: true });
for (const a of arquivos) {
  const de = join(origem, a);
  const para = join(destino, a);
  if (existsSync(para) && statSync(para).size === statSync(de).size) continue;
  copyFileSync(de, para);
}
console.log("[assets] MediaPipe copiado para public/mediapipe");
