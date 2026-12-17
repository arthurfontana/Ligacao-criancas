// Harness do avatar 3D: `AVATAR_ZIP=/caminho/Jack.zip npx vite --config tests/harness/avatar3d/vite.config.mts --port 5175`
// O zip de exemplo NÃO fica no repositório (licença incerta): este plugin o serve de fora, em /amostra/avatar.zip.
import { defineConfig, type Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "../../..");

function servirZip(): Plugin {
  return {
    name: "servir-zip-de-amostra",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url === "/amostra/avatar.zip") {
          const arq = process.env.AVATAR_ZIP;
          if (!arq || !fs.existsSync(arq)) {
            res.statusCode = 404;
            res.end("defina AVATAR_ZIP com o caminho de um zip do LAM");
            return;
          }
          res.setHeader("content-type", "application/zip");
          fs.createReadStream(arq).pipe(res);
          return;
        }
        // /amostra/<nome>.zip também serve <pasta de AVATAR_ZIP>/<nome>.zip (para testar outros avatares)
        const m = /^\/amostra\/([\w-]+)\.zip$/.exec(url);
        if (m && process.env.AVATAR_ZIP && m[1] !== "invalido" && m[1] !== "avatar") {
          const arq = path.join(path.dirname(process.env.AVATAR_ZIP), `${m[1]}.zip`);
          if (fs.existsSync(arq)) {
            res.setHeader("content-type", "application/zip");
            fs.createReadStream(arq).pipe(res);
            return;
          }
        }
        if (url === "/amostra/invalido.zip") {
          res.setHeader("content-type", "application/zip");
          res.end("isto não é um zip");
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [servirZip()],
  resolve: { alias: { "@": path.join(raiz, "src") } },
  server: {
    port: 5175,
    strictPort: true,
    fs: { allow: [raiz] },
    // só recarrega a página por arquivos do avatar 3D (outras pessoas editam o resto do repositório)
    watch: { ignored: ["**/src/lib/scene/vivo/**", "**/tests/harness/!(avatar3d)/**", "**/src/app/**", "**/src/components/**", "**/node_modules/**"] },
  },
});
