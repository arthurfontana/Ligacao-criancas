// Copia para public/vad/ os arquivos que @ricky0123/vad-web carrega em runtime
// (baseAssetPath = onnxWASMBasePath = "/vad/"). Idempotente; falha alto se faltar origem.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
// Os "exports" dos pacotes bloqueiam subcaminhos; usa node_modules direto (instalação plana do npm).
const dist = (pkg) => join(raiz, "node_modules", pkg, "dist");
const vadDist = dist("@ricky0123/vad-web");
const ortDist = dist("onnxruntime-web");

const arquivos = [
  [vadDist, "vad.worklet.bundle.min.js"], // worklet
  [vadDist, "silero_vad_v5.onnx"], // modelo (v5 é o usado pelo engine)
  [ortDist, "ort-wasm-simd-threaded.wasm"], // runtime ONNX (build "wasm" do vad-web)
  [ortDist, "ort-wasm-simd-threaded.mjs"],
];

const destino = join(raiz, "public", "vad");
mkdirSync(destino, { recursive: true });

let bytes = 0;
for (const [pasta, nome] of arquivos) {
  const origem = join(pasta, nome);
  if (!existsSync(origem)) {
    console.error(`copiar-vad: arquivo esperado não encontrado: ${origem}`);
    process.exit(1);
  }
  copyFileSync(origem, join(destino, nome));
  bytes += statSync(origem).size;
}
console.log(`copiar-vad: ${arquivos.length} arquivos (${(bytes / 1048576).toFixed(1)} MB) -> public/vad/`);
