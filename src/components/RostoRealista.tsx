"use client";

// Peças para deixar um personagem "vivo" (rosto detectado na foto) e para o avatar 3D opcional.
// Usadas no bloco do Papai Noel realista (área dos pais) e no editor de personagens com foto.
import { useRef, useState } from "react";
import { reduzirFoto, salvarAvatar3d, excluirAvatar3d, salvarFoto, salvarRosto, salvarSemRosto } from "@/lib/fotos";
import { detectarRosto } from "@/lib/rosto/detectar";
import type { Rosto } from "@/lib/rosto/tipos";
import { IconCamera } from "./icons";
import { useFotoUrl, useRosto } from "./hooks";
import { pedirRetrato } from "./integracao";

export type EstadoRosto = "nenhum" | "procurando" | "ok" | "sem" | "falhou";

const TEXTO_STATUS: Record<Exclude<EstadoRosto, "nenhum">, string> = {
  ok: "Pronto: ele mexe a boca, pisca e mexe a cabeça.",
  procurando: "Procurando o rosto…",
  sem: "Não achei um rosto nesta foto: ela vai ficar parada. Use uma foto de frente, com o rosto bem visível.",
  falhou: "Não consegui procurar o rosto agora (talvez sem internet na primeira vez): a foto vai ficar parada. Tente de novo.",
};

/** Mostra o resultado da detecção do rosto. */
export function StatusRosto({ estado }: { estado: EstadoRosto }) {
  if (estado === "nenhum") return null;
  return (
    <p className={`status ${estado === "ok" ? "ok" : estado === "procurando" ? "info" : "erro"}`} data-testid="rosto-status" role="status">
      {TEXTO_STATUS[estado]}
    </p>
  );
}

/** Procura o rosto no aparelho; nunca lança. */
export async function procurarRosto(foto: Blob): Promise<{ estado: "ok" | "sem" | "falhou"; rosto: Rosto | null }> {
  try {
    const rosto = await detectarRosto(foto);
    return rosto ? { estado: "ok", rosto } : { estado: "sem", rosto: null };
  } catch (e) {
    console.warn("[rosto] não deu para procurar o rosto agora", e);
    return { estado: "falhou", rosto: null };
  }
}

/** Confere se o .zip do LAM tem os arquivos que o avatar 3D precisa. Devolve a mensagem de erro, ou null se estiver certo. */
export async function validarZip3d(zip: Blob): Promise<string | null> {
  try {
    const { default: JSZip } = await import("jszip");
    const z = await JSZip.loadAsync(zip);
    const nomes = Object.values(z.files).filter((f) => !f.dir).map((f) => f.name.split("/").pop()?.toLowerCase() ?? "");
    if (!nomes.includes("offset.ply") || !nomes.includes("skin.glb")) {
      return "Esse .zip não parece ser de um avatar do LAM: faltam os arquivos offset.ply e skin.glb.";
    }
    return null;
  } catch {
    return "Não consegui abrir esse arquivo. Escolha o .zip exportado pelo LAM.";
  }
}

const MB_MAX_3D = 120;

/** Bloco "Avançado": importar/remover o avatar 3D (.zip do LAM). Quem usa decide onde guardar. */
export function Avatar3dBloco({ tem3d, onImportar, onRemover }: { tem3d: boolean; onImportar: (zip: Blob) => Promise<void>; onRemover: () => Promise<void> }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro" | "info"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setOcupado(true);
    setMsg({ tipo: "info", texto: "Conferindo o arquivo…" });
    try {
      if (arquivo.size > MB_MAX_3D * 1024 * 1024) throw new Error(`Arquivo grande demais (máximo ${MB_MAX_3D} MB).`);
      const erro = await validarZip3d(arquivo);
      if (erro) throw new Error(erro);
      await onImportar(arquivo);
      setMsg({ tipo: "ok", texto: "Avatar 3D guardado neste aparelho." });
    } catch (e) {
      setMsg({ tipo: "erro", texto: e instanceof Error && e.message ? e.message : "Não consegui guardar o avatar 3D." });
    } finally {
      setOcupado(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  async function remover() {
    setOcupado(true);
    try {
      await onRemover();
      setMsg({ tipo: "info", texto: "Avatar 3D removido." });
    } catch {
      setMsg({ tipo: "erro", texto: "Não consegui remover agora. Tente de novo." });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <details className="card avancado" data-testid="avancado-3d">
      <summary>
        <span>
          Avançado: avatar 3D
          <small>{tem3d ? "Um avatar 3D está guardado neste aparelho." : "A opção de maior realismo."}</small>
        </span>
      </summary>
      <div className="corpo">
        <p className="hint">
          É a opção de maior realismo. Gere o avatar a partir de uma foto na demonstração do LAM (
          <a href="https://www.modelscope.cn/studios/Damo_XR_Lab/LAM_Large_Avatar_Model" target="_blank" rel="noopener noreferrer">
            LAM Large Avatar Model
          </a>
          ), toque em “Export ZIP file for Chatting Avatar” e importe o .zip aqui. Fica só neste aparelho.
        </p>
        <div className="inl">
          <label className={`btn sec${ocupado ? " off" : ""}`}>
            Importar avatar 3D (.zip)
            <input ref={entrada} data-testid="importar-3d" type="file" accept=".zip,application/zip" className="so-leitor" disabled={ocupado} onChange={(e) => escolher(e.target.files?.[0])} />
          </label>
          {tem3d && (
            <button type="button" className="btn sec remover" data-testid="remover-3d" disabled={ocupado} onClick={remover}>
              Remover avatar 3D
            </button>
          )}
        </div>
        {msg && (
          <p className={`status ${msg.tipo}`} data-testid="3d-status" role="status">
            {msg.texto}
          </p>
        )}
      </div>
    </details>
  );
}

type Props = {
  /** Id sob o qual foto, rosto e 3D ficam guardados (SANTA_REAL_ID). */
  id: string;
  codigo: string;
  /** Muda depois de cada gravação, para recarregar miniatura e rosto. */
  versao: number;
  onMudou: () => void;
  /** Chamado quando falta o código de acesso (a tela leva o olhar até o campo). */
  onFaltaCodigo?: () => void;
  tem3d: boolean;
  onTem3d: (v: boolean) => void;
};

/** Bloco do Papai Noel realista: rosto por IA ou foto, status e avatar 3D. Grava direto no aparelho. */
export function RostoRealista({ id, codigo, versao, onMudou, onFaltaCodigo, tem3d, onTem3d }: Props) {
  const fotoUrl = useFotoUrl(id, versao);
  const { rosto, lido } = useRosto(id, versao);
  const [fase, setFase] = useState<"livre" | "ia" | "foto">("livre");
  const [estadoLocal, setEstadoLocal] = useState<EstadoRosto | null>(null);
  const [erro, setErro] = useState("");
  const entrada = useRef<HTMLInputElement>(null);

  const ocupado = fase !== "livre";
  const derivado: EstadoRosto = !fotoUrl ? "nenhum" : !lido ? "procurando" : rosto ? "ok" : "sem";
  const estado = estadoLocal ?? derivado;

  /** reduz, guarda a foto, procura o rosto e guarda o resultado */
  async function aplicar(origem: Blob) {
    const foto = await reduzirFoto(origem);
    await salvarFoto(id, foto);
    await salvarRosto(id, null); // o rosto antigo não vale mais para a foto nova
    onMudou();
    setEstadoLocal("procurando");
    const r = await procurarRosto(foto);
    if (r.rosto) await salvarRosto(id, r.rosto);
    else if (r.estado === "sem") await salvarSemRosto(id);
    setEstadoLocal(r.estado);
    onMudou();
  }

  async function criarComIA() {
    setErro("");
    if (!codigo) {
      setErro("Digite o código de acesso (no topo desta tela) para criar o rosto com IA.");
      onFaltaCodigo?.();
      return;
    }
    setFase("ia");
    setEstadoLocal(null);
    try {
      const retrato = await pedirRetrato({ codigo, modo: "papai-noel" });
      await aplicar(retrato);
    } catch (e) {
      setErro(e instanceof Error && e.message ? e.message : "Não consegui criar o rosto agora. Tente de novo.");
      setEstadoLocal(null);
    } finally {
      setFase("livre");
    }
  }

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro("");
    setFase("foto");
    setEstadoLocal(null);
    try {
      await aplicar(arquivo);
    } catch (e) {
      setErro(e instanceof Error && e.message ? e.message : "Não consegui usar essa foto.");
      setEstadoLocal(null);
    } finally {
      setFase("livre");
      if (entrada.current) entrada.current.value = "";
    }
  }

  return (
    <>
      <div className="card" data-testid="rosto-realista">
        <h2>Rosto do Papai Noel realista</h2>
        <p className="hint">Aqui a foto muda só o rosto: quem fala é sempre o Papai Noel. Para outro personagem, use “Outro (com foto)”.</p>
        <div className="foto-prev rosto-prev" aria-live="polite">
          {fotoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fotoUrl} alt="Rosto do Papai Noel realista" />
          ) : (
            <div className="foto-vazia">
              <IconCamera />
              <span>Ainda sem rosto</span>
            </div>
          )}
        </div>
        <div className="inl" style={{ marginTop: 10 }}>
          <button type="button" className="btn pri" data-testid="criar-rosto-ia" disabled={ocupado} onClick={criarComIA}>
            {fotoUrl ? "Criar outro rosto com IA" : "Criar rosto com IA"}
          </button>
          <label className={`btn sec${ocupado ? " off" : ""}`}>
            Escolher foto
            <input ref={entrada} data-testid="escolher-rosto" type="file" accept="image/*" className="so-leitor" disabled={ocupado} onChange={(e) => escolher(e.target.files?.[0])} />
          </label>
        </div>
        <p className="hint">Usa a sua chave da OpenAI (alguns centavos por rosto). O rosto fica guardado só neste aparelho.</p>
        {fase === "ia" && (
          <p className="status info" data-testid="rosto-progresso" role="status">
            Criando o rosto… pode levar até 1 minuto
          </p>
        )}
        <StatusRosto estado={fase === "ia" ? "nenhum" : estado} />
        {erro && (
          <p className="status erro" data-testid="rosto-erro" role="alert">
            {erro}
          </p>
        )}
      </div>
      <Avatar3dBloco
        tem3d={tem3d}
        onImportar={async (zip) => {
          await salvarAvatar3d(id, zip);
          onTem3d(true);
          onMudou();
        }}
        onRemover={async () => {
          await excluirAvatar3d(id);
          onTem3d(false);
          onMudou();
        }}
      />
    </>
  );
}
