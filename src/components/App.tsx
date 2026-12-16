"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CallController, CallError, CallState } from "@/lib/call/api";
import { excluirFoto, salvarFoto } from "@/lib/fotos";
import type { Scene, SceneMode } from "@/lib/scene/api";
import {
  SANTA_ID,
  lerCodigo,
  localDe,
  nomeDoPersonagem,
  novoIdPersonagem,
  paraCallOptions,
  paraConversaCfg,
  personagemSelecionado,
  salvarCodigo,
  vozEmUso,
  type PersonagemSalvo,
} from "@/lib/settings";
import { CenaFundo } from "./CenaFundo";
import { ChamadaScreen } from "./ChamadaScreen";
import { DiagScreen } from "./DiagScreen";
import { FimScreen } from "./FimScreen";
import { PainelSecreto } from "./PainelSecreto";
import { PersonagemEditor, RASCUNHO_NOVO, type Rascunho } from "./PersonagemEditor";
import { SetupScreen } from "./SetupScreen";
import { ToqueScreen } from "./ToqueScreen";
import { useCallState, useFotoUrl, useVozes } from "./hooks";
import { criarCall } from "./integracao";
import { useSettings } from "./useSettings";

export type Tela = "setup" | "personagem" | "diag" | "toque" | "chamada" | "fim";

declare global {
  interface Window {
    __ligacao?: { call: CallController | null; scene: Scene | null; tela: Tela };
  }
}

/** Fundo escuro de reserva quando a foto do personagem não está no aparelho (não mostra o Papai Noel por engano). */
const FOTO_FALTANDO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#0d3a2a"/></svg>');

const MODO_CENA: Record<CallState["mode"], SceneMode> = { ouvindo: "ouvindo", pensando: "pensando", falando: "falando", pausado: "idle" };

function comoErro(e: unknown): CallError {
  const o = e as Partial<CallError> | null;
  if (o && typeof o.message === "string" && typeof o.kind === "string") {
    return { kind: o.kind, message: o.message, retryable: o.retryable !== false } as CallError;
  }
  return { kind: "provedor", message: "Não consegui iniciar a ligação agora. Tente de novo.", retryable: true };
}

export function App() {
  const { settings, update } = useSettings();
  const [tela, setTela] = useState<Tela>("setup");
  const [painelAberto, setPainelAberto] = useState(false);
  const [erroSetup, setErroSetup] = useState<CallError | null>(null);

  // ----- código de acesso -----
  const [codigoSalvo, setCodigoSalvo] = useState("");
  const [rascunho, setRascunho] = useState("");
  const [editandoCodigo, setEditandoCodigo] = useState(true);
  const [codigoVozes, setCodigoVozes] = useState("");
  const [tentativaVozes, setTentativaVozes] = useState(0);
  const [statusCodigo, setStatusCodigo] = useState<{ tipo: "ok" | "erro" | "info"; texto: string } | null>(null);
  const vozes = useVozes(codigoVozes, tentativaVozes);

  useEffect(() => {
    const c = lerCodigo();
    if (c) {
      setCodigoSalvo(c);
      setCodigoVozes(c);
      setEditandoCodigo(false);
    }
  }, []);

  // O servidor responde sobre o código (via /api/vozes): guarda o que está certo e reabre o campo se estiver errado.
  useEffect(() => {
    if (!codigoVozes) return;
    if (vozes.origem === "ok" && codigoVozes !== codigoSalvo) {
      salvarCodigo(codigoVozes);
      setCodigoSalvo(codigoVozes);
      setEditandoCodigo(false);
      setStatusCodigo({ tipo: "ok", texto: "Código aceito e guardado neste aparelho." });
    } else if (vozes.origem === "codigo") {
      if (codigoVozes === codigoSalvo) {
        salvarCodigo("");
        setCodigoSalvo("");
      }
      setEditandoCodigo(true);
      setStatusCodigo({ tipo: "erro", texto: "Código incorreto. Confira e digite de novo." });
    }
  }, [vozes.origem, codigoVozes, codigoSalvo]);

  const verificarCodigo = () => {
    const c = rascunho.trim();
    if (!c) return;
    setStatusCodigo({ tipo: "info", texto: "Verificando…" });
    setCodigoVozes(c);
    setTentativaVozes((n) => n + 1);
  };
  const trocarCodigo = () => {
    setEditandoCodigo(true);
    setRascunho("");
    setStatusCodigo(null);
  };

  // ----- ligação -----
  const [call, setCall] = useState<CallController | null>(null);
  const [pronta, setPronta] = useState(false);
  const callSeq = useRef(0);
  const ultimaCall = useRef<CallController | null>(null);
  const duracaoFim = useRef(0);
  const cs = useCallState(call);

  const sel = personagemSelecionado(settings);
  const fotoUrl = useFotoUrl(sel ? sel.id : null);
  const fotoCena = sel ? (fotoUrl ?? FOTO_FALTANDO) : null;

  const iniciar = useCallback(() => {
    const usado = (editandoCodigo ? rascunho : codigoSalvo).trim();
    if (!settings.nome.trim()) {
      // como na referência: sem o nome, o personagem não tem como chamar a criança
      setErroSetup({ kind: "config", message: "Escreva o nome da criança antes de iniciar a ligação.", retryable: false });
      document.querySelector<HTMLInputElement>('[data-testid="nome"]')?.focus();
      return;
    }
    if (!usado) {
      setEditandoCodigo(true);
      setErroSetup({ kind: "codigo", message: "Digite o código de acesso antes de iniciar a ligação.", retryable: true });
      return;
    }
    setErroSetup(null);
    setPainelAberto(false);
    // tudo abaixo roda DENTRO do toque do usuário: é o que libera o áudio no celular
    const c = criarCall(paraCallOptions(settings, usado));
    const id = ++callSeq.current;
    ultimaCall.current = c;
    setCall(c);
    setPronta(false);
    setTela("toque");
    const preparo = c.prepare();
    c.startRinging();
    preparo.then(
      () => {
        if (callSeq.current !== id) return;
        setPronta(true);
        if (usado !== codigoSalvo) {
          salvarCodigo(usado);
          setCodigoSalvo(usado);
          setCodigoVozes(usado);
        }
        setEditandoCodigo(false);
      },
      (e: unknown) => {
        if (callSeq.current !== id) return;
        const erro = comoErro(e);
        try {
          c.hangup("erro");
        } catch {
          /* já fechada */
        }
        setCall(null);
        setTela("setup");
        setErroSetup(erro);
        if (erro.kind === "codigo") {
          if (usado === codigoSalvo) {
            salvarCodigo("");
            setCodigoSalvo("");
          }
          setEditandoCodigo(true);
        }
      },
    );
  }, [editandoCodigo, rascunho, codigoSalvo, settings]);

  const voltarAreaDosPais = useCallback(() => {
    callSeq.current++;
    setCall(null);
    setPainelAberto(false);
    setTela("setup");
  }, []);

  const recusar = () => call?.decline();
  const atender = () => call?.answer();
  const sairDoToque = () => {
    call?.hangup("pais");
    voltarAreaDosPais();
  };

  // Navegação conduzida pelo estado da ligação.
  useEffect(() => {
    if (!cs) return;
    if (tela === "toque" && cs.phase === "conectado") setTela("chamada");
    if (cs.phase === "encerrada" && (tela === "toque" || tela === "chamada")) {
      if (cs.endReason === "recusou") {
        voltarAreaDosPais();
      } else {
        duracaoFim.current = cs.startedAt && cs.endedAt ? cs.endedAt - cs.startedAt : (call?.durationMs() ?? 0);
        setPainelAberto(false);
        setTela("fim");
      }
    }
  }, [cs, tela, call, voltarAreaDosPais]);

  // ----- cena -----
  const [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => {
    if (!scene) return;
    scene.setLevelSource(call ? () => call.outputLevel() : null);
    return () => scene.setLevelSource(null);
  }, [scene, call]);

  const fase = cs?.phase;
  const modo = cs?.mode;
  useEffect(() => {
    if (!scene) return;
    scene.setMode(fase === "conectado" || fase === "encerrando" ? MODO_CENA[modo ?? "pausado"] : "idle");
  }, [scene, fase, modo]);
  useEffect(() => {
    if (scene && (fase === "conectado" || fase === "encerrando")) scene.wave();
  }, [scene, fase]);
  useEffect(() => {
    // a voz do aparelho não tem áudio medível: a cena simula a boca enquanto ela fala
    if (!scene || !call || (tela !== "chamada" && tela !== "fim")) return;
    const id = setInterval(() => scene.setSimulatedTalk(call.deviceSpeaking()), 150);
    return () => {
      clearInterval(id);
      scene.setSimulatedTalk(false);
    };
  }, [scene, call, tela]);

  // ----- ganchos de teste -----
  useEffect(() => {
    window.__ligacao = { call, scene, tela };
    document.documentElement.dataset.tela = tela;
  }, [call, scene, tela]);

  // ----- personagens -----
  const [rascunhoPers, setRascunhoPers] = useState<Rascunho>(RASCUNHO_NOVO);
  const abrirNovo = () => {
    setRascunhoPers(RASCUNHO_NOVO);
    setTela("personagem");
  };
  const abrirEditar = (id: string) => {
    const p = settings.personagens.find((x) => x.id === id);
    if (!p) return;
    setRascunhoPers({ ...p });
    setTela("personagem");
  };
  const salvarPersonagem = async (d: Rascunho, foto: Blob | null) => {
    const id = d.id ?? novoIdPersonagem();
    if (foto) await salvarFoto(id, foto);
    const salvo: PersonagemSalvo = { id, nome: d.nome, descricao: d.descricao, jeito: d.jeito, local: d.local, voz: d.voz, tom: d.tom };
    update((s) => ({
      ...s,
      personagemId: id,
      personagens: s.personagens.some((p) => p.id === id) ? s.personagens.map((p) => (p.id === id ? salvo : p)) : [...s.personagens, salvo],
    }));
    setTela("setup");
  };
  const excluirPersonagem = async (id: string) => {
    await excluirFoto(id);
    update((s) => ({
      ...s,
      personagemId: s.personagemId === id ? SANTA_ID : s.personagemId,
      personagens: s.personagens.filter((p) => p.id !== id),
    }));
    setTela("setup");
  };

  const nome = nomeDoPersonagem(settings);
  const local = localDe(settings);
  const cfgDiag = useMemo(() => paraConversaCfg(settings), [settings]);
  const emUso = vozEmUso(settings);
  const cenaAtiva = tela === "toque" || tela === "chamada" || tela === "fim";

  return (
    <>
      <div className="cena-fundo">
        <CenaFundo personagem={fotoCena ? { fotoUrl: fotoCena } : "papai-noel"} active={cenaAtiva} onScene={setScene} />
        <div className="vinheta" />
      </div>

      {tela === "setup" && (
        <SetupScreen
          settings={settings}
          update={update}
          vozes={vozes}
          codigoSalvo={codigoSalvo}
          editandoCodigo={editandoCodigo}
          rascunho={rascunho}
          statusCodigo={statusCodigo}
          onRascunho={setRascunho}
          onVerificar={verificarCodigo}
          onTrocarCodigo={trocarCodigo}
          erro={erroSetup}
          onIniciar={iniciar}
          onNovoPersonagem={abrirNovo}
          onEditarPersonagem={abrirEditar}
          onAbrirDiag={() => setTela("diag")}
        />
      )}

      {tela === "personagem" && (
        <PersonagemEditor
          key={rascunhoPers.id ?? "novo"}
          inicial={rascunhoPers}
          vozes={vozes}
          codigo={codigoSalvo || rascunho.trim()}
          onSalvar={salvarPersonagem}
          onExcluir={excluirPersonagem}
          onVoltar={() => setTela("setup")}
        />
      )}

      {tela === "diag" && (
        <DiagScreen
          codigo={codigoSalvo || rascunho.trim()}
          cfg={cfgDiag}
          voz={emUso.voz}
          tom={emUso.tom}
          personagemNome={nome}
          scene={scene}
          ultimaCall={ultimaCall.current}
          onSair={() => setTela("setup")}
        />
      )}

      {tela === "toque" && (
        <ToqueScreen
          nome={nome}
          local={local}
          fotoUrl={sel ? fotoUrl : null}
          pronta={pronta}
          erro={cs?.error ?? null}
          onAtender={atender}
          onRecusar={recusar}
          onTentar={() => call?.retry()}
          onVoltar={sairDoToque}
        />
      )}

      {tela === "chamada" && call && cs && (
        <>
          <ChamadaScreen call={call} state={cs} nome={nome} local={local} foto={!!sel} legendas={settings.legendas} onAbrirPainel={() => setPainelAberto(true)} />
          {painelAberto && <PainelSecreto call={call} state={cs} nome={nome} onFechar={() => setPainelAberto(false)} />}
        </>
      )}

      {tela === "fim" && call && cs && (
        <FimScreen call={call} state={cs} duracaoMs={duracaoFim.current} onLigarDeNovo={iniciar} onAreaDosPais={voltarAreaDosPais} />
      )}
    </>
  );
}
