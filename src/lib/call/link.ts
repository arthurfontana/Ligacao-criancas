// Conexão com a conversa ao vivo: WebRTC da OpenAI (webrtc.ts) ou o simulador local (mock-link.ts).
// O controlador só conhece esta interface: eventos JSON no canal de dados e o áudio do personagem.

/** Evento da OpenAI Realtime (canal de dados "oai-events"). Só os campos que usamos. */
export type ServerEvent = { type: string; [k: string]: unknown };
export type ClientEvent = { type: string; [k: string]: unknown };

export type LinkStatus = "caiu";

export interface RealtimeLink {
  /** Áudio do personagem (faixa remota). */
  readonly audio: MediaStream;
  send(ev: ClientEvent): void;
  onEvent(fn: (ev: ServerEvent) => void): void;
  /** A conexão caiu (rede, aba suspensa...). Não é chamado depois de close(). */
  onStatus(fn: (s: LinkStatus) => void): void;
  close(): void;
}

/** Quem fala com o servidor do app devolve isto quando a resposta não é 2xx. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const MSG_REDE = "Sem conexão com a internet. Confira o Wi-Fi ou os dados móveis e tente de novo.";

/** POST JSON para o servidor do app. Erro HTTP → ApiError (mensagem do servidor); sem rede → ApiError(0). */
export async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as { name?: string })?.name === "AbortError") throw e;
    throw new ApiError(0, MSG_REDE);
  }
  if (!r.ok) {
    let msg = "";
    try {
      msg = ((await r.json()) as { error?: string }).error ?? "";
    } catch {
      /* corpo sem JSON */
    }
    throw new ApiError(r.status, msg || `Erro ${r.status} no servidor.`);
  }
  return (await r.json()) as T;
}
