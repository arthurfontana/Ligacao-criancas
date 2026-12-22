"use client";

import { useEffect, useRef, useState } from "react";
import type { CallController, CallState } from "@/lib/call/api";
import { fmt } from "@/lib/format";
import { IconDesligar, IconMic, IconPontinhos, IconSom } from "./icons";
import { useTick } from "./hooks";

/** Quanto tempo segurar os três pontinhos para abrir o painel dos pais. */
export const TOQUE_LONGO_MS = 1500;

type Props = {
  call: CallController;
  state: CallState;
  nome: string;
  local: string;
  foto: boolean;
  legendas: boolean;
  onAbrirPainel: () => void;
};

/** Botão dos três pontinhos: só abre com toque longo; mostra um anel discreto enquanto segura. */
function Pontinhos({ onAbrir }: { onAbrir: () => void }) {
  const [segurando, setSegurando] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const parar = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setSegurando(false);
  };
  const comecar = () => {
    parar();
    setSegurando(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setSegurando(false);
      try {
        navigator.vibrate?.(40);
      } catch {
        /* sem vibração */
      }
      onAbrir();
    }, TOQUE_LONGO_MS);
  };
  useEffect(() => parar, []);

  return (
    <button
      type="button"
      className={`dots${segurando ? " seg" : ""}`}
      data-testid="pontinhos"
      aria-label="Instruções dos pais: segure por um segundo e meio"
      onPointerDown={(e) => {
        if (e.button === 0 || e.pointerType === "touch") comecar();
      }}
      onPointerUp={parar}
      onPointerLeave={parar}
      onPointerCancel={parar}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // teclado (acessibilidade): Enter ou espaço também precisam ser segurados
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) comecar();
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") parar();
      }}
      onBlur={parar}
    >
      <svg className="anel" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="20" />
      </svg>
      <IconPontinhos />
    </button>
  );
}

export function ChamadaScreen({ call, state, nome, local, foto, legendas, onAbrirPainel }: Props) {
  useTick(true, 250);
  const tempo = fmt(state.endedAt && state.startedAt ? state.endedAt - state.startedAt : call.durationMs());
  const fraco = state.reconnecting;
  const erro = state.error;

  return (
    <section className="scr" id="call" data-testid="tela-chamada" aria-label="Chamada em andamento">
      <div className="top">
        <div>
          <div className="nm" data-testid="nome-personagem">
            {nome}
          </div>
          <div className="sub">
            <span className="rec" aria-hidden="true" />
            <span data-testid="timer">{tempo}</span>
            {local && (
              <>
                {" · "}
                <span data-testid="local">{local}</span>
              </>
            )}
            <span className={`bars${fraco ? " fraco" : ""}`} aria-hidden="true">
              <i style={{ height: 5 }} />
              <i style={{ height: 8 }} />
              <i style={{ height: 11 }} />
              <i style={{ height: 14 }} />
            </span>
          </div>
        </div>
        <div className="sp" />
        <Pontinhos onAbrir={onAbrirPainel} />
      </div>

      {fraco && (
        <div className="sinal-fraco" data-testid="sinal-fraco" role="status">
          {foto ? "Sinal fraco…" : "Sinal fraco no Polo Norte…"}
        </div>
      )}

      <div className="bot">
        {erro && !fraco && (
          <div className="aviso-pais compacto" role="alert">
            <p data-testid="erro">{erro.message}</p>
            {erro.retryable ? (
              <button type="button" className="btn pri" data-testid="tentar-de-novo" onClick={() => call.retry()}>
                Tentar de novo
              </button>
            ) : (
              <button type="button" className="btn sec" onClick={() => call.hangup("erro")}>
                Encerrar
              </button>
            )}
          </div>
        )}
        {legendas && state.caption && (
          <div className="leg" data-testid="legenda" aria-live="polite">
            {state.caption}
          </div>
        )}
        <div className="ctrls">
          <button
            type="button"
            className={`mudo${state.muted ? " on" : ""}`}
            data-testid="mudo"
            aria-pressed={state.muted}
            aria-label={state.muted ? "Ligar o microfone" : "Silenciar o microfone"}
            onClick={() => call.setMuted(!state.muted)}
          >
            <IconMic mudo={state.muted} />
          </button>
          <button type="button" className="desligar" data-testid="desligar" aria-label="Desligar" onClick={() => call.hangup("crianca")}>
            <IconDesligar />
          </button>
          <button type="button" className="mudo" data-testid="trocar-som" aria-label="Não ouve a voz? Trocar a saída de som" onClick={() => call.switchOutput()}>
            <IconSom />
          </button>
        </div>
      </div>
    </section>
  );
}
