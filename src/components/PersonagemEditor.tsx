"use client";

import { useEffect, useRef, useState } from "react";
import { fmtNum } from "@/lib/format";
import { reduzirFoto } from "@/lib/fotos";
import { LIMITES, type PersonagemSalvo } from "@/lib/settings";
import { VELOCIDADE_MAX, VELOCIDADE_MIN, VELOCIDADE_PADRAO_FOTO, VOZES, VOZ_PADRAO_FOTO, rotuloVoz } from "@/lib/vozes";
import { IconCamera } from "./icons";
import { testarVoz } from "./integracao";
import { useFotoUrl } from "./hooks";

export type Rascunho = Omit<PersonagemSalvo, "id"> & { id: string | null };

export const RASCUNHO_NOVO: Rascunho = { id: null, nome: "", descricao: "", jeito: "", local: "", voz: VOZ_PADRAO_FOTO, velocidade: VELOCIDADE_PADRAO_FOTO };

type Props = {
  inicial: Rascunho;
  codigo: string;
  /** Salva o personagem; `foto` só vem quando uma nova foto foi escolhida. */
  onSalvar: (p: Rascunho, foto: Blob | null) => Promise<void>;
  onExcluir: (id: string) => Promise<void>;
  onVoltar: () => void;
};

export function PersonagemEditor({ inicial, codigo, onSalvar, onExcluir, onVoltar }: Props) {
  const [d, setD] = useState<Rascunho>(inicial);
  const [foto, setFoto] = useState<Blob | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const fotoSalva = useFotoUrl(inicial.id);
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

  async function escolherFoto(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro("");
    setOcupado(true);
    try {
      setFoto(await reduzirFoto(arquivo));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui usar essa foto.");
    } finally {
      setOcupado(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  async function salvar() {
    if (!imagem) return setErro("Escolha uma foto para o fundo da chamada.");
    if (!d.nome.trim()) return setErro("Escreva o nome do personagem.");
    if (!d.descricao.trim()) return setErro("Conte quem é o personagem e como ele é: é isso que ele vai usar para conversar.");
    setErro("");
    setOcupado(true);
    try {
      await onSalvar({ ...d, nome: d.nome.trim() }, foto);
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
          <p className="hint">Fica só neste aparelho; nunca é enviada. Quanto mais o rosto aparecer, melhor.</p>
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
        </div>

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
        <button type="button" className="btn big" data-testid="p-salvar" disabled={ocupado} onClick={salvar}>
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
