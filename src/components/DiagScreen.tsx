"use client";

import { useRef, useState } from "react";
import type { CallController } from "@/lib/call/api";
import { fmtNum } from "@/lib/format";
import type { Scene } from "@/lib/scene/api";
import type { ConversaCfg } from "@/lib/types";
import { diagCodigo, diagMicrofone, diagSino, diagSuporte, testarVoz, type DiagResultado } from "./integracao";

type St = "pend" | "run" | DiagResultado["st"];
type Item = { id: string; rotulo: string; st: St; info: string };

const ITENS: { id: string; rotulo: string }[] = [
  { id: "suporte", rotulo: "Navegador" },
  { id: "mic", rotulo: "Microfone" },
  { id: "codigo", rotulo: "Código de acesso" },
  { id: "openai", rotulo: "Conexão e voz (OpenAI)" },
  { id: "sino", rotulo: "Áudio e sino" },
  { id: "desenho", rotulo: "Desenho do personagem" },
  { id: "fluidez", rotulo: "Fluidez da animação" },
];

const ROTULO_ST: Record<St, string> = { pend: "Aguardando", run: "Testando…", ok: "OK", warn: "Atenção", fail: "Falhou" };

type Props = {
  codigo: string;
  cfg: ConversaCfg;
  voz: string;
  velocidade: number;
  personagemNome: string;
  scene: Scene | null;
  /** Última ligação feita (para o registro técnico). */
  ultimaCall: CallController | null;
  onSair: () => void;
};

const nl = (ms: number) => `${fmtNum(ms, 0)} ms`;

export function DiagScreen({ codigo, cfg, voz, velocidade, personagemNome, scene, ultimaCall, onSair }: Props) {
  const [itens, setItens] = useState<Item[]>(ITENS.map((i) => ({ ...i, st: "pend", info: "" })));
  const [rodando, setRodando] = useState(false);
  const [relatorio, setRelatorio] = useState("");
  const [copiado, setCopiado] = useState("");
  const resultados = useRef<Item[]>([]);

  const marcar = (id: string, st: St, info = "") => {
    setItens((lista) => lista.map((i) => (i.id === id ? { ...i, st, info } : i)));
    resultados.current = resultados.current.filter((i) => i.id !== id);
    const base = ITENS.find((i) => i.id === id);
    if (base) resultados.current.push({ ...base, st, info });
  };

  async function exec(id: string, aviso: string, fn: () => Promise<DiagResultado>) {
    marcar(id, "run", aviso);
    try {
      const r = await fn();
      marcar(id, r.st, r.info);
    } catch (e) {
      marcar(id, "fail", e instanceof Error && e.message ? e.message : "O teste falhou sem explicação.");
    }
  }

  async function rodar() {
    setRodando(true);
    setCopiado("");
    resultados.current = [];
    setItens(ITENS.map((i) => ({ ...i, st: "pend", info: "" })));
    const semCodigo = async (): Promise<DiagResultado> => ({ st: "warn", info: "Sem código de acesso: digite na área dos pais." });

    await exec("suporte", "", async () => diagSuporte());
    await exec("mic", "Fale uma frase agora…", () => diagMicrofone(4000));
    await exec("codigo", "", () => (codigo ? diagCodigo(codigo) : semCodigo()));
    await exec("openai", "Aumente o volume: vai tocar uma frase de teste.", () =>
      codigo ? testarVoz(codigo, voz, velocidade, cfg.personagem.tipo).then((r) => ({ ...r, info: r.info.charAt(0).toUpperCase() + r.info.slice(1) })) : semCodigo(),
    );
    await exec("sino", "", async () => diagSino());
    await exec("desenho", "", async () => {
      if (!scene) return { st: "fail", info: "A cena ainda não carregou." };
      const pronto = scene.layersReady();
      const total = scene.layersTotal();
      const info = `${pronto} de ${total} camada(s) prontas; desenhadas em ${nl(scene.rasterMs())}.`;
      return { st: pronto >= total ? "ok" : "fail", info };
    });
    await exec("fluidez", "Medindo por 2,5 segundos…", async () => {
      if (!scene) return { st: "fail", info: "A cena ainda não carregou." };
      const f = await scene.measureFps(2500);
      const info = `${fmtNum(f.fps, 0)} quadros por segundo (p95 ${fmtNum(f.p95, 0)} ms, desenho ${fmtNum(f.drawMs, 1)} ms por quadro).`;
      return { st: f.fps >= 50 ? "ok" : f.fps >= 30 ? "warn" : "fail", info };
    });

    setRelatorio(montarRelatorio());
    setRodando(false);
  }

  function montarRelatorio(): string {
    const linhas: string[] = [];
    try {
      linhas.push(`Aparelho: ${navigator.userAgent}`);
      linhas.push(`Tela: ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x`);
    } catch {
      /* sem navigator */
    }
    linhas.push(`Personagem: ${personagemNome} · voz ${voz} · velocidade ${fmtNum(velocidade)}`);
    linhas.push("");
    for (const i of ITENS) {
      const r = resultados.current.find((x) => x.id === i.id);
      linhas.push(`[${(r ? ROTULO_ST[r.st] : "não rodou").toUpperCase()}] ${i.rotulo}${r?.info ? `: ${r.info}` : ""}`);
    }
    const log = ultimaCall?.log() ?? [];
    if (log.length) {
      linhas.push("", "Registro da última ligação:", ...log.slice(-60));
    }
    return linhas.join("\n");
  }

  async function copiar() {
    const texto = relatorio || montarRelatorio();
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado("Copiado!");
    } catch {
      try {
        const area = document.querySelector<HTMLTextAreaElement>('[data-testid="relatorio"]');
        area?.focus();
        area?.select();
        setCopiado(document.execCommand("copy") ? "Copiado!" : "Selecione o texto e copie à mão.");
      } catch {
        setCopiado("Selecione o texto e copie à mão.");
      }
    }
  }

  return (
    <section className="scr panel on" data-testid="tela-diag" aria-label="Diagnóstico">
      <div className="wrap">
        <header>
          <div>
            <h1>Diagnóstico</h1>
            <p>Roda cada peça da ligação neste aparelho e mostra o que funcionou.</p>
          </div>
        </header>
        <div className="card">
          <h2>Testes automáticos</h2>
          <p className="hint">Aumente o volume. Vai tocar uma frase de teste e, no começo, fale perto do microfone por 4 segundos.</p>
          <button type="button" className="btn big" data-testid="rodar-diag" disabled={rodando} onClick={rodar}>
            {rodando ? "Testando…" : "Rodar todos os testes"}
          </button>
          <ul className="dlist">
            {itens.map((i) => (
              <li key={i.id} data-testid="diag-item" data-id={i.id} data-st={i.st}>
                <span className={`tag ${i.st}`}>{ROTULO_ST[i.st]}</span>
                <div>
                  <b>{i.rotulo}</b>
                  <span className="inf">{i.info}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2>Relatório</h2>
          <p className="hint">Copie e cole numa mensagem se algo der errado.</p>
          <textarea className="drep" data-testid="relatorio" readOnly value={relatorio} placeholder="O relatório aparece aqui depois dos testes." />
          <div className="inl">
            <button type="button" className="btn sec" data-testid="copiar-relatorio" onClick={copiar}>
              Copiar relatório
            </button>
            <span role="status" className="copiado">
              {copiado}
            </span>
          </div>
        </div>
        <button type="button" className="btn out" data-testid="sair-diag" style={{ width: "100%" }} onClick={onSair}>
          Voltar para a área dos pais
        </button>
      </div>
    </section>
  );
}
