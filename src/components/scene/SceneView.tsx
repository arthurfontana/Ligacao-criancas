"use client";

// Monta a cena (Papai Noel desenhado, foto parada, foto viva ou avatar 3D) dentro de um <div> e cuida do ciclo de vida:
// cria ao montar, recria quando o personagem muda, destrói ao sair e liga/desliga o laço conforme `active`.
// Se o avatar 3D não puder ser mostrado (sem WebGL, arquivo ruim), troca sozinho pela foto viva ou pelo desenho.
import { useEffect, useRef, useState } from "react";
import type { Rosto } from "@/lib/rosto/tipos";
import type { Scene } from "@/lib/scene/api";
import { createAvatar3DScene, createLivePhotoScene, createPhotoScene, createSantaScene } from "@/lib/scene";
import "./scene.css";

type FotoViva = { vivo: true; rosto?: Rosto | null; onRosto?: (r: Rosto | null) => void };

export type Personagem =
  | "papai-noel"
  /** Foto parada (como antes). */
  | { fotoUrl: string; vivo?: false }
  /** Foto viva: `rosto` já detectado (ou null/ausente: a cena detecta e avisa por onRosto). */
  | ({ fotoUrl: string } & FotoViva)
  /** Avatar 3D; se falhar, usa a foto (viva, se `vivo`) ou, sem foto, o Papai Noel desenhado. */
  | ({ avatar3dUrl: string; fotoUrl?: string } & Partial<FotoViva>);

export interface SceneViewProps {
  personagem: Personagem;
  /** false quando a cena não aparece (ex.: área dos pais): o laço de animação para. */
  active: boolean;
  /** Recebe a cena criada (e `null` quando ela é destruída ou trocada). */
  onScene?: (scene: Scene | null) => void;
  className?: string;
}

/** Chave estável do personagem: só recria a cena quando ele realmente muda. */
export function chaveDoPersonagem(p: Personagem): string {
  if (p === "papai-noel") return "papai-noel";
  if ("avatar3dUrl" in p) return `3d:${p.avatar3dUrl}|${p.fotoUrl ?? ""}|${p.vivo ? 1 : 0}`;
  return p.vivo ? `vivo:${p.fotoUrl}` : `foto:${p.fotoUrl}`;
}

/** O que mostrar quando o avatar 3D falha. */
function reserva(p: Personagem): Personagem {
  if (p === "papai-noel" || !("avatar3dUrl" in p)) return p;
  if (!p.fotoUrl) return "papai-noel";
  return p.vivo ? { fotoUrl: p.fotoUrl, vivo: true, rosto: p.rosto, onRosto: p.onRosto } : { fotoUrl: p.fotoUrl };
}

export function SceneView({ personagem, active, onScene, className }: SceneViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  // refs para o efeito de criação não depender de callbacks/valores que mudam a cada render
  const activeRef = useRef(active);
  const onSceneRef = useRef(onScene);
  activeRef.current = active;
  onSceneRef.current = onScene;

  const chave = chaveDoPersonagem(personagem);
  // avatar 3D que falhou (por chave): a partir daí usa a reserva
  const [falhou, setFalhou] = useState<string | null>(null);
  const efetivo = falhou === chave ? reserva(personagem) : personagem;
  const key = `${chave}#${falhou === chave ? "reserva" : "ok"}`;
  const efetivoRef = useRef(efetivo);
  efetivoRef.current = efetivo;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const p = efetivoRef.current;
    let scene: Scene;
    try {
      if (p === "papai-noel") scene = createSantaScene(root);
      else if ("avatar3dUrl" in p) scene = createAvatar3DScene(root, p.avatar3dUrl, { onFalha: () => setFalhou(chave) });
      else if (p.vivo) scene = createLivePhotoScene(root, p.fotoUrl, { rosto: p.rosto, onRosto: p.onRosto });
      else scene = createPhotoScene(root, p.fotoUrl);
    } catch (e) {
      console.error("[cena] não foi possível criar a cena", e);
      if (p !== "papai-noel" && "avatar3dUrl" in p) setFalhou(chave);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    sceneRef.current?.setActive(active);
  }, [active]);

  const tipo = efetivo === "papai-noel" ? "desenho" : "avatar3dUrl" in efetivo ? "3d" : efetivo.vivo ? "vivo" : "foto";
  return <div ref={rootRef} className={className ? `pn-root ${className}` : "pn-root"} data-cena={tipo} />;
}

export default SceneView;
