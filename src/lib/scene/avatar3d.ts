// Avatar 3D: implementação em andamento (agente). Por enquanto avisa a falha e não desenha nada.
import type { CreateAvatar3DScene, Scene } from "./api";

export const createAvatar3DScene: CreateAvatar3DScene = (root, _zipUrl, opts) => {
  queueMicrotask(() => opts?.onFalha?.("ainda não implementado"));
  const s: Scene = {
    setMode() {},
    wave() {},
    setLevelSource() {},
    setSimulatedTalk() {},
    setActive() {},
    layersReady: () => 0,
    layersTotal: () => 1,
    rasterMs: () => 0,
    measureFps: async () => ({ fps: 0, p95: 0, drawMs: 0 }),
    mouthOpen: () => 0,
    destroy() {},
  };
  void root;
  return s;
};
