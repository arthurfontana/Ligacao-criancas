// Harness para ver o avatar 3D no navegador sem o Next. Parâmetros: ?zip=<url> (padrão /amostra/avatar.zip),
// ?fundo=<url>, ?inativa=1. Expõe window.__harness3d para o Playwright.
import { createAvatar3DScene } from "@/lib/scene/avatar3d";
import type { Scene } from "@/lib/scene/api";

const params = new URLSearchParams(location.search);
const palco = document.getElementById("palco") as HTMLElement;
const estado = { nivel: 0, falhas: [] as string[] };

function criar(zip: string): Scene {
  const s = createAvatar3DScene(palco, zip, {
    fundoUrl: params.get("fundo") ?? undefined,
    onFalha: (m) => estado.falhas.push(m),
  });
  s.setLevelSource(() => estado.nivel);
  return s;
}

const zip = params.get("zip") ?? "/amostra/avatar.zip";
const scene = criar(zip);
if (params.get("inativa") === "1") scene.setActive(false);

declare global {
  interface Window {
    __harness3d: { scene: Scene; estado: typeof estado; criar: typeof criar; palco: HTMLElement };
  }
}
window.__harness3d = { scene, estado, criar, palco };
