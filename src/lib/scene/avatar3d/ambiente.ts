/**
 * Avatar 3D: preparo do ambiente para a biblioteca de Gaussian splat criar o avatar.
 * Tudo é temporário, dura só a criação, e é desfeito mesmo se der erro (nunca em módulo de topo).
 *
 *  - canvas transparente: a biblioteca cria o WebGL opaco (alpha: false); quem tem o fundo atrás
 *    (gradiente ou imagem) precisa que o canvas seja transparente;
 *  - URL de zip: a biblioteca só aceita endereços com ".zip" no caminho, mas o zip pode vir de um
 *    blob: (foto enviada pelos pais). Para esses, ela baixa de um endereço de mentira que redirecionamos.
 */

/** O aparelho tem WebGL2? Testa num canvas descartável e libera o contexto na hora. */
export function temWebGL2(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (!gl) return false;
    try {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      /* sem a extensão: o coletor de lixo libera */
    }
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ canvas transparente

const conteineres = new Set<HTMLElement>();
let getContextOriginal: typeof HTMLCanvasElement.prototype.getContext | null = null;

function dentroDeAlgum(canvas: HTMLCanvasElement): boolean {
  for (const c of conteineres) if (c.contains(canvas)) return true;
  return false;
}

function instalarCanvasTransparente(): void {
  if (getContextOriginal) return;
  const original = HTMLCanvasElement.prototype.getContext;
  getContextOriginal = original;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, attrs?: unknown) {
    if (typeof id !== "string" || !id.startsWith("webgl") || !dentroDeAlgum(this)) {
      return (original as (this: HTMLCanvasElement, id: string, attrs?: unknown) => unknown).call(this, id, attrs);
    }
    const gl = (original as (this: HTMLCanvasElement, id: string, attrs?: unknown) => unknown).call(this, id, {
      ...((attrs as object) ?? {}),
      alpha: true,
      premultipliedAlpha: true,
    }) as WebGLRenderingContext | WebGL2RenderingContext | null;
    if (gl) {
      // o renderizador limpa com cor opaca; com alfa premultiplicado, limpar tudo com zero deixa transparente
      const clearColor = gl.clearColor.bind(gl);
      gl.clearColor = () => clearColor(0, 0, 0, 0);
    }
    return gl;
  } as typeof HTMLCanvasElement.prototype.getContext;
}

function desinstalarCanvasTransparente(): void {
  if (!getContextOriginal || conteineres.size > 0) return;
  HTMLCanvasElement.prototype.getContext = getContextOriginal;
  getContextOriginal = null;
}

// ------------------------------------------------------------------ zip por blob

const redirecionados = new Map<string, string>();
let fetchOriginal: typeof fetch | null = null;
let contador = 0;

/** O endereço já serve para a biblioteca (http/https com ".zip" no caminho)? */
export function urlAceitaPelaLib(url: string): boolean {
  try {
    const u = new URL(url, typeof location !== "undefined" ? location.href : undefined);
    return (u.protocol === "http:" || u.protocol === "https:") && /\/[^/]+?\.zip/.test(u.pathname);
  } catch {
    return false;
  }
}

function instalarFetch(): void {
  if (fetchOriginal || typeof globalThis.fetch !== "function") return;
  const original = globalThis.fetch.bind(globalThis);
  fetchOriginal = globalThis.fetch;
  globalThis.fetch = ((entrada: RequestInfo | URL, init?: RequestInit) => {
    try {
      const chave = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
      const real = redirecionados.get(chave);
      if (real) return original(real, init);
    } catch {
      /* segue para o fetch normal */
    }
    return original(entrada, init);
  }) as typeof fetch;
}

function desinstalarFetch(): void {
  if (!fetchOriginal || redirecionados.size > 0) return;
  globalThis.fetch = fetchOriginal;
  fetchOriginal = null;
}

/**
 * Roda `criar(urlParaALib)` com o canvas dentro de `container` transparente e, se preciso, com a URL
 * do zip disfarçada. Sempre desfaz o preparo ao terminar.
 */
export async function comAmbienteDeCriacao<T>(
  container: HTMLElement,
  zipUrl: string,
  criar: (url: string) => Promise<T>,
): Promise<T> {
  let url = zipUrl;
  let falsa: string | null = null;
  conteineres.add(container);
  try {
    instalarCanvasTransparente();
    if (!urlAceitaPelaLib(zipUrl)) {
      const base = typeof location !== "undefined" && location.origin !== "null" ? location.origin : "http://localhost";
      falsa = `${base}/avatar3d-local-${++contador}/avatar.zip`;
      redirecionados.set(falsa, zipUrl);
      instalarFetch();
      url = falsa;
    }
    return await criar(url);
  } finally {
    conteineres.delete(container);
    desinstalarCanvasTransparente();
    if (falsa) redirecionados.delete(falsa);
    desinstalarFetch();
  }
}
