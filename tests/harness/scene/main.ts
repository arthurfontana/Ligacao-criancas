// Harness para ver a cena no navegador sem o Next. Parâmetros: ?foto=<url> usa a cena de foto;
// ?inativa=1 cria a cena desligada. Expõe window.__harness para o Playwright.
import "@/components/scene/scene.css";
import { createPhotoScene, createSantaScene } from "@/lib/scene";
import type { Scene } from "@/lib/scene";

const params = new URLSearchParams(location.search);
const palco = document.getElementById("palco") as HTMLElement;
const foto = params.get("foto");

/** Volume sintético controlado pelo teste: 0 = silêncio. */
const estado = { nivel: 0 };
const scene: Scene = foto ? createPhotoScene(palco, foto) : createSantaScene(palco);
scene.setLevelSource(() => estado.nivel);
if (params.get("inativa") === "1") scene.setActive(false);

declare global {
  interface Window {
    __harness: { scene: Scene; estado: typeof estado; recriar: () => Scene; criarSanta: typeof createSantaScene };
  }
}
window.__harness = {
  scene,
  estado,
  criarSanta: createSantaScene,
  recriar() {
    this.scene.destroy();
    const s = createSantaScene(palco);
    this.scene = s;
    return s;
  },
};
