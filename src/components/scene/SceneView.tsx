"use client";

// Monta a cena (Papai Noel animado ou personagem de foto) dentro de um <div> e cuida do ciclo de vida:
// cria ao montar, recria quando o personagem muda, destrói ao sair e liga/desliga o laço conforme `active`.
import { useEffect, useRef } from "react";
import type { Scene } from "@/lib/scene/api";
import { createPhotoScene, createSantaScene } from "@/lib/scene";
import "./scene.css";

export type Personagem = "papai-noel" | { fotoUrl: string };

export interface SceneViewProps {
  personagem: Personagem;
  /** false quando a cena não aparece (ex.: área dos pais): o laço de animação para. */
  active: boolean;
  /** Recebe a cena criada (e `null` quando ela é destruída ou trocada). */
  onScene?: (scene: Scene | null) => void;
  className?: string;
}

/** Chave estável do personagem: só recria a cena quando ele realmente muda. */
const chave = (p: Personagem) => (p === "papai-noel" ? "papai-noel" : `foto:${p.fotoUrl}`);

export function SceneView({ personagem, active, onScene, className }: SceneViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  // refs para o efeito de criação não depender de callbacks/valores que mudam a cada render
  const activeRef = useRef(active);
  const onSceneRef = useRef(onScene);
  const personagemRef = useRef(personagem);
  activeRef.current = active;
  onSceneRef.current = onScene;
  personagemRef.current = personagem;

  const key = chave(personagem);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const p = personagemRef.current;
    let scene: Scene;
    try {
      scene = p === "papai-noel" ? createSantaScene(root) : createPhotoScene(root, p.fotoUrl);
    } catch (e) {
      console.error("[cena] não foi possível criar a cena", e);
      return;
    }
    scene.setActive(activeRef.current);
    sceneRef.current = scene;
    onSceneRef.current?.(scene);
    return () => {
      sceneRef.current = null;
      onSceneRef.current?.(null);
      scene.destroy();
    };
  }, [key]);

  useEffect(() => {
    sceneRef.current?.setActive(active);
  }, [active]);

  return <div ref={rootRef} className={className ? `pn-root ${className}` : "pn-root"} />;
}

export default SceneView;
