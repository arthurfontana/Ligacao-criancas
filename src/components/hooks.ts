"use client";

import { useEffect, useRef, useState } from "react";
import type { CallController, CallState } from "@/lib/call/api";
import { lerFoto } from "@/lib/fotos";
import { VOZES_PADRAO, VOZ_PADRAO } from "@/lib/vozes";
import { fakeAtivo } from "./dev/fakes";
import type { VozesResposta } from "@/lib/types";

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

export type EstadoVozes = {
  vozes: string[];
  /** "ok": veio do servidor; "reserva": lista fixa; "codigo": o servidor recusou o código. */
  origem: "reserva" | "ok" | "codigo" | "carregando";
  padrao: string;
};

/**
 * Lista de vozes do servidor (POST /api/vozes). Serve também para conferir o código de acesso.
 * Sem código ou com falha, usa a lista fixa (VOZES_PADRAO).
 */
export function useVozes(codigo: string, tentativa: number): EstadoVozes {
  const reserva: EstadoVozes = { vozes: VOZES_PADRAO.map((v) => v.id), origem: "reserva", padrao: VOZ_PADRAO };
  const [estado, setEstado] = useState<EstadoVozes>(reserva);
  const seq = useRef(0);
  useEffect(() => {
    const minha = ++seq.current;
    if (!codigo) {
      setEstado(reserva);
      return;
    }
    if (fakeAtivo()) {
      // modo de mentirinha: sem servidor; o código "errado" simula a recusa
      setEstado(codigo === "errado" ? { ...reserva, origem: "codigo" } : { ...reserva, origem: "ok" });
      return;
    }
    setEstado((e) => ({ ...e, origem: "carregando" }));
    const ctl = new AbortController();
    (async () => {
      try {
        const r = await fetch("/api/vozes", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ codigo }),
          signal: ctl.signal,
        });
        if (minha !== seq.current) return;
        if (r.status === 401) return setEstado({ ...reserva, origem: "codigo" });
        if (!r.ok) return setEstado(reserva);
        const dados = (await r.json()) as VozesResposta;
        if (minha !== seq.current) return;
        const vozes = Array.isArray(dados.vozes) && dados.vozes.length ? dados.vozes.filter((v) => typeof v === "string") : reserva.vozes;
        setEstado({ vozes, origem: "ok", padrao: typeof dados.padrao === "string" ? dados.padrao : VOZ_PADRAO });
      } catch {
        if (minha === seq.current) setEstado(reserva);
      }
    })();
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigo, tentativa]);
  return estado;
}
