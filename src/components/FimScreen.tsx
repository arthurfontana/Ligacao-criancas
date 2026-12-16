"use client";

import { useEffect, useRef, useState } from "react";
import type { CallController, CallState } from "@/lib/call/api";
import { fmt } from "@/lib/format";

type Props = {
  call: CallController;
  state: CallState;
  /** Duração fixada quando a chamada acabou. */
  duracaoMs: number;
  onLigarDeNovo: () => void;
  onAreaDosPais: () => void;
};

type Resumo = { estado: "carregando" } | { estado: "ok"; texto: string } | { estado: "erro"; texto: string } | { estado: "nenhum" };

export function FimScreen({ call, state, duracaoMs, onLigarDeNovo, onAreaDosPais }: Props) {
  const [resumo, setResumo] = useState<Resumo>({ estado: "carregando" });
  const promessa = useRef<Promise<string> | null>(null);

  useEffect(() => {
    // o resumo é pedido uma única vez por ligação (a promessa fica guardada: o StrictMode monta duas vezes), e só se houve conversa
    if (state.transcript.length === 0) {
      setResumo({ estado: "nenhum" });
      return;
    }
    let vivo = true;
    if (!promessa.current) promessa.current = call.fetchSummary();
    promessa.current
      .then((t) => vivo && setResumo(t.trim() ? { estado: "ok", texto: t.trim() } : { estado: "nenhum" }))
      .catch((e) => vivo && setResumo({ estado: "erro", texto: e instanceof Error && e.message ? e.message : "Não consegui preparar o resumo agora." }));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="scr" id="ended" data-testid="tela-fim" aria-label="Chamada encerrada">
      <div className="fim-corpo">
        <h2>Chamada encerrada</h2>
        <p data-testid="duracao">Duração {fmt(duracaoMs)}</p>

        <div className="resumo-card" aria-live="polite">
          <h3>Resumo para os pais</h3>
          {resumo.estado === "carregando" && (
            <p className="mudo-txt" data-testid="resumo">
              Preparando o resumo…
            </p>
          )}
          {resumo.estado === "ok" && <p data-testid="resumo">{resumo.texto}</p>}
          {resumo.estado === "erro" && (
            <p className="mudo-txt" data-testid="resumo">
              {resumo.texto}
            </p>
          )}
          {resumo.estado === "nenhum" && (
            <p className="mudo-txt" data-testid="resumo">
              Não houve conversa para resumir.
            </p>
          )}
          {state.pedidos.length > 0 && (
            <div data-testid="fim-pedidos">
              <b>Pedidos anotados</b>
              <ul>
                {state.pedidos.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <button type="button" className="btn big" data-testid="ligar-de-novo" onClick={onLigarDeNovo}>
          Ligar de novo
        </button>
        <button type="button" className="btn sec largo" data-testid="area-dos-pais" onClick={onAreaDosPais}>
          Área dos pais
        </button>
      </div>
    </section>
  );
}
