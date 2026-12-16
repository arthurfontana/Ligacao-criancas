import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeMatches, signCallToken, turnoForaDoTempo, verifyCallToken, VALIDADE_EXTRA_MS } from "@/lib/server/auth";
import {
  NEMOTRON_ASR_INGLES,
  PARAKEET_MULTILINGUE,
  accessCode,
  asrFunctionId,
  authSecret,
  liveModels,
  maxMinutes,
  mockOn,
  santaVoice,
  ttsFunctionId,
} from "@/lib/server/env";

const NOMES = [
  "APP_ACCESS_CODE",
  "APP_PASSWORD",
  "AUTH_SECRET",
  "NVIDIA_API_KEY",
  "CALL_MAX_MINUTES",
  "SANTA_VOICE",
  "SANTA_MODEL",
  "NVIDIA_LIVE_MODEL",
  "NVIDIA_ASR_FUNCTION_ID",
  "NVIDIA_TTS_FUNCTION_ID",
  "LIVE_MOCK",
  "VERCEL_ENV",
];
let salvo: Record<string, string | undefined>;
beforeEach(() => {
  salvo = Object.fromEntries(NOMES.map((k) => [k, process.env[k]]));
  for (const k of NOMES) delete process.env[k];
});
afterEach(() => {
  for (const k of NOMES) if (salvo[k] === undefined) delete process.env[k];
  else process.env[k] = salvo[k];
});

describe("código de acesso", () => {
  it("certo, errado, vazio e APP_PASSWORD como reserva", () => {
    expect(codeMatches("x")).toBe(false); // nada configurado
    process.env.APP_PASSWORD = "senha-br";
    expect(accessCode()).toBe("senha-br");
    expect(codeMatches("senha-br")).toBe(true);
    process.env.APP_ACCESS_CODE = "teste123";
    expect(codeMatches("teste123")).toBe(true);
    expect(codeMatches(" teste123 ")).toBe(true);
    expect(codeMatches("senha-br")).toBe(false);
    expect(codeMatches("teste1234")).toBe(false);
    expect(codeMatches("")).toBe(false);
    expect(codeMatches(undefined)).toBe(false);
  });
});

describe("credencial temporária", () => {
  const S = "segredo";
  const iat = 1_700_000_000_000;
  const maxMs = 10 * 60_000;

  it("válida, com iat/exp/maxMs", () => {
    const t = signCallToken({ iat, maxMs }, S);
    const v = verifyCallToken(t, iat + 1000, S);
    expect(v).toMatchObject({ ok: true, iat, maxMs, exp: iat + maxMs + VALIDADE_EXTRA_MS });
    expect(signCallToken({ iat, maxMs }, S)).not.toBe(t); // cada ligação tem a sua
  });

  it("adulterada ou com outro segredo: inválida", () => {
    const t = signCallToken({ iat, maxMs }, S);
    const [body, sig] = t.split(".");
    const outro = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), maxMs: 9e9 })).toString("base64url");
    expect(verifyCallToken(`${outro}.${sig}`, iat, S)).toEqual({ ok: false, motivo: "invalida" });
    expect(verifyCallToken(t, iat, "outro")).toEqual({ ok: false, motivo: "invalida" });
    expect(verifyCallToken(t + "x", iat, S)).toEqual({ ok: false, motivo: "invalida" });
    expect(verifyCallToken("lixo", iat, S)).toEqual({ ok: false, motivo: "invalida" });
    expect(verifyCallToken(undefined, iat, S)).toEqual({ ok: false, motivo: "invalida" });
    expect(verifyCallToken(t, iat, "")).toEqual({ ok: false, motivo: "invalida" });
  });

  it("expirada depois de iat + maxMs + 15 min", () => {
    const t = signCallToken({ iat, maxMs }, S);
    expect(verifyCallToken(t, iat + maxMs + VALIDADE_EXTRA_MS - 1, S).ok).toBe(true);
    expect(verifyCallToken(t, iat + maxMs + VALIDADE_EXTRA_MS, S)).toEqual({ ok: false, motivo: "expirada" });
  });

  it("fora do tempo para turnos depois de iat + maxMs + 2 min", () => {
    const v = verifyCallToken(signCallToken({ iat, maxMs }, S), iat, S);
    if (!v.ok) throw new Error("devia ser válida");
    expect(turnoForaDoTempo(v, iat + maxMs + 2 * 60_000)).toBe(false);
    expect(turnoForaDoTempo(v, iat + maxMs + 2 * 60_000 + 1)).toBe(true);
  });

  it("segredo: AUTH_SECRET, senão derivado da chave, senão vazio (fora do simulado)", () => {
    expect(authSecret()).toBe("");
    process.env.NVIDIA_API_KEY = "k";
    const derivado = authSecret();
    expect(derivado).toMatch(/^[0-9a-f]{64}$/);
    expect(derivado).not.toContain("k");
    process.env.AUTH_SECRET = "s";
    expect(authSecret()).toBe("s");
    delete process.env.AUTH_SECRET;
    delete process.env.NVIDIA_API_KEY;
    process.env.LIVE_MOCK = "1";
    expect(authSecret()).not.toBe("");
  });
});

describe("env", () => {
  it("CALL_MAX_MINUTES: decimal, limites e padrão", () => {
    expect(maxMinutes()).toBe(10);
    process.env.CALL_MAX_MINUTES = "0.3";
    expect(maxMinutes()).toBe(0.3);
    process.env.CALL_MAX_MINUTES = "0,5";
    expect(maxMinutes()).toBe(0.5);
    process.env.CALL_MAX_MINUTES = "0";
    expect(maxMinutes()).toBe(0.1);
    process.env.CALL_MAX_MINUTES = "99";
    expect(maxMinutes()).toBe(30);
    process.env.CALL_MAX_MINUTES = "abc";
    expect(maxMinutes()).toBe(10);
  });

  it("SANTA_VOICE válido ou PT-BR.Diego", () => {
    expect(santaVoice()).toBe("PT-BR.Diego");
    process.env.SANTA_VOICE = "PT-BR.Louise";
    expect(santaVoice()).toBe("PT-BR.Louise");
    process.env.SANTA_VOICE = "Magpie-Multilingual.PT-BR.Diego";
    expect(santaVoice()).toBe("PT-BR.Diego");
  });

  it("modelos: SANTA_MODEL, depois NVIDIA_LIVE_MODEL, depois o padrão", () => {
    expect(liveModels()).toEqual(["nvidia/nemotron-3.5-lightning-30b-a3b"]);
    process.env.NVIDIA_LIVE_MODEL = "b/live";
    expect(liveModels()).toEqual(["b/live"]);
    process.env.SANTA_MODEL = "a/x, a/y ,";
    expect(liveModels()).toEqual(["a/x", "a/y"]);
  });

  it("ASR: Parakeet multilíngue; o id do Nemotron em inglês é ignorado com aviso", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(asrFunctionId()).toBe(PARAKEET_MULTILINGUE);
    process.env.NVIDIA_ASR_FUNCTION_ID = NEMOTRON_ASR_INGLES;
    expect(asrFunctionId()).toBe(PARAKEET_MULTILINGUE);
    process.env.NVIDIA_ASR_FUNCTION_ID = "outro-id";
    expect(asrFunctionId()).toBe("outro-id");
    expect(ttsFunctionId()).toBe("877104f7-e885-42b9-8de8-f6e4c6303969");
    warn.mockRestore();
  });

  it("simulado só fora de produção", () => {
    expect(mockOn()).toBe(false);
    process.env.LIVE_MOCK = "1";
    expect(mockOn()).toBe(true);
    process.env.VERCEL_ENV = "production";
    expect(mockOn()).toBe(false);
    process.env.VERCEL_ENV = "preview";
    expect(mockOn()).toBe(true);
  });
});
