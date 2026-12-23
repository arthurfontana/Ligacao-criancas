# Ligação do Papai Noel

Videochamada de mentirinha, para celular, em que a criança **conversa por voz com o Papai Noel** (ou com outro personagem que os pais criam com uma foto), sem precisar tocar na tela depois de atender. Os pais preparam a ligação (nome, família, missão secreta), entregam o celular e acompanham tudo por um painel secreto.

- **Dois Papais Noéis na lista**: o **ilustrado** (13 camadas, a boca seguindo o volume real da voz, piscando, respirando, pensando e acenando, 60 fps) e o **realista**, uma pessoa de verdade com a **foto viva** (abaixo).
- **Foto viva**: de qualquer foto de rosto, o app monta no próprio celular um rosto que **mexe a boca com a voz, pisca, levanta as sobrancelhas, sorri, respira e mexe a cabeça** (WebGL, 60 fps). O rosto do Papai Noel realista pode ser **criado por IA** (API de imagens da OpenAI) ou vir de uma foto sua; para o máximo de realismo, dá para importar um **avatar 3D** (cabeça em *Gaussian splats* do LAM).
- **Conversa natural de verdade**, com a **OpenAI Realtime API** (`gpt-realtime-2.1-mini`): o modelo ouve e fala direto em áudio, percebe quando a criança terminou (mesmo com pausas), pode ser interrompido e responde em voz de vovô em português do Brasil (voz `cedar`).
- **Missão secreta** (descobrir o presente, comer direitinho, dormir na hora…) e **instruções secretas** durante a ligação.
- **Outros personagens**: uma foto (viva ou parada), um nome, "quem é" e o jeito de falar (vovó, super-herói, fada do dente…). Qualquer foto pode virar uma **versão realista por IA**.
- **Instalável** no Android (Chrome) e no iPhone (Safari), em tela cheia.

Publicar na Vercel: **[`docs/VERCEL.md`](docs/VERCEL.md)**. A voz e o jeito do Papai Noel: **[`docs/VOZ.md`](docs/VOZ.md)**. Plano e próximas fases: **[`docs/PLANO.md`](docs/PLANO.md)**.

| Área dos pais | Chamada recebida | Papai Noel falando | Painel secreto | Fim da ligação |
|---|---|---|---|---|
| ![Área dos pais](docs/capturas/01-area-dos-pais.png) | ![Chamada recebida](docs/capturas/03-chamada-recebida.png) | ![Papai Noel falando](docs/capturas/04-chamada-papai-noel-falando.png) | ![Painel secreto](docs/capturas/05-painel-secreto.png) | ![Fim com resumo](docs/capturas/06-fim-com-resumo.png) |

As capturas são da versão anterior (a área dos pais ficou mais curta: ver "Usar no celular"). Foram tiradas com o simulador (`LIVE_MOCK=1`).

## Como funciona

```
Celular                                          Vercel (servidor)                       OpenAI
oferta WebRTC (SDP) ── /api/sessao (código) ──► monta instruções + sessão ──► POST /v1/realtime/calls (com a chave)
                     ◄── resposta SDP ─────────┘                         ◄── resposta SDP
microfone  ════════════════ áudio direto, WebRTC (sem passar pela Vercel) ════════════════►  gpt-realtime-2.1-mini
alto-falante ◄═════════════ voz do Papai Noel + eventos (canal "oai-events") ═════════════   (ouve, pensa e fala)
```

1. **Ligar agora** (área dos pais): o navegador pede o microfone **ainda na mão dos pais**, e o telefone começa a tocar. Enquanto toca, o app abre a conexão: o servidor confere o código, monta as instruções do personagem (só no servidor) e entrega a oferta WebRTC do celular à OpenAI. O celular recebe uma **credencial temporária** desta ligação.
2. **Atender**: o Papai Noel cumprimenta pelo nome em menos de um segundo. Daí em diante, a OpenAI cuida da conversa: detecção de fala semântica (espera a criança terminar), interrupção, resposta em áudio.
3. **Ferramentas**: `anotar_pedido` (os pedidos aparecem para os pais) e `encerrar_ligacao` (ele se despede, acena e desliga).
4. **Fim**: a tela final mostra a duração, os pedidos e um **resumo para os pais** (`gpt-5.4-mini`).
5. **Sinal caiu?** O app reconecta sozinho com a credencial, mandando o que já foi conversado, e o Papai Noel continua de onde parou.

A chave da OpenAI **nunca** vai para o celular (nem um token temporário: o servidor faz a ponte do SDP). As regras do personagem (público infantil: nunca assustar, não pedir dados pessoais, pedir para chamar os pais se algo preocupante aparecer…) ficam só no servidor; o que os pais escrevem entra como dado, delimitado, dentro dessas regras. Nada da conversa fica guardado no servidor, e os logs não levam o conteúdo.

## Rodar no PC

```bash
npm install
cp .env.example .env.local     # no Windows: copy .env.example .env.local
npm run dev                    # http://localhost:3000
```

**Sem a chave**, use o simulador (no navegador, imita a OpenAI com frases prontas e uma "voz" sintética; não custa nada), pondo no `.env.local`:

```
LIVE_MOCK=1
APP_ACCESS_CODE=teste123
```

**Com a chave**, preencha `GPT_API_KEY` e `APP_ACCESS_CODE` no `.env.local`. Para conferir a chave e a configuração da sessão **sem gastar créditos** (a OpenAI valida e devolve um token que não é usado):

```bash
npm run testar:openai
```

O microfone só funciona em `localhost` ou em `https`. Para testar no celular pela rede de casa, use a prévia da Vercel.

## Variáveis de ambiente

| Variável | Obrigatória | Para quê |
|---|---|---|
| `GPT_API_KEY` | **sim** | chave da OpenAI (`OPENAI_API_KEY` também serve). Só no servidor |
| `APP_ACCESS_CODE` | sim* | código que os pais digitam uma vez no celular; impede que o link público gaste os créditos |
| `APP_PASSWORD` | * | vira o código de acesso se `APP_ACCESS_CODE` estiver vazio |
| `AUTH_SECRET` | não | assina a credencial temporária de cada ligação; se vazio, é derivado da chave |
| `CALL_MAX_MINUTES` | não | duração máxima da ligação (padrão `10`). Um minuto antes, o personagem se despede sozinho |
| `SANTA_VOICE` | não | voz padrão do Papai Noel (padrão `cedar`) |
| `SANTA_MODEL` | não | modelo de voz (padrão `gpt-realtime-2.1-mini`) |
| `SANTA_REASONING` | não | esforço de raciocínio do modelo de voz: `minimal`, `low` (padrão), `medium`, `high` ou `off` |
| `OPENAI_TRANSCRIBE_MODEL` | não | transcrição da criança para o painel e o resumo (padrão `gpt-transcribe`; `off` desliga) |
| `OPENAI_SUMMARY_MODEL` | não | modelo do resumo para os pais (padrão `gpt-5.4-mini`) |
| `OPENAI_IMAGE_MODEL` | não | modelo dos retratos realistas por IA (padrão `gpt-image-2`; se a conta não tiver acesso, cai no `gpt-image-1`) |
| `LIVE_MOCK` | não | `1` = simulador, para testes. **Nunca na Vercel** (é ignorado em produção) |

\* É preciso um dos dois: `APP_ACCESS_CODE` ou `APP_PASSWORD`.

## Usar no celular

1. Instale: no Chrome do Android, menu **⋮ → Instalar app**; no iPhone, Safari → **Compartilhar → Adicionar à Tela de Início**.
2. Área dos pais (uma tela só): **código de acesso** (só na primeira vez) → **Quem vai ligar** → nome e idade → **missão secreta** (os atalhos ajudam) → **Ligar agora**.
3. Aceite o pedido do microfone (é você quem vê, não a criança). O celular toca: entregue para a criança atender.
4. Durante a ligação, **segure 1,5 s os três pontinhos** do canto para abrir o painel secreto: transcrição ao vivo, **Papai Noel fala disso agora**, **Usar na próxima resposta**, **Pedir para se despedir**, **Digitar pela criança** e **Encerrar agora**.
5. No iPhone, tire o aparelho do modo silencioso. O **Viva-voz** (em "Voz e ajustes", ligado por padrão) deixa o som alto; enquanto o personagem fala, o microfone fica fechado. **Não ouviu a voz?** Toque no botão do alto-falante (à direita do vermelho) para trocar a saída do som, e aumente o volume.

Opcionais, recolhidos: **Mais detalhes sobre a criança** (família, coisas que o Papai Noel "sabe") e **Voz e ajustes** (voz, velocidade, **Testar voz**, paciência para esperar a criança terminar, interrupção, legendas).

### Papai Noel realista

Em **Quem vai ligar**, escolha **Papai Noel realista** e dê um rosto a ele:

- **Criar rosto com IA**: o servidor pede à OpenAI um retrato fotográfico de um Papai Noel bondoso, de frente (leva uns 20 a 60 s; cada retrato é uma imagem paga, no máximo 10 por hora). Precisa do código de acesso.
- **Escolher foto**: qualquer foto de frente, com o rosto bem visível (um parente fantasiado, por exemplo).

| Escolher o realista e criar o rosto | Na ligação (retrato simulado) |
|---|---|
| ![Papai Noel realista](docs/capturas/10-papai-noel-realista.png) | ![Foto viva falando](docs/capturas/11-realista-simulado-falando.png) |

As duas capturas usam o simulador (`LIVE_MOCK=1`), que devolve um retrato desenhado no lugar do da IA; com a chave de verdade, o retrato é fotográfico.

O app procura o rosto **no próprio aparelho** (MediaPipe Face Landmarker; na primeira vez baixa uns 15 MB, depois fica no cache) e mostra **Pronto: ele mexe a boca, pisca e mexe a cabeça**. Se não achar um rosto, a ligação funciona do mesmo jeito, com a foto parada.

**Avançado: avatar 3D**. Para uma cabeça 3D de verdade, crie o avatar a partir da foto no [LAM](https://www.modelscope.cn/studios/Damo_XR_Lab/LAM_Large_Avatar_Model) (Alibaba, licença Apache-2.0), baixe o `.zip` e importe aqui. Ele fica guardado neste aparelho e é desenhado no navegador (*Gaussian splats*, `@myned-ai/gsplat-flame-avatar-renderer`), com a boca e os olhos seguindo a voz. Se o aparelho não der conta, a ligação volta sozinha para a foto viva.

### Personagens com foto

No **Papai Noel realista** a foto muda só o rosto: para outro personagem (nome, jeito e história dele), use este bloco.

**Outro (com foto)**: escolha uma foto (ela é reduzida e fica **só neste aparelho**), dê um nome, escreva quem é ("a vovó Lúcia, que mora em Curitiba e faz bolo de fubá"), o jeito de falar e de onde fala, e escolha a voz (`marin` e `coral` são boas para vovós e fadas). Com **Animar a foto (boca, olhos e cabeça)** ligado (o padrão), a foto vira uma foto viva; desligado, fica parada ao fundo e brilha de leve quando o personagem fala. **Deixar realista com IA** transforma a foto (um desenho, um boneco) num retrato fotográfico; **Criar retrato com IA pela descrição** faz um retrato do zero a partir do nome e de "quem é". Ao servidor vão só o nome e os textos; a foto só sai do aparelho se você pedir a versão realista com IA (vai para a OpenAI e não fica guardada).

### Diagnóstico

No rodapé da área dos pais. Roda neste aparelho: navegador, microfone (volume), código de acesso, **conexão e voz da OpenAI** (tempo até conectar e até o primeiro som; uma frase curta, fração de centavo), sino, desenho (13 camadas) e fluidez (fps). **Copiar relatório** gera um texto com o registro técnico da última ligação.

## Testes

Nenhum teste chama a OpenAI: os unitários trocam o `fetch` do servidor por um falso, e os E2E usam o simulador no navegador.

| Comando | O que faz |
|---|---|
| `npm test` | unitários: instruções e sessão da OpenAI, rotas (com a OpenAI falsa, inclusive o retrato por IA), código e credencial, controlador da ligação com eventos da Realtime API simulados (saudação, interrupção, ferramentas, painel, tempo, reconexão), boca pelo volume, foto viva (malha sem dobras, piscar, boca, enquadramento, animação), avatar 3D, configurações |
| `npm run typecheck` | TypeScript |
| `npm run build` | build de produção |
| `npm run test:e2e` | Playwright (Chromium) com o simulador e uma fala de criança gravada no lugar do microfone: atender e saudação, conversa sem toques, interrupção, instruções dos pais, tempo máximo, código errado, OpenAI fora do ar, conexão caindo, resumo falhando, microfone negado, desligar, desenho a 60 fps, Papai Noel realista (rosto por IA no simulador, foto viva), sem erros no console. Rode `npm run build` antes |
| `npm run testar:openai` | confere a chave e a sessão na OpenAI **sem custo** (precisa de `GPT_API_KEY`) |

O GitHub Actions (`.github/workflows/ci.yml`) roda tudo isso (menos o `testar:openai`) em cada push e pull request.

## Estrutura

| Pasta | O quê |
|---|---|
| `src/app/api/` | rotas: `sessao` (ponte SDP com a OpenAI), `codigo`, `voz-teste`, `resumo`, `retrato` (retrato realista por IA) |
| `src/lib/server/` | sessão e instruções do personagem, chamadas à OpenAI, credencial, limites |
| `src/lib/call/` | navegador: WebRTC, saída de áudio com `AnalyserNode`, controlador (eventos → telas), protocolo, simulador, diagnóstico |
| `src/lib/scene/`, `src/components/scene/` | o Papai Noel em camadas, a cena de foto, a **foto viva** (`vivo/`: malha, campos de deformação, WebGL, animação) e o **avatar 3D** (`avatar3d`) |
| `src/lib/rosto/` | detecção do rosto no aparelho (MediaPipe); o modelo fica em `public/modelos/`, o WASM é copiado para `public/mediapipe/` no `predev`/`prebuild` |
| `tests/harness/` | páginas de bancada (Vite) para ver e medir a foto viva e o avatar 3D sem o app. Foto viva: ponha uma foto de rosto em `tests/harness/vivo/capturas/foto.png` (a pasta não vai para o git), rode `npx vite --config tests/harness/vivo/vite.config.mts` e `node tests/harness/vivo/capturar.cjs` |
| `src/components/` | telas: área dos pais, editor de personagem, toque, chamada, painel secreto, fim, diagnóstico |
| `src/lib/types.ts`, `src/lib/vozes.ts` | contratos entre servidor e navegador |
| `referencia/` | a primeira versão (página única) |
| `docs/` | plano e fases, voz, passo a passo da Vercel, capturas |

## Limites e cuidados

- **Custo**: cada ligação gasta créditos da OpenAI (estimativa em `docs/VOZ.md`). O código de acesso, 20 ligações por hora por endereço e o tempo máximo seguram o gasto.
- **Eco**: em volume muito alto, o alto-falante pode "interromper" o Papai Noel. Se acontecer, desligue **A criança pode interromper falando** ou baixe um pouco o volume.
- **Privacidade**: o áudio passa pela OpenAI (a API não usa os dados para treinar por padrão). O app não guarda nada no servidor, e o resumo é pedido com `store: false`. Não use dados sensíveis na missão. Fotos, rostos e avatares 3D ficam só no aparelho; a única exceção é a **versão realista com IA de uma foto**, que manda essa foto à OpenAI para gerar o retrato.
- **Foto viva**: é uma ilusão 2D sobre a foto (boca, olhos e cabeça deformam a imagem); funciona melhor com fotos de frente, boca fechada e boa luz. Virar muito a cabeça não é possível (fica em ~3°).
