"use client";

import type { Scene } from "@/lib/scene/api";
import { fakeAtivo } from "./dev/fakes";
import { FakeSceneView } from "./dev/FakeSceneView";

export type CenaProps = {
  personagem: "papai-noel" | { fotoUrl: string };
  active: boolean;
  onScene: (s: Scene | null) => void;
};

/** A cena atrás de todas as telas. Com ?fake=1 usa a cena de mentirinha. */
export function CenaFundo(props: CenaProps) {
  // TEMPORÁRIO: trocar por <SceneView/> real (src/components/scene/SceneView.tsx) quando existir.
  void fakeAtivo;
  return <FakeSceneView {...props} />;
}
