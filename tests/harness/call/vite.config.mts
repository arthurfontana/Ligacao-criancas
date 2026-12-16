// Harness da voz: `npx vite --config tests/harness/call/vite.config.mts --port 5175`
// Serve public/ (arquivos do VAD em /vad/) e um servidor falso de /api/* (NDJSON com PCM sintético).
import { defineConfig, type Plugin } from "vite";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";

const raiz = path.resolve(import.meta.dirname, "../../..");

/** PCM int16 22050 Hz "parecido com fala": harmônicos de 140 Hz com sílabas de ~5 Hz. */
function falaPcm(ms: number): Buffer {
  const n = Math.round((ms / 1000) * 22050);
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / 22050;
    const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * 5 * t);
    let s = 0;
    for (let h = 1; h <= 4; h++) s += Math.sin(2 * Math.PI * 140 * h * t) / h;
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.3 * env * s)) * 32767), i * 2);
  }
  return b;
}

function audioLines(ms: number): string {
  const pcm = falaPcm(ms);
  const step = 2205 * 2; // 100 ms
  let out = "";
  for (let o = 0; o < pcm.length; o += step) out += JSON.stringify({ t: "audio", pcm: pcm.subarray(o, o + step).toString("base64") }) + "\n";
  return out;
}

const body = (req: IncomingMessage) =>
  new Promise<string>((res) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => res(Buffer.concat(parts).toString("latin1")));
  });

export const stats = { turnos: [] as string[] };

function fakeApi(): Plugin {
  return {
    name: "api-falsa",
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url ?? "";
        // O Vite recusa import() de .mjs de public/; o Next serve /vad/ como arquivo estático: imita isso.
        if (url.startsWith("/vad/")) {
          const f = path.join(raiz, "public", "vad", path.basename(url.split("?")[0]));
          if (!existsSync(f)) return next();
          const tipo = f.endsWith(".mjs") || f.endsWith(".js") ? "text/javascript" : f.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
          res.setHeader("content-type", tipo);
          return res.end(readFileSync(f));
        }
        if (!url.startsWith("/api/")) return next();
        const raw = await body(req);
        if (url === "/api/_stats") {
          res.setHeader("content-type", "application/json");
          return res.end(JSON.stringify(stats));
        }
        if (url === "/api/sessao") {
          res.setHeader("content-type", "application/json");
          return res.end(JSON.stringify({ token: "tk", expiraEm: Date.now() + 3e6, maxMinutos: 10, voz: "PT-BR.Diego" }));
        }
        if (url === "/api/turno") {
          const action = /"action":"(\w+)"/.exec(raw)?.[1] ?? "?";
          const temAudio = raw.includes("RIFF");
          stats.turnos.push(`${action}${temAudio ? "+wav" : ""}`);
          res.setHeader("content-type", "application/x-ndjson");
          let s = "";
          if (action === "turno") s += JSON.stringify({ t: "heard", text: "oi" }) + "\n";
          s += JSON.stringify({ t: "reply", text: action === "abertura" ? "Ho, ho, ho! Olá!" : "Que legal!" }) + "\n";
          s += audioLines(1500);
          s += JSON.stringify({ t: "reply", text: "Como você está?" }) + "\n";
          s += audioLines(1200);
          s += JSON.stringify({ t: "end" }) + "\n";
          await new Promise((r) => setTimeout(r, 150));
          return res.end(s);
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "rota falsa inexistente" }));
      });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  publicDir: path.join(raiz, "public"),
  resolve: { alias: { "@": path.join(raiz, "src") } },
  plugins: [fakeApi()],
  server: { port: 5175, strictPort: true, fs: { allow: [raiz] } },
  optimizeDeps: { include: ["@ricky0123/vad-web"] },
});
