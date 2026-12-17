"use client";

import { useEffect, useRef, useState } from "react";
import { fmtNum } from "@/lib/format";
import { lerFoto, reduzirFoto } from "@/lib/fotos";
import type { Rosto } from "@/lib/rosto/tipos";
import { LIMITES, type PersonagemSalvo } from "@/lib/settings";
import { VELOCIDADE_MAX, VELOCIDADE_MIN, VELOCIDADE_PADRAO_FOTO, VOZES, VOZ_PADRAO_FOTO, rotuloVoz } from "@/lib/vozes";
import { IconCamera } from "./icons";
import { blobParaDataUrl, pedirRetrato, testarVoz } from "./integracao";
import { useFotoUrl, useRosto } from "./hooks";
import { Avatar3dBloco, StatusRosto, procurarRosto, type EstadoRosto } from "./RostoRealista";

export type Rascunho = Omit<PersonagemSalvo, "id"> & { id: string | null };

export const RASCUNHO_NOVO: Rascunho = { id: null, nome: "", descricao: "", jeito: "", local: "", voz: VOZ_PADRAO_FOTO, velocidade: VELOCIDADE_PADRAO_FOTO, animar: true, tem3d: false };

/** O que mudou nesta edição (para o App gravar só isso). */
export type Mudancas = {
  /** Nova foto escolhida (ou retrato criado por IA). */
  foto: Blob | null;
  /** Rosto detectado na nova foto. null = a foto não tem rosto; undefined = não procurou (ou a foto não mudou). */
  rosto: Rosto | null | undefined;
  /** Blob = importar este avatar 3D; null = remover o que existe; undefined = não mexeu. */
  zip3d: Blob | null | undefined;
};

type Props = {
  inicial: Rascunho;
  codigo: string;
  /** Salva o personagem; `mudancas` diz o que gravar além dos textos. */
  onSalvar: (p: Rascunho, mudancas: Mudancas) => Promise<void>;
  onExcluir: (id: string) => Promise<void>;
  onVoltar: () => void;
};

export function PersonagemEditor({ inicial, codigo, onSalvar, onExcluir, onVoltar }: Props) {
  const [d, setD] = useState<Rascunho>(inicial);
  const [foto, setFoto] = useState<Blob | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const fotoSalva = useFotoUrl(inicial.id);
  const salvoRosto = useRosto(inicial.id);
  const [rosto, setRosto] = useState<Rosto | null | undefined>(undefined);
  const [estadoLocal, setEstadoLocal] = useState<EstadoRosto | null>(null);
  const [zip3d, setZip3d] = useState<Blob | null | undefined>(undefined);
  const [iaMsg, setIaMsg] = useState("");
  const [iaOcupado, setIaOcupado] = useState(false);
  const seq = useRef(0);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);
  const [vozMsg, setVozMsg] = useState("");
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!foto) return setPrevia(null);
    const u = URL.createObjectURL(foto);
    setPrevia(u);
    return () => URL.revokeObjectURL(u);
  }, [foto]);

  const set = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setD((x) => ({ ...x, [k]: v }));
  const imagem = previa ?? fotoSalva;
  const opcoes = VOZES.some((v) => v.id === d.voz) ? VOZES.map((v) => v.id) : [d.voz, ...VOZES.map((v) => v.id)];

  /** Usa `origem` como foto do personagem e procura o rosto nela (no aparelho). */
  async function usarFoto(origem: Blob) {
    const minha = ++seq.current;
    const reduzida = await reduzirFoto(origem);
    if (seq.current !== minha) return;
    setFoto(reduzida);
    setRosto(undefined);
    setEstadoLocal("procurando");
    const r = await procurarRosto(reduzida);
    if (seq.current !== minha) return;
    // "falhou" = não deu para procurar: fica sem resposta (undefined) e a ligação tenta de novo
    setRosto(r.estado === "falhou" ? undefined : r.rosto);
    setEstadoLocal(r.estado);
  }

  async function escolherFoto(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro("");
    setIaMsg("");
    setOcupado(true);
    try {
      await usarFoto(arquivo);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui usar essa foto.");
    } finally {
      setOcupado(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  /** Pede um retrato à IA (a partir da foto atual ou da descrição) e troca a foto por ele. */
  async function retratoIA(modo: "foto" | "descricao") {
    setErro("");
    setIaMsg("");
    if (!codigo) return setErro("Digite o código de acesso na área dos pais antes de usar a IA.");
    if (modo === "foto" && !imagem) return setErro("Escolha uma foto primeiro.");
    if (modo === "descricao" && (!d.nome.trim() || !d.descricao.trim())) return setErro("Escreva o nome e a descrição do personagem para a IA saber como ele é.");
    setIaOcupado(true);
    setIaMsg("Criando o retrato… pode levar até 1 minuto");
    try {
      let retrato: Blob;
      if (modo === "foto") {
        const atual = foto ?? (inicial.id ? await lerFoto(inicial.id) : null);
        if (!atual) throw new Error("Escolha uma foto primeiro.");
        const imagemUrl = await blobParaDataUrl(await reduzirFoto(atual, 1024));
        retrato = await pedirRetrato({ codigo, modo: "foto", imagem: imagemUrl });
      } else {
        retrato = await pedirRetrato({ codigo, modo: "descricao", nome: d.nome.trim(), descricao: d.descricao.trim() });
      }
      await usarFoto(retrato);
      setIaMsg("");
    } catch (e) {
      setIaMsg("");
      setErro(e instanceof Error && e.message ? e.message : "Não consegui criar o retrato agora. Tente de novo.");
    } finally {
      setIaOcupado(false);
    }
  }

  const tem3d = zip3d === undefined ? d.tem3d : zip3d !== null;
  const estado: EstadoRosto = estadoLocal ?? (!fotoSalva ? "nenhum" : !salvoRosto.lido ? "procurando" : salvoRosto.rosto ? "ok" : "sem");

  async function salvar() {
    if (!imagem) return setErro("Escolha uma foto para o fundo da chamada.");
    if (estadoLocal === "procurando") return setErro("Espere um instante: ainda estou procurando o rosto na foto.");
    if (!d.nome.trim()) return setErro("Escreva o nome do personagem.");
    if (!d.descricao.trim()) return setErro("Conte quem é o personagem e como ele é: é isso que ele vai usar para conversar.");
    setErro("");
    setOcupado(true);
    try {
      await onSalvar({ ...d, nome: d.nome.trim(), tem3d }, { foto, rosto: foto ? rosto : undefined, zip3d });
    } catch {
      setErro("Não consegui salvar agora. Tente de novo.");
      setOcupado(false);
    }
  }

  async function testar() {
    if (!codigo) return setVozMsg("Digite o código de acesso na área dos pais antes de testar a voz.");
    setVozMsg("Tocando a voz de teste…");
    try {
      const r = await testarVoz(codigo, d.voz, d.velocidade, "foto");
      setVozMsg(r.info.charAt(0).toUpperCase() + r.info.slice(1));
    } catch (e) {
      setVozMsg(e instanceof Error && e.message ? e.message : "Não consegui tocar a voz de teste agora.");
    }
  }

  async function excluir() {
    if (!d.id) return;
    if (!confirmaExcluir) return setConfirmaExcluir(true);
    setOcupado(true);
    await onExcluir(d.id);
  }

  return (
    <section className="scr panel on" data-testid="tela-personagem" aria-label="Personagem">
      <div className="wrap">
        <header>
          <div>
            <h1>{d.id ? "Editar personagem" : "Novo personagem"}</h1>
            <p>Uma foto vira o fundo da chamada, e a conversa segue o que você escrever aqui.</p>
          </div>
        </header>

        <div className="card">
          <h2>Foto</h2>
          <p className="hint">Fica só neste aparelho; só vai à OpenAI se você pedir um retrato com IA. Quanto mais o rosto aparecer, melhor.</p>
          <div className="foto-prev" aria-live="polite">
            {imagem ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imagem} alt="Foto do personagem" />
            ) : (
              <div className="foto-vazia">
                <IconCamera />
                <span>Nenhuma foto ainda</span>
              </div>
            )}
          </div>
          <label className="btn sec" style={{ marginTop: 10 }}>
            {imagem ? "Trocar foto" : "Escolher foto"}
            <input ref={entrada} data-testid="p-foto" type="file" accept="image/*" className="so-leitor" onChange={(e) => escolherFoto(e.target.files?.[0])} />
          </label>
          <StatusRosto estado={estado} />
          <label className="sw">
            <input type="checkbox" data-testid="animar" checked={d.animar} onChange={(e) => set("animar", e.target.checked)} />
            Animar a foto (boca, olhos e cabeça)
          </label>
          <div className="inl" style={{ marginTop: 6 }}>
            <button type="button" className="btn sec" data-testid="realista-ia" disabled={iaOcupado || ocupado} onClick={() => retratoIA("foto")}>
              Deixar realista com IA
            </button>
            <button type="button" className="btn sec" data-testid="retrato-descricao" disabled={iaOcupado || ocupado} onClick={() => retratoIA("descricao")}>
              Criar retrato com IA pela descrição
            </button>
          </div>
          <p className="hint">A foto vai para a OpenAI só para criar o retrato; nada fica guardado lá. Usa a sua chave da OpenAI (alguns centavos por retrato).</p>
          {iaMsg && (
            <p className="status info" data-testid="retrato-progresso" role="status">
              {iaMsg}
            </p>
          )}
        </div>

        <Avatar3dBloco tem3d={tem3d} onImportar={async (z) => setZip3d(z)} onRemover={async () => setZip3d(null)} />

        <div className="card">
          <h2>Quem é</h2>
          <label htmlFor="p-nome">Nome</label>
          <input id="p-nome" data-testid="p-nome" type="text" autoComplete="off" placeholder="Ex.: Vovó Lúcia, Homem-Aranha, Fada do Dente" maxLength={LIMITES.nome} value={d.nome} onChange={(e) => set("nome", e.target.value)} />
          <label htmlFor="p-descricao">Quem é e como é</label>
          <textarea id="p-descricao" data-testid="p-descricao" placeholder="Ex.: A avó paterna do Lucas, muito carinhosa, adora cozinhar bolo de cenoura e contar histórias de quando era pequena." maxLength={LIMITES.descricao} value={d.descricao} onChange={(e) => set("descricao", e.target.value)} />
          <label htmlFor="p-jeito">Jeito de falar (opcional)</label>
          <input id="p-jeito" data-testid="p-jeito" type="text" autoComplete="off" placeholder="Ex.: fala devagar e chama de “meu bem”" maxLength={LIMITES.jeito} value={d.jeito} onChange={(e) => set("jeito", e.target.value)} />
          <label htmlFor="p-local">Onde está (opcional)</label>
          <input id="p-local" data-testid="p-local" type="text" autoComplete="off" placeholder="Ex.: Casa da vovó" maxLength={LIMITES.local} value={d.local} onChange={(e) => set("local", e.target.value)} />
        </div>

        <div className="card">
          <h2>Voz</h2>
          <label htmlFor="p-voz">Voz</label>
          <select id="p-voz" data-testid="p-voz" value={d.voz} onChange={(e) => set("voz", e.target.value)}>
            {opcoes.map((v) => (
              <option key={v} value={v}>
                {rotuloVoz(v)}
              </option>
            ))}
          </select>
          <label htmlFor="p-velocidade">
            Velocidade da fala: <span>{fmtNum(d.velocidade)}</span>
          </label>
          <input id="p-velocidade" data-testid="p-velocidade" type="range" min={VELOCIDADE_MIN} max={VELOCIDADE_MAX} step={0.05} value={d.velocidade} onChange={(e) => set("velocidade", Number(e.target.value))} />
          <div className="inl">
            <button type="button" className="btn sec" data-testid="p-testar-voz" onClick={testar}>
              Testar voz
            </button>
          </div>
          {vozMsg && (
            <p className="status info" role="status">
              {vozMsg}
            </p>
          )}
        </div>

        {erro && (
          <div className="erro-box" role="alert">
            <p data-testid="p-erro">{erro}</p>
          </div>
        )}
        <button type="button" className="btn big" data-testid="p-salvar" disabled={ocupado || iaOcupado} onClick={salvar}>
          Salvar personagem
        </button>
        <div className="inl" style={{ justifyContent: "center", marginTop: 16, gap: 12 }}>
          <button type="button" className="btn out" data-testid="p-voltar" onClick={onVoltar}>
            Voltar
          </button>
          {d.id && (
            <button type="button" className="btn out perigo" data-testid="p-excluir" disabled={ocupado} onClick={excluir}>
              {confirmaExcluir ? "Toque de novo para excluir" : "Excluir personagem"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
