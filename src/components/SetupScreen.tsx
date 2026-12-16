"use client";

import { useEffect, useRef, useState } from "react";
import type { CallError } from "@/lib/call/api";
import { fmtNum } from "@/lib/format";
import { PRESETS, juntarMissao, textoDoPreset } from "@/lib/presets";
import {
  SANTA_ID,
  comVozEmUso,
  personagemSelecionado,
  vozEmUso,
  type Settings,
} from "@/lib/settings";
import { SILENCIO_MAX_MS, SILENCIO_MIN_MS, TOM_MAX, TOM_MIN, rotuloVoz } from "@/lib/vozes";
import { SantaLogo, SantaRosto, IconLapis } from "./icons";
import { liberarMicrofone, testarVoz } from "./integracao";
import { useFotoUrl, type EstadoVozes } from "./hooks";

export type SetupProps = {
  settings: Settings;
  update: (m: Partial<Settings> | ((s: Settings) => Settings)) => void;
  vozes: EstadoVozes;
  /** Código aceito e guardado neste aparelho ("" se não há). */
  codigoSalvo: string;
  editandoCodigo: boolean;
  rascunho: string;
  statusCodigo: { tipo: "ok" | "erro" | "info"; texto: string } | null;
  onRascunho: (v: string) => void;
  onVerificar: () => void;
  onTrocarCodigo: () => void;
  erro: CallError | null;
  onIniciar: () => void;
  onNovoPersonagem: () => void;
  onEditarPersonagem: (id: string) => void;
  onAbrirDiag: () => void;
};

function Miniatura({ id }: { id: string }) {
  const url = useFotoUrl(id);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className="thumb" src={url} alt="" /> : <span className="thumb vazio" aria-hidden="true" />;
}

export function SetupScreen(p: SetupProps) {
  const { settings: s, update } = p;
  const sel = personagemSelecionado(s);
  const { voz, tom } = vozEmUso(s);
  const [micMsg, setMicMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [vozMsg, setVozMsg] = useState<{ tipo: "ok" | "erro" | "info"; texto: string } | null>(null);
  const [testando, setTestando] = useState(false);

  const erroRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // o erro aparece perto do botão, mas a tela pode ter voltado ao topo: leva o olhar até ele
    if (!p.erro) return;
    if (p.erro.kind === "codigo") {
      const campo = document.getElementById("codigo");
      campo?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      campo?.focus({ preventScroll: true });
    } else {
      erroRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    }
  }, [p.erro]);

  const nomeP = sel?.nome;
  const opcoesVoz = p.vozes.vozes.includes(voz) ? p.vozes.vozes : [voz, ...p.vozes.vozes];
  const codigoAtivo = p.editandoCodigo ? p.rascunho.trim() : p.codigoSalvo;

  async function liberar() {
    setMicMsg(null);
    try {
      const r = await liberarMicrofone();
      if (r === "ok") setMicMsg({ tipo: "ok", texto: "Microfone liberado. A criança não verá o pedido do navegador." });
      else if (r === "negado")
        setMicMsg({ tipo: "erro", texto: "O microfone foi bloqueado. Libere nas configurações do site (cadeado ao lado do endereço) e tente de novo." });
      else setMicMsg({ tipo: "erro", texto: "Este aparelho ou navegador não tem microfone disponível para o app." });
    } catch {
      setMicMsg({ tipo: "erro", texto: "Não consegui pedir o microfone agora. Tente de novo." });
    }
  }

  async function testar() {
    if (!codigoAtivo) {
      setVozMsg({ tipo: "erro", texto: "Digite o código de acesso antes de testar a voz." });
      return;
    }
    setTestando(true);
    setVozMsg({ tipo: "info", texto: "Tocando a voz de teste…" });
    try {
      const r = await testarVoz(codigoAtivo, voz, tom, sel ? "foto" : "papai-noel");
      setVozMsg({ tipo: r.st === "ok" ? "ok" : r.st === "warn" ? "info" : "erro", texto: r.info.charAt(0).toUpperCase() + r.info.slice(1) });
    } catch (e) {
      setVozMsg({ tipo: "erro", texto: e instanceof Error && e.message ? e.message : "Não consegui tocar a voz de teste agora." });
    } finally {
      setTestando(false);
    }
  }

  function aplicarPreset(i: number) {
    const texto = textoDoPreset(PRESETS[i], s.nome, nomeP);
    update((x) => ({ ...x, missao: juntarMissao(x.missao, texto) }));
  }

  const idadeNum = s.idade.replace(/\D/g, "");

  return (
    <section className="scr panel on" data-testid="tela-setup" aria-label="Área dos pais">
      <div className="wrap">
        <header>
          <SantaLogo />
          <div>
            <h1>Ligação do Papai Noel</h1>
            <p>Área dos pais. Prepare a chamada e depois entregue o celular.</p>
          </div>
        </header>

        <div className="card">
          <h2>Código de acesso</h2>
          {!p.editandoCodigo && p.codigoSalvo ? (
            <div className="inl" style={{ marginTop: 6 }}>
              <span className="okline">Código salvo neste aparelho</span>
              <button type="button" className="btn sec" data-testid="codigo-trocar" onClick={p.onTrocarCodigo}>
                Trocar
              </button>
            </div>
          ) : (
            <>
              <p className="hint">Peça o código a quem publicou o app. Você digita uma vez e ele fica guardado neste aparelho.</p>
              <label htmlFor="codigo">Código</label>
              <input
                id="codigo"
                data-testid="codigo"
                type="password"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={p.rascunho}
                onChange={(e) => p.onRascunho(e.target.value)}
                placeholder="Digite o código"
              />
              <div className="inl">
                <button
                  type="button"
                  className="btn sec"
                  data-testid="codigo-verificar"
                  disabled={!p.rascunho.trim() || p.vozes.origem === "carregando"}
                  onClick={p.onVerificar}
                >
                  Verificar
                </button>
              </div>
            </>
          )}
          {p.statusCodigo && (
            <p className={`status ${p.statusCodigo.tipo}`} data-testid="codigo-status" role="status">
              {p.statusCodigo.texto}
            </p>
          )}
        </div>

        <div className="card">
          <h2>Quem vai atender</h2>
          <div className="row">
            <div>
              <label htmlFor="nome">Nome da criança</label>
              <input id="nome" data-testid="nome" type="text" autoComplete="off" placeholder="Ex.: Lucas" maxLength={40} value={s.nome} onChange={(e) => update({ nome: e.target.value })} />
            </div>
            <div>
              <label htmlFor="idade">Idade</label>
              <input id="idade" data-testid="idade" type="text" inputMode="numeric" autoComplete="off" placeholder="5" maxLength={3} value={idadeNum} onChange={(e) => update({ idade: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
            </div>
          </div>
          <label htmlFor="familia">Família (como a criança chama)</label>
          <input id="familia" data-testid="familia" type="text" autoComplete="off" placeholder="Ex.: papai Arthur, mamãe, a irmã Bia, o cachorro Thor" maxLength={300} value={s.familia} onChange={(e) => update({ familia: e.target.value })} />
          <label htmlFor="detalhes">Coisas que {sel ? "o personagem" : "o Papai Noel"} “sabe”</label>
          <textarea id="detalhes" data-testid="detalhes" placeholder="Ex.: adora dinossauros e Homem-Aranha, começou a natação, perdeu um dente semana passada" maxLength={1200} value={s.detalhes} onChange={(e) => update({ detalhes: e.target.value })} />
        </div>

        <div className="card">
          <h2>Quem vai ligar</h2>
          <p className="hint">O Papai Noel é animado. Para outro personagem, crie um com uma foto: ela fica de fundo na chamada e só fica neste aparelho.</p>
          <div className="pers-grid">
            <div className="pers-wrap">
              <button type="button" className={`pers${!sel ? " sel" : ""}`} data-testid="personagem" data-id={SANTA_ID} aria-pressed={!sel} onClick={() => update({ personagemId: SANTA_ID })}>
                <span className="thumb santa" aria-hidden="true">
                  <SantaRosto size={52} />
                </span>
                <span className="pn">Papai Noel</span>
              </button>
            </div>
            {s.personagens.map((c) => (
              <div className="pers-wrap" key={c.id}>
                <button type="button" className={`pers${sel?.id === c.id ? " sel" : ""}`} data-testid="personagem" data-id={c.id} aria-pressed={sel?.id === c.id} onClick={() => update({ personagemId: c.id })}>
                  <Miniatura id={c.id} />
                  <span className="pn">{c.nome}</span>
                </button>
                <button type="button" className="pers-edit" data-testid="editar-personagem" data-id={c.id} aria-label={`Editar ${c.nome}`} onClick={() => p.onEditarPersonagem(c.id)}>
                  <IconLapis />
                </button>
              </div>
            ))}
            <div className="pers-wrap">
              <button type="button" className="pers novo" data-testid="novo-personagem" onClick={p.onNovoPersonagem}>
                <span className="thumb mais" aria-hidden="true">+</span>
                <span className="pn">Novo personagem</span>
              </button>
            </div>
          </div>
        </div>

        <div className="card">
          <h2>Missão desta ligação</h2>
          <p className="hint">Escreva como se falasse com {sel ? nomeP : "o Papai Noel"}. A criança nunca fica sabendo que vocês pediram.</p>
          <div className="chips">
            {PRESETS.map((pr, i) => (
              <button key={pr.rotulo} type="button" className="chip" data-testid="preset" data-i={i} onClick={() => aplicarPreset(i)}>
                {pr.rotulo}
              </button>
            ))}
          </div>
          <textarea id="missao" data-testid="missao" aria-label="Missão desta ligação" placeholder="Ex.: Papai Noel, conversa com meu filho e tenta descobrir o que ele quer de aniversário." maxLength={1500} value={s.missao} onChange={(e) => update({ missao: e.target.value })} />
        </div>

        <div className="card">
          <h2>Voz {sel ? `de ${nomeP}` : "do Papai Noel"}</h2>
          <p className="hint">Teste e fique com a que mais combina. Abaixo de 1, o tom fica mais grave e mais devagar, como o de um vovô.</p>
          <label htmlFor="voz">Voz</label>
          <select id="voz" data-testid="voz" value={voz} onChange={(e) => update((x) => comVozEmUso(x, { voz: e.target.value }))}>
            {opcoesVoz.map((v) => (
              <option key={v} value={v}>
                {rotuloVoz(v)}
              </option>
            ))}
          </select>
          <label htmlFor="tom">
            Tom da voz: <span data-testid="tom-valor">{fmtNum(tom)}</span>
          </label>
          <input id="tom" data-testid="tom" type="range" min={TOM_MIN} max={TOM_MAX} step={0.01} value={tom} onChange={(e) => update((x) => comVozEmUso(x, { tom: Number(e.target.value) }))} />
          <div className="inl">
            <button type="button" className="btn sec" data-testid="testar-voz" disabled={testando} onClick={testar}>
              {testando ? "Tocando…" : "Testar voz"}
            </button>
            <button type="button" className="btn sec" data-testid="liberar-mic" onClick={liberar}>
              Liberar microfone
            </button>
          </div>
          {vozMsg && (
            <p className={`status ${vozMsg.tipo}`} data-testid="voz-status" role="status">
              {vozMsg.texto}
            </p>
          )}
          {micMsg && (
            <p className={`status ${micMsg.tipo}`} data-testid="mic-status" role="status">
              {micMsg.texto}
            </p>
          )}

          <label htmlFor="silencio">
            Espera pelo silêncio: <span>{fmtNum(s.silencioMs / 1000, 1)} s</span>
          </label>
          <input id="silencio" data-testid="silencio" type="range" min={SILENCIO_MIN_MS} max={SILENCIO_MAX_MS} step={100} value={s.silencioMs} onChange={(e) => update({ silencioMs: Number(e.target.value) })} />
          <p className="dica">Quanto tempo calado até {sel ? "o personagem" : "o Papai Noel"} entender que a criança terminou de falar. Criança pequena precisa de mais.</p>
          <label className="sw">
            <input type="checkbox" data-testid="interromper" checked={s.interromper} onChange={(e) => update({ interromper: e.target.checked })} />
            Interromper quando a criança fala
          </label>
          <label className="sw">
            <input type="checkbox" data-testid="legendas" checked={s.legendas} onChange={(e) => update({ legendas: e.target.checked })} />
            Mostrar legendas na chamada
          </label>
        </div>

        {p.erro && (
          <div className="erro-box" role="alert" ref={erroRef}>
            <p data-testid="erro">{p.erro.message}</p>
            <button type="button" className="btn sec" data-testid="tentar-de-novo" onClick={p.onIniciar}>
              Tentar de novo
            </button>
          </div>
        )}

        <button className="btn big" data-testid="iniciar" type="button" onClick={p.onIniciar}>
          Iniciar ligação
        </button>
        <div className="inl" style={{ justifyContent: "center", marginTop: 16 }}>
          <button className="btn out" data-testid="abrir-diag" type="button" onClick={p.onAbrirDiag}>
            Diagnóstico: testar tudo
          </button>
        </div>
        <ul className="tips">
          <li>Depois de tocar em Iniciar, o celular começa a tocar. Entregue para a criança atender.</li>
          <li>Na chamada, segure por 1,5 segundo o botão de três pontinhos (canto de cima) para abrir as instruções secretas.</li>
          <li>No iPhone, tire o aparelho do modo silencioso antes de ligar.</li>
          <li>Toque em “Liberar microfone” antes de entregar o celular, para a criança não ver o pedido do navegador.</li>
        </ul>
      </div>
    </section>
  );
}
