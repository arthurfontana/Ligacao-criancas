// Monta a foto viva com a foto de teste e expõe ganchos para o capturar.cjs (window.__vivo).
import { createLivePhotoScene } from "@/lib/scene";
import "@/components/scene/scene.css";
import type { Rosto } from "@/lib/rosto/tipos";

const q = new URLSearchParams(location.search);
const foto = q.get("foto") || "/capturas/foto.png";
let nivel = 0;
let rosto: Rosto | null | undefined;
const cena = createLivePhotoScene(document.getElementById("cena")!, foto, {
  onRosto: (r) => {
    rosto = r;
  },
});
cena.setLevelSource(() => nivel);
cena.setActive(true);
const w = window as unknown as Record<string, unknown>;
w.__vivo = {
  cena,
  nivel: (v: number) => (nivel = v),
  rosto: () => rosto,
  viva: () => document.getElementById("cena")!.dataset.vivo === "1",
};
setInterval(() => {
  document.getElementById("info")!.textContent = `camadas ${cena.layersReady()}/${cena.layersTotal()} · boca ${cena.mouthOpen().toFixed(2)}`;
}, 250);
