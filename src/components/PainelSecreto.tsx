"use client";

import { useEffect, useRef, useState } from "react";
import type { CallController, CallState, TranscriptItem } from "@/lib/call/api";

type Props = {
  call: CallController;
  state: CallState;
  /** Nome do personagem, para a transcrição. */
  nome: string;
  onFechar: () => void;
};

function rotulo(item: TranscriptItem, nome: string, nomeCrianca: string): string {
  if (item.role === "user") return nomeCrianca;
  if (item.role === "assistant") return nome;
  if (item.role === "pais") return "Pais";
  return "Aviso";
}

export function PainelSecreto({ call, state, nome, onFechar }: Props) {
  const [instr, setInstr] = useState("");
  const [digitado, setDigitado] = useState("");
  const [feito, setFeito] = useState("");
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // acompanha a conversa: rola a transcrição para a última fala
    const el = fim.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.transcript]);

  const aviso = (t: string) => {
    setFeito(t);
    setTimeout(() => setFeito((x) => (x === t ? "" : x)), 2500);
  };
  const texto = instr.trim();

  return (
    <section className="scr" id="secret" data-testid="painel-secreto" role="dialog" aria-modal="true" aria-label="Painel secreto dos pais">
      <div className="sheet">
        <h2>Painel dos pais</h2>
        <p className="hint">Só os pais veem. {nome} segue as instruções sem contar para a criança.</p>

        <div className="transc" data-testid="transcricao" ref={fim} tabIndex={0} aria-label="Transcrição da conversa" aria-live="polite">
          {state.transcript.length === 0 && <p className="vazio">A conversa vai aparecer aqui.</p>}
          {state.transcript.map((t) => (
            <p key={t.id} className={`fala ${t.role}${t.unheard ? " nao-ouvida" : ""}`}>
              <b>{rotulo(t, nome, "Criança")}:</b> {t.text}
            </p>
          ))}
        </div>

        <label htmlFor="instr">Instrução secreta</label>
        <textarea id="instr" data-testid="instr" placeholder="Ex.: Pergunte se ele comeu a salada hoje e elogie muito." maxLength={500} value={instr} onChange={(e) => setInstr(e.target.value)} />
        <div className="grid">
          <button
            type="button"
            className="btn pri"
            data-testid="instr-agora"
            disabled={!texto}
            onClick={() => {
              call.sayNow(texto);
              setInstr("");
              aviso("Enviado: ele fala disso agora.");
            }}
          >
            {nome} fala disso agora
          </button>
          <button
            type="button"
            className="btn sec"
            data-testid="instr-depois"
            disabled={!texto}
            onClick={() => {
              call.addNote(texto);
              setInstr("");
              aviso("Anotado para as próximas respostas.");
            }}
          >
            Usar na próxima resposta
          </button>
          <button
            type="button"
            className="btn grn"
            data-testid="despedir"
            onClick={() => {
              call.askGoodbye();
              aviso("Pedi para se despedir.");
            }}
          >
            Pedir para se despedir
          </button>
          <button type="button" className="btn dang" data-testid="encerrar-agora" onClick={() => call.hangup("pais")}>
            Encerrar agora
          </button>
        </div>

        <form
          className="digitar"
          onSubmit={(e) => {
            e.preventDefault();
            const t = digitado.trim();
            if (!t) return;
            call.typeForChild(t);
            setDigitado("");
            aviso("Enviado como se a criança tivesse dito.");
          }}
        >
          <label htmlFor="digitar">Digitar pela criança (reserva)</label>
          <div className="digitar-linha">
            <input id="digitar" data-testid="digitar" type="text" autoComplete="off" placeholder="O que a criança diria" maxLength={500} value={digitado} onChange={(e) => setDigitado(e.target.value)} />
            <button type="submit" className="btn sec" data-testid="digitar-enviar" disabled={!digitado.trim()}>
              Enviar
            </button>
          </div>
        </form>

        <div className="info" aria-live="polite">
          {feito && <p className="feito">{feito}</p>}
          <div data-testid="notas">
            <b>Em vigor nas próximas respostas:</b>
            {state.notas.length ? (
              <ul>
                {state.notas.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            ) : (
              <span> nenhuma</span>
            )}
          </div>
          <div data-testid="pedidos">
            <b>Pedidos anotados:</b>
            {state.pedidos.length ? (
              <ul>
                {state.pedidos.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            ) : (
              <span> nenhum</span>
            )}
          </div>
        </div>

        <button type="button" className="btn out-claro fechar" data-testid="fechar-painel" onClick={onFechar}>
          Fechar
        </button>
      </div>
    </section>
  );
}
