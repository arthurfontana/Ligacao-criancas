/**
 * Fotos dos personagens: reduzidas no aparelho (no máximo 1600 px, JPEG 0,85) e guardadas no IndexedDB,
 * junto com o rosto achado nelas (pontos do MediaPipe) e o avatar 3D importado, se houver.
 * Só saem do aparelho quando os pais pedem um retrato realista por IA a partir da foto: aí ela vai,
 * pelo nosso servidor, para a OpenAI, e não fica guardada em lugar nenhum. Se o IndexedDB não estiver
 * disponível (modo privado de alguns navegadores), a foto fica só em memória até a página recarregar.
 */
import { rostoValido, type Rosto } from "@/lib/rosto/tipos";

export const FOTO_MAX_LADO = 1600;
export const FOTO_QUALIDADE = 0.85;
const DB_NOME = "ligacao-criancas";
const LOJA = "fotos";

/** Dimensões depois de reduzir: o maior lado vira `max`, mantendo a proporção. Nunca amplia. */
export function dimensoesReduzidas(largura: number, altura: number, max = FOTO_MAX_LADO): { w: number; h: number } {
  const w0 = Math.max(1, Math.round(largura));
  const h0 = Math.max(1, Math.round(altura));
  const maior = Math.max(w0, h0);
  if (maior <= max) return { w: w0, h: h0 };
  const f = max / maior;
  return { w: Math.max(1, Math.round(w0 * f)), h: Math.max(1, Math.round(h0 * f)) };
}

async function abrirImagem(arquivo: Blob): Promise<{ img: CanvasImageSource; w: number; h: number; fechar: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      // "from-image" respeita a rotação da câmera (EXIF): foto de celular em pé não pode sair deitada
      const bmp = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
      return { img: bmp, w: bmp.width, h: bmp.height, fechar: () => bmp.close() };
    } catch {
      /* cai no <img> abaixo */
    }
  }
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { img, w: img.naturalWidth, h: img.naturalHeight, fechar: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Reduz a foto escolhida. Rejeita com mensagem em português se não for uma imagem que o navegador abra. */
export async function reduzirFoto(arquivo: Blob, max = FOTO_MAX_LADO, qualidade = FOTO_QUALIDADE): Promise<Blob> {
  let aberta;
  try {
    aberta = await abrirImagem(arquivo);
  } catch {
    throw new Error("Não consegui abrir essa foto. Tente outra (JPG ou PNG).");
  }
  try {
    const { w, h } = dimensoesReduzidas(aberta.w, aberta.h, max);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("sem canvas");
    // fundo branco: PNG com transparência viraria preto no JPEG
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(aberta.img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", qualidade));
    if (!blob) throw new Error("sem blob");
    return blob;
  } catch {
    throw new Error("Não consegui preparar essa foto. Tente outra.");
  } finally {
    aberta.fechar();
  }
}

// ---------- IndexedDB ----------

const memoria = new Map<string, Blob>();
let dbPromessa: Promise<IDBDatabase | null> | null = null;

function abrirDb(): Promise<IDBDatabase | null> {
  if (dbPromessa) return dbPromessa;
  dbPromessa = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NOME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(LOJA)) req.result.createObjectStore(LOJA);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromessa;
}

function pedido<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function salvarFoto(id: string, blob: Blob): Promise<void> {
  memoria.set(id, blob);
  try {
    const db = await abrirDb();
    if (db) await pedido(db.transaction(LOJA, "readwrite").objectStore(LOJA).put(blob, id));
  } catch {
    /* fica na memória */
  }
}

export async function lerFoto(id: string): Promise<Blob | null> {
  try {
    const db = await abrirDb();
    if (db) {
      const b = (await pedido(db.transaction(LOJA, "readonly").objectStore(LOJA).get(id))) as Blob | undefined;
      if (b) return b;
    }
  } catch {
    /* tenta a memória */
  }
  return memoria.get(id) ?? null;
}

export async function excluirFoto(id: string): Promise<void> {
  memoria.delete(id);
  try {
    const db = await abrirDb();
    if (db) await pedido(db.transaction(LOJA, "readwrite").objectStore(LOJA).delete(id));
  } catch {
    /* nada a fazer */
  }
}

// ---------- rosto detectado e avatar 3D (mesma loja, chaves derivadas do id do personagem) ----------


const chaveRosto = (id: string) => `${id}#rosto`;
const chave3d = (id: string) => `${id}#3d`;

/** Guarda o rosto detectado na foto do personagem `id` (null apaga: "a foto não tem rosto"). */
/** Guarda o rosto da foto; null apaga (a foto mudou: falta procurar de novo). */
export async function salvarRosto(id: string, rosto: Rosto | null): Promise<void> {
  if (!rosto) return excluirFoto(chaveRosto(id));
  await salvarFoto(chaveRosto(id), new Blob([JSON.stringify(rosto)], { type: "application/json" }));
}

/** Marca que a foto já foi examinada e não tem rosto: a ligação não procura de novo (e a foto fica parada). */
export async function salvarSemRosto(id: string): Promise<void> {
  await salvarFoto(chaveRosto(id), new Blob([JSON.stringify({ v: 1, sem: true })], { type: "application/json" }));
}

/** Rosto guardado e se a foto já foi examinada (`procurado`: true também quando não tem rosto). */
export async function lerRostoProcurado(id: string): Promise<{ rosto: Rosto | null; procurado: boolean }> {
  try {
    const b = await lerFoto(chaveRosto(id));
    if (!b) return { rosto: null, procurado: false };
    const r: unknown = JSON.parse(await b.text());
    if (rostoValido(r)) return { rosto: r, procurado: true };
    const sem = !!r && typeof r === "object" && (r as { sem?: unknown }).sem === true;
    return { rosto: null, procurado: sem };
  } catch {
    return { rosto: null, procurado: false };
  }
}

export async function lerRosto(id: string): Promise<Rosto | null> {
  return (await lerRostoProcurado(id)).rosto;
}

/** Avatar 3D (.zip do LAM / OpenAvatarChat) do personagem `id`. */
export const salvarAvatar3d = (id: string, zip: Blob) => salvarFoto(chave3d(id), zip);
export const lerAvatar3d = (id: string) => lerFoto(chave3d(id));
export const excluirAvatar3d = (id: string) => excluirFoto(chave3d(id));

/** Apaga tudo do personagem: foto, rosto e avatar 3D. */
export async function excluirTudo(id: string): Promise<void> {
  await Promise.all([excluirFoto(id), excluirFoto(chaveRosto(id)), excluirFoto(chave3d(id))]);
}
