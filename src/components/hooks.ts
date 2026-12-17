"use client";

import { useEffect, useState } from "react";
import type { CallController, CallState } from "@/lib/call/api";
import { lerFoto } from "@/lib/fotos";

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
      if (atual) URL.revokeObjectURL(atual);
    };
  }, [id, versao]);
  return url;
}
