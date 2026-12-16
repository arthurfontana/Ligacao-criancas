"use client";

import type { Scene } from "@/lib/scene/api";
import { fakeAtivo } from "./dev/fakes";
import { FakeSceneView } from "./dev/FakeSceneView";
import { SceneView } from "./scene/SceneView";

export type CenaProps = {
  personagem: "papai-noel" | { fotoUrl: string };
  active: boolean;
  onScene: (s: Scene | null) => void;
};

/** A cena atrás de todas as telas. Com ?fake=1 usa a cena de mentirinha (sem canvas), para ver as telas por cima. */
export function CenaFundo(props: CenaProps) {
  return fakeAtivo() ? <FakeSceneView {...props} /> : <SceneView {...props} />;
}
