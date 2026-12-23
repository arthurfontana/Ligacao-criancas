"use client";

import { useEffect, useRef, useState } from "react";
import type { CallError } from "@/lib/call/api";
import { fmtNum } from "@/lib/format";
import { PRESETS, juntarMissao, textoDoPreset } from "@/lib/presets";
import { SANTA_ID, SANTA_REAL_ID, comVozEmUso, ehSantaRealista, personagemSelecionado, vozEmUso, type Settings } from "@/lib/settings";
import { PACIENCIAS, VELOCIDADE_MAX, VELOCIDADE_MIN, VOZES, isPaciencia, rotuloVoz } from "@/lib/vozes";
import { SantaLogo, SantaRosto, IconLapis } from "./icons";
import { testarVoz } from "./integracao";
import { useFotoUrl } from "./hooks";
import { RostoRealista } from "./RostoRealista";

export type SetupProps = {
  settings: Settings;
  update: (m: Partial<Settings> | ((s: Settings) => Settings)) => void;
  /** Código aceito e guardado neste aparelho ("" se não há). */
  codigoSalvo: string;
  editandoCodigo: boolean;
  verificando: boolean;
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
  /** Muda a cada gravação de foto/rosto/3D do Papai Noel realista (recarrega miniaturas e cena). */
  versaoRosto: number;
  onRostoMudou: () => void;
};

function Miniatura({ id, versao = 0 }: { id: string; versao?: number }) {
  const url = useFotoUrl(id, versao);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className="thumb" src={url} alt="" /> : <span className="thumb vazio" aria-hidden="true" />;
}

/** Botão do Papai Noel realista: mostra o rosto guardado ou um marcador "novo". */
function RealistaItem({ selecionado, versao, onEscolher }: { selecionado: boolean; versao: number; onEscolher: () => void }) {
  const url = useFotoUrl(SANTA_REAL_ID, versao);
  return (
    <div className="pers-wrap">
      <button type="button" className={`pers${selecionado ? " sel" : ""}`} data-testid="personagem" data-id={SANTA_REAL_ID} aria-pressed={selecionado} onClick={onEscolher}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="thumb" src={url} alt="" />
        ) : (
          <span className="thumb santa real" aria-hidden="true">
            <SantaRosto size={52} />
          </span>
        )}
        <span className="pn">Papai Noel realista</span>
        {!url && <span className="selo-novo">novo</span>}
      </button>
    </div>
  );
}

/**
 * Área dos pais em uma tela só: código (só na primeira vez) → quem liga → nome e idade → missão → Ligar agora.
 * Família, coisas que o personagem "sabe" e os ajustes de voz ficam em blocos recolhidos.
 * O pedido do microfone aparece ao tocar em "Ligar agora", ainda na mão dos pais, antes de o telefone tocar.
 */
export function SetupScreen(p: SetupProps) {
  const { settings: s, update } = p;
  const sel = personagemSelecionado(s);
  const real = ehSantaRealista(s);
  const { voz, velocidade } = vozEmUso(s);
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

  const nomeP = sel?.nome ?? "Papai Noel";
  const opcoesVoz = VOZES.some((v) => v.id === voz) ? VOZES.map((v) => v.id) : [voz, ...VOZES.map((v) => v.id)];
  const codigoAtivo = p.editandoCodigo ? p.rascunho.trim() : p.codigoSalvo;
  const pedirCodigo = p.editandoCodigo || !p.codigoSalvo;

  async function testar() {
    if (!codigoAtivo) {
      setVozMsg({ tipo: "erro", texto: "Digite o código de acesso antes de testar a voz." });
      return;
    }
    setTestando(true);
    setVozMsg({ tipo: "info", texto: "Tocando a voz de teste…" });
    try {
      const r = await testarVoz(codigoAtivo, voz, velocidade, sel ? "foto" : "papai-noel");
      setVozMsg({ tipo: r.st === "ok" ? "ok" : r.st === "warn" ? "info" : "erro", texto: r.info.charAt(0).toUpperCase() + r.info.slice(1) });
    } catch (e) {
      setVozMsg({ tipo: "erro", texto: e instanceof Error && e.message ? e.message : "Não consegui tocar a voz de teste agora." });
    } finally {
      setTestando(false);
    }
  }

  function aplicarPreset(i: number) {
    const texto = textoDoPreset(PRESETS[i], s.nome, sel?.nome);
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
            <p>Preencha o básico, toque em Ligar agora e entregue o celular quando tocar.</p>
          </div>
        </header>

        {pedirCodigo && (
          <div className="card">
            <h2>Código de acesso</h2>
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
              onKeyDown={(e) => e.key === "Enter" && p.rascunho.trim() && p.onVerificar()}
              placeholder="Digite o código"
            />
            <div className="inl">
              <button type="button" className="btn sec" data-testid="codigo-verificar" disabled={!p.rascunho.trim() || p.verificando} onClick={p.onVerificar}>
                {p.verificando ? "Verificando…" : "Verificar"}
              </button>
            </div>
            {p.statusCodigo && (
              <p className={`status ${p.statusCodigo.tipo}`} data-testid="codigo-status" role="status">
                {p.statusCodigo.texto}
              </p>
            )}
          </div>
        )}

        <div className="card">
          <h2>Quem vai ligar</h2>
          <div className="pers-grid">
            <div className="pers-wrap">
              <button type="button" className={`pers${!sel && !real ? " sel" : ""}`} data-testid="personagem" data-id={SANTA_ID} aria-pressed={!sel && !real} onClick={() => update({ personagemId: SANTA_ID })}>
                <span className="thumb santa" aria-hidden="true">
                  <SantaRosto size={52} />
                </span>
                <span className="pn">Papai Noel</span>
              </button>
            </div>
            <RealistaItem selecionado={real} versao={p.versaoRosto} onEscolher={() => update({ personagemId: SANTA_REAL_ID })} />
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
                <span className="pn">Outro (com foto)</span>
              </button>
            </div>
          </div>
        </div>

        {real && (
          <RostoRealista
            id={SANTA_REAL_ID}
            codigo={codigoAtivo}
            versao={p.versaoRosto}
            onMudou={p.onRostoMudou}
            onFaltaCodigo={() => {
              if (!p.editandoCodigo) p.onTrocarCodigo();
              setTimeout(() => document.getElementById("codigo")?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 50);
            }}
            tem3d={s.santaReal3d}
            onTem3d={(v) => update({ santaReal3d: v })}
          />
        )}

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
          <label htmlFor="missao">Missão secreta (opcional)</label>
          <div className="chips">
            {PRESETS.map((pr, i) => (
              <button key={pr.rotulo} type="button" className="chip" data-testid="preset" data-i={i} onClick={() => aplicarPreset(i)}>
                {pr.rotulo}
              </button>
            ))}
          </div>
          <textarea
            id="missao"
            data-testid="missao"
            placeholder={`Ex.: ${nomeP}, descubra o que ele quer de presente e elogie que ele está comendo salada.`}
            maxLength={1500}
            value={s.missao}
            onChange={(e) => update({ missao: e.target.value })}
          />
          <p className="dica">A criança nunca fica sabendo que vocês pediram.</p>
          <p className="dica" data-testid="quem-fala">
            Quem vai falar: <b>{nomeP}</b>.{!sel && " Para ser outro personagem, com o nome e o jeito dele, crie em “Outro (com foto)”, lá em cima."}
          </p>
        </div>

        <details className="card" data-testid="mais-detalhes">
          <summary>
            <span>
              Mais detalhes sobre a criança
              <small>Família e coisas que {nomeP} “sabe”. Deixa a conversa mais mágica.</small>
            </span>
          </summary>
          <div className="corpo">
            <label htmlFor="familia">Família (como a criança chama)</label>
            <input id="familia" data-testid="familia" type="text" autoComplete="off" placeholder="Ex.: papai Arthur, mamãe, a irmã Bia, o cachorro Thor" maxLength={300} value={s.familia} onChange={(e) => update({ familia: e.target.value })} />
            <label htmlFor="detalhes">Coisas que {nomeP} “sabe”</label>
            <textarea id="detalhes" data-testid="detalhes" placeholder="Ex.: adora dinossauros e Homem-Aranha, começou a natação, perdeu um dente semana passada" maxLength={1200} value={s.detalhes} onChange={(e) => update({ detalhes: e.target.value })} />
          </div>
        </details>

        <details className="card" data-testid="ajustes">
          <summary>
            <span>
              Voz e ajustes
              <small>{rotuloVoz(voz).split(" · ")[0]} · velocidade {fmtNum(velocidade)} · {PACIENCIAS.find((x) => x.id === s.paciencia)?.rotulo.toLowerCase()}</small>
            </span>
          </summary>
          <div className="corpo">
            <label htmlFor="voz">Voz {sel ? `de ${nomeP}` : "do Papai Noel"}</label>
            <select id="voz" data-testid="voz" value={voz} onChange={(e) => update((x) => comVozEmUso(x, { voz: e.target.value }))}>
              {opcoesVoz.map((v) => (
                <option key={v} value={v}>
                  {rotuloVoz(v)}
                </option>
              ))}
            </select>
            <label htmlFor="velocidade">
              Velocidade da fala: <span data-testid="velocidade-valor">{fmtNum(velocidade)}</span>
            </label>
            <input id="velocidade" data-testid="velocidade" type="range" min={VELOCIDADE_MIN} max={VELOCIDADE_MAX} step={0.05} value={velocidade} onChange={(e) => update((x) => comVozEmUso(x, { velocidade: Number(e.target.value) }))} />
            <div className="inl">
              <button type="button" className="btn sec" data-testid="testar-voz" disabled={testando} onClick={testar}>
                {testando ? "Tocando…" : "Testar voz"}
              </button>
            </div>
            {vozMsg && (
              <p className={`status ${vozMsg.tipo}`} data-testid="voz-status" role="status">
                {vozMsg.texto}
              </p>
            )}
            <label htmlFor="paciencia">Esperar a criança terminar de falar</label>
            <select id="paciencia" data-testid="paciencia" value={s.paciencia} onChange={(e) => isPaciencia(e.target.value) && update({ paciencia: e.target.value })}>
              {PACIENCIAS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.rotulo}
                </option>
              ))}
            </select>
            <label className="sw">
              <input type="checkbox" data-testid="viva-voz" checked={s.vivaVoz} onChange={(e) => update({ vivaVoz: e.target.checked })} />
              Viva-voz (som alto)
            </label>
            <p className="dica">Com o viva-voz, o microfone espera o personagem terminar de falar. Desligue para a criança poder interromper (o som fica mais baixo).</p>
            <label className="sw">
              <input type="checkbox" data-testid="interromper" checked={s.interromper && !s.vivaVoz} disabled={s.vivaVoz} onChange={(e) => update({ interromper: e.target.checked })} />
              A criança pode interromper falando
            </label>
            <label className="sw">
              <input type="checkbox" data-testid="legendas" checked={s.legendas} onChange={(e) => update({ legendas: e.target.checked })} />
              Mostrar legendas na chamada
            </label>
          </div>
        </details>

        {p.erro && (
          <div className="erro-box" role="alert" ref={erroRef}>
            <p data-testid="erro">{p.erro.message}</p>
            <button type="button" className="btn sec" data-testid="tentar-de-novo" onClick={p.onIniciar}>
              Tentar de novo
            </button>
          </div>
        )}

        <button className="btn big" data-testid="iniciar" type="button" onClick={p.onIniciar}>
          Ligar agora
        </button>
        <ul className="tips">
          <li>Ao tocar em Ligar agora, aceite o pedido do microfone. Quando o celular tocar, entregue para a criança atender.</li>
          <li>Na chamada, segure por 1,5 segundo os três pontinhos (canto de cima) para mandar instruções secretas.</li>
          <li>No iPhone, tire o aparelho do modo silencioso antes de ligar.</li>
          <li>Não ouviu a voz? Na chamada, toque no botão do alto-falante, à direita do vermelho, e aumente o volume.</li>
        </ul>
        <div className="codigo-salvo">
          {!pedirCodigo && (
            <>
              <span>Código salvo neste aparelho</span>
              <button type="button" className="btn out" data-testid="codigo-trocar" onClick={p.onTrocarCodigo}>
                Trocar
              </button>
            </>
          )}
          <button className="btn out" data-testid="abrir-diag" type="button" onClick={p.onAbrirDiag}>
            Diagnóstico
          </button>
        </div>
      </div>
    </section>
  );
}
