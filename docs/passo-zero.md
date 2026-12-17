# Passo zero: como o Business Result faz a conversa ao vivo

> Histórico (v1). Desde dezembro de 2026 o app usa a OpenAI Realtime API: ver `docs/PLANO.md` e `docs/VOZ.md`.

Estudo do repositório `business-result-app` (branch `main`, merge `feat/conversa-voz`), feito antes de escrever código, como pede o SPEC §2.

## O que existe lá

| Pergunta do SPEC | Resposta no Business Result |
|---|---|
| **Provedor** | **NVIDIA** (API gratuita do build.nvidia.com), com uma única chave. Não é OpenAI Realtime nem Gemini Live. |
| **Modelos** | Transcrição: Nemotron ASR Streaming (`bb0837de-…`, **só inglês**). Resposta: `nvidia/nemotron-3.5-lightning-30b-a3b` sem raciocínio (`enable_thinking: false`, 150 tokens, temperatura 0,7). Voz: Magpie TTS Multilingual (`877104f7-…`), 22 050 Hz. |
| **Conexão** | Não há conexão contínua com o provedor. O navegador detecta o fim da fala (VAD Silero, `@ricky0123/vad-web`, arquivos em `public/vad/`), manda o WAV de 16 kHz em `multipart/form-data` para `POST /api/ao-vivo` e recebe **NDJSON em fluxo**: `heard` → `reply` → `audio` (PCM base64) → `usage` → `end`, ou `error`. |
| **Ponte no servidor** | A rota Node (`maxDuration` 60) fala com a NVIDIA por **gRPC** (`grpc.nvcf.nvidia.com:443`, `@grpc/grpc-js` + `.proto` do Riva em `proto/`, metadados `function-id` e `authorization: Bearer`) para transcrição e voz, e por HTTP (`integrate.api.nvidia.com/v1/chat/completions`) para o texto. Não existe credencial temporária: a chave mestra fica no servidor e a rota faz a ponte. |
| **Instruções, voz, idioma** | Instruções montadas no servidor (`livePartnerMessages`), a partir do exercício. Voz escolhida numa lista de nomes (`Jason` padrão), validada no servidor. Idioma fixo `en-US` na transcrição e na voz. |
| **VAD** | No navegador: silêncio de 800 ms, fala mínima 250 ms, máxima 30 s, `echoCancellation`/`noiseSuppression` ligados. |
| **Interrupção (barge-in)** | Se a pessoa fala por 300 ms enquanto a IA fala, a reprodução para na hora (`stopPlayback`), o fetch do turno é abortado e o resto da resposta fica cinza na legenda. Há um ajuste "Interromper ao falar" para o eco do alto-falante. |
| **Fim de fala, erros, reconexão** | Fila de turnos (`createTurnRunner`): um turno por vez; fala nova durante um turno silencia o anterior. Erro por etapa (`asr`/`llm`/`tts`) vira evento `error` com mensagem em português e botão "Tentar de novo" (ação `responder`). Queda do fluxo vira `error` de `rede`. Não há reconexão automática. Tela acesa por `navigator.wakeLock`. |
| **Login** | `APP_PASSWORD` + cookie assinado com `AUTH_SECRET` (HMAC), exigido em tudo pelo `src/proxy.ts`. Limite em memória por aparelho (300 turnos/hora). |
| **Variáveis (só nomes)** | `NVIDIA_API_KEY`, `NVIDIA_MODEL`, `NVIDIA_LIVE_MODEL`, `NVIDIA_ASR_FUNCTION_ID`, `NVIDIA_TTS_FUNCTION_ID`, `NVIDIA_BASE_URL`, `APP_PASSWORD`, `AUTH_SECRET`, `STORAGE_KV_REST_API_URL`, `STORAGE_KV_REST_API_TOKEN`, `PROGRESS_STORE`. |
| **Stack** | Next.js 16 (App Router) + TypeScript 7 + Zod 4 + Vitest, PWA com `manifest.webmanifest` e `sw.js`, publicado na Vercel. |

## O que muda para o Papai Noel

1. **Português.** O transcritor do Business Result é só inglês. A NVIDIA tem o **Parakeet 1.1b RNNT Multilingual** (`71203149-d3b7-4460-8231-1be2543a1fca`, streaming, com `pt-BR`), e o **Magpie TTS Multilingual** ganhou `pt-BR` em julho de 2026 com as vozes `PT-BR.Diego` (masculina), `PT-BR.Louise` e `PT-BR.Isabela`. Mesma chave, mesma API.
2. **Voz de vovô.** O Magpie não aceita instrução de estilo. Para o Papai Noel soar grave e calmo: voz `PT-BR.Diego` com **reprodução a ~0,88×** no navegador (fica mais grave e mais devagar), ajustável pelos pais ("Tom da voz"). Se a voz do servidor falhar, a voz do aparelho (pt-BR, grave) assume.
3. **Ferramentas.** A API de texto é por turno: `encerrar_ligacao` e `anotar_pedido` viram **marcas** no texto (`[[encerrar_ligacao]]`, `[[anotar_pedido: …]]`) que o servidor retira antes da voz e transforma em eventos `tool` do NDJSON.
4. **Latência.** O Business Result espera a resposta inteira antes da voz (~2 a 4 s). Aqui a resposta vem em fluxo e a voz é sintetizada **frase a frase**, e a saudação é preparada **enquanto o telefone toca**.
5. **Acesso.** Em vez do cookie em tudo, um código de acesso (`APP_ACCESS_CODE`, ou a própria `APP_PASSWORD`) só em `/api/sessao`, que devolve uma **credencial temporária** assinada (com `AUTH_SECRET`) válida por uma ligação. As outras rotas exigem essa credencial.

## Recomendação: **A — copiar a lógica para este repositório**

- O `/api/ao-vivo` do Business Result **não é genérico**: aceita só exercícios do livro (`unit` + `exerciseId`), monta instruções de professor de inglês, fixa `en-US`, não aceita voz/instruções livres, exige o cookie de login e não tem CORS. Usá-lo (opção B) exigiria mudar o Business Result e misturaria os dois apps.
- Copiar a camada de servidor (`riva.ts`, `nvidia.ts`, rota NDJSON, limite, `wav.ts`) e a do navegador (motor de áudio com VAD Silero, barge-in, leitor NDJSON, fila de turnos) dá um app independente, com os **mesmos nomes de variáveis**: basta colar na Vercel a `NVIDIA_API_KEY` (e, se quiser, `APP_PASSWORD` e `AUTH_SECRET`) do Business Result.
- Não copiar do Business Result: `NVIDIA_ASR_FUNCTION_ID` e `NVIDIA_TTS_FUNCTION_ID` (se estiverem lá, apontam para o transcritor em inglês) nem as variáveis do Redis (este app não guarda nada).

**Decisão tomada: A.** (O autor pediu o mínimo de interação; a opção B dependeria da aprovação dele e de mudanças no outro app.)
