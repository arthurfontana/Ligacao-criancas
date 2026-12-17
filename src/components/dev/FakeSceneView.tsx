"use client";

import { useEffect, useRef } from "react";
import type { Personagem } from "../scene/SceneView";
import { createFakeScene } from "./fakes";

type Props = {
  personagem: Personagem;
  active: boolean;
  onScene?: (s: ReturnType<typeof createFakeScene> | null) => void;
};

/** Cena de mentirinha (só com ?fake=1): um fundo colorido, ou a foto, para enxergar as telas por cima. */
export function FakeSceneView({ personagem, active, onScene }: Props) {
  const cena = useRef(createFakeScene());
  useEffect(() => {
    cena.current.setActive(active);
  }, [active]);
  useEffect(() => {
    const s = cena.current;
    onScene?.(s);
    return () => onScene?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const foto = personagem !== "papai-noel" ? (personagem.fotoUrl ?? null) : null;
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        background: foto ? "#000" : "radial-gradient(ellipse at 50% 38%, #8a2a1f 0%, #3a140d 70%)",
      }}
    >
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={foto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: 140, opacity: 0.85 }}>🎅</div>
      )}
    </div>
  );
}
