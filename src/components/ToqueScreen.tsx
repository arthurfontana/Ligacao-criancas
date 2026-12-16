"use client";

import type { CallError } from "@/lib/call/api";
import { IconDesligar, IconVideo, SantaRosto } from "./icons";

type Props = {
  nome: string;
  local: string;
  /** URL da foto (personagem com foto) ou null (Papai Noel). */
  fotoUrl: string | null;
  /** A sessão e o microfone estão prontos: dá para atender. */
  pronta: boolean;
  /** Erro aparecido durante o toque (ex.: provedor fora do ar): só os pais veem. */
  erro: CallError | null;
  onAtender: () => void;
  onRecusar: () => void;
  onTentar: () => void;
  onVoltar: () => void;
};

export function ToqueScreen({ nome, local, fotoUrl, pronta, erro, onAtender, onRecusar, onTentar, onVoltar }: Props) {
  return (
    <section className="scr" id="ring" data-testid="tela-toque" aria-label="Chamada recebida">
      <div className="who">
        <div className="avatar">
          {fotoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fotoUrl} alt="" />
          ) : (
            <SantaRosto />
          )}
        </div>
        <h2>{nome}</h2>
        <p>Chamada de vídeo{local ? ` · ${local}` : ""}</p>
      </div>

      {erro && (
        <div className="aviso-pais" role="alert">
          <strong>Aviso para os pais</strong>
          <p data-testid="erro">{erro.message}</p>
          <div className="inl" style={{ justifyContent: "center" }}>
            {erro.retryable && (
              <button type="button" className="btn pri" data-testid="tentar-de-novo" onClick={onTentar}>
                Tentar de novo
              </button>
            )}
            <button type="button" className="btn sec" data-testid="voltar-toque" onClick={onVoltar}>
              Voltar
            </button>
          </div>
        </div>
      )}

      <div className="acts">
        <div className="act">
          <button type="button" className="round r" data-testid="recusar" aria-label="Recusar" onClick={onRecusar}>
            <IconDesligar size={34} />
          </button>
          Recusar
        </div>
        <div className="act">
          <button type="button" className={`round g${pronta ? "" : " espera"}`} data-testid="atender" aria-label="Atender" disabled={!pronta} onClick={onAtender}>
            <IconVideo />
          </button>
          Atender
        </div>
      </div>
    </section>
  );
}
