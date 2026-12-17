"use client";

import { useEffect, useState } from "react";
import type { CallController, CallState } from "@/lib/call/api";
import { lerAvatar3d, lerFoto, lerRostoProcurado } from "@/lib/fotos";
import type { Rosto } from "@/lib/rosto/tipos";

/** Estado do controlador da ligação como estado do React (null enquanto não há ligação). */
export function useCallState(call: CallController | null): CallState | null {
  // guardamos a ligação junto do estado: ao trocar de ligação nunca aparece o estado da anterior
  const [par, setPar] = useState<{ call: CallController; state: CallState } | null>(null);
  useEffect(() => {
    if (!call) return;
    setPar({ call, state: call.getState() });
    return call.subscribe((s) => setPar({ call, state: { ...s } }));
  }, [call]);
  return call && par && par.call === call ? par.state : null;
}

/** Relógio que "bate" a cada `ms` enquanto `ligado` (cronômetro da chamada). */
export function useTick(ligado: boolean, ms = 250): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ligado) return;
    const id = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ligado, ms]);
  return n;
}

/** URL (blob:) da foto guardada no aparelho para o personagem `id`. null se não houver. */
/**
 * Solta o endereço blob: só um pouco depois: a cena que está saindo (ou a foto viva procurando o rosto)
 * ainda pode estar carregando o endereço antigo quando a versão muda.
 */
function soltarDepois(url: string) {
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function useFotoUrl(id: string | null, versao = 0): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    let atual: string | null = null;
    setUrl(null);
    if (!id) return;
    lerFoto(id).then((blob) => {
      if (!vivo || !blob) return;
      atual = URL.createObjectURL(blob);
      setUrl(atual);
    });
    return () => {
      vivo = false;
      if (atual) soltarDepois(atual);
    };
  }, [id, versao]);
  return url;
}

/**
 * Rosto detectado na foto do personagem `id` (null = sem rosto ou ainda não detectado).
 * `lido` só vira true depois que a leitura terminou: até lá a cena usa a foto parada.
 */
export function useRosto(id: string | null, versao = 0): { rosto: Rosto | null; lido: boolean; semRosto: boolean } {
  const [estado, setEstado] = useState<{ chave: string; rosto: Rosto | null; sem: boolean } | null>(null);
  const chave = id ? `${id}#${versao}` : "";
  useEffect(() => {
    let vivo = true;
    if (!id) return;
    lerRostoProcurado(id).then(
      ({ rosto, procurado }) => vivo && setEstado({ chave, rosto, sem: procurado && !rosto }),
      () => vivo && setEstado({ chave, rosto: null, sem: false }),
    );
    return () => {
      vivo = false;
    };
  }, [id, chave]);
  return estado && estado.chave === chave ? { rosto: estado.rosto, lido: true, semRosto: estado.sem } : { rosto: null, lido: false, semRosto: false };
}

/** URL (blob:) do .zip do avatar 3D guardado para `id` (só lê quando `ativo`). null se não houver. */
export function useAvatar3dUrl(id: string | null, ativo: boolean, versao = 0): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    let atual: string | null = null;
    setUrl(null);
    if (!id || !ativo) return;
    lerAvatar3d(id).then((blob) => {
      if (!vivo || !blob) return;
      atual = URL.createObjectURL(blob);
      setUrl(atual);
    });
    return () => {
      vivo = false;
      if (atual) soltarDepois(atual);
    };
  }, [id, ativo, versao]);
  return url;
}
