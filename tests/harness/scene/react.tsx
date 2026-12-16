// Harness do <SceneView> com React 19 em StrictMode: troca de personagem, active e callback onScene.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { SceneView, type Personagem } from "@/components/scene/SceneView";
import type { Scene } from "@/lib/scene";

declare global {
  interface Window {
    __react: { scene: Scene | null; eventos: string[]; trocar: (p: Personagem) => void; ativar: (a: boolean) => void };
  }
}
const eventos: string[] = [];
const estado: Window["__react"] = { scene: null, eventos, trocar: () => {}, ativar: () => {} };
window.__react = estado;

function App() {
  const [p, setP] = useState<Personagem>("papai-noel");
  const [ativa, setAtiva] = useState(true);
  estado.trocar = setP;
  estado.ativar = setAtiva;
  return (
    <SceneView
      personagem={p}
      active={ativa}
      onScene={(s) => {
        estado.scene = s;
        eventos.push(s ? `criada:${s.layersTotal()}` : "destruida");
      }}
    />
  );
}

createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
