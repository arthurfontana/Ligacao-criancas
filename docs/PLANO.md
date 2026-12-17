# Plano em fases — Ligação do Papai Noel (e outros personagens)

Execução do `SPEC.md`. Cada fase diz **o que entrega, com qual modelo do Claude e com qual esforço**, para gastar o mínimo e acertar de primeira. O autor pediu o mínimo de interação: a coordenação decide, commita e faz o merge no `main` ao fim de cada fase.

## 0. Estado atual (v2, dezembro de 2026)

A versão 1 (NVIDIA: transcrição Parakeet + texto Nemotron + voz Magpie, com VAD Silero no navegador e um pedido HTTP por fala) funcionava, mas a usabilidade ficou ruim: 1 a 3 s de espera por resposta, voz robótica, interrupção frágil e uma área dos pais longa (liberar microfone, tom, silêncio…).

A **v2 troca a conversa pela OpenAI Realtime API** com o `gpt-realtime-2.1-mini` (fala nativa em áudio, WebRTC direto celular ↔ OpenAI) e **encurta a jornada**:

| Antes (v1) | Agora (v2) |
|---|---|
| VAD no navegador (baixa ~17 MB) + `/api/turno` por fala, frase a frase | detecção de fala **semântica** da OpenAI (`semantic_vad`, paciente), áudio contínuo por WebRTC |
| Voz Magpie `PT-BR.Diego` tocada a 0,88× ("tom") e voz do aparelho de reserva | voz nativa `cedar`, instruções de vovô brasileiro (`docs/VOZ.md`), velocidade 0,95 |
| Marcas no texto `[[encerrar_ligacao]]` | ferramentas de verdade (`anotar_pedido`, `encerrar_ligacao`) |
| Área dos pais: código, liberar microfone, voz, tom, silêncio, missão, família… | código (só na 1ª vez) → quem liga → nome e idade → missão → **Ligar agora** (o pedido do microfone aparece aí, ainda na mão dos pais). Família e ajustes de voz ficam recolhidos |
| `/api/vozes` consultava a NVIDIA para conferir o código | `/api/codigo` confere o código sem chamar a OpenAI (sem custo) |

## 1. Decisões da v2

| Tema | Decisão |
|---|---|
| Provedor | OpenAI, chave `GPT_API_KEY` (ou `OPENAI_API_KEY`), só no servidor |
| Modelo de voz | `gpt-realtime-2.1-mini` (`SANTA_MODEL`), `reasoning.effort: low` (`SANTA_REASONING`) |
| Conexão | WebRTC "interface unificada": o celular cria a oferta SDP, `/api/sessao` monta a sessão e chama `POST /v1/realtime/calls` (multipart `sdp` + `session`) com a chave; devolve a resposta SDP. **Nem token temporário vai ao celular**. Eventos no canal `oai-events` |
| Instruções | montadas só no servidor (`src/lib/server/prompts.ts`), no formato do guia de prompts da Realtime (seções rotuladas, frases de exemplo, trava de PT-BR, pronúncia "Rô, rô, rô") |
| Voz | `cedar` (Papai Noel), `marin` (personagens com foto), velocidade 0,95/1,0; voz personalizada `voice_…` aceita |
| Detecção de fala | `semantic_vad` com `eagerness` pela "paciência" (alta → `low`), `interrupt_response` pelo "interromper", `noise_reduction: far_field` |
| Transcrição | `gpt-transcribe` (`languages: ["pt"]`, `keywords`), só para o painel e o resumo |
| Instruções dos pais | item de sistema `[INSTRUÇÃO DOS PAIS] …` + `response.create` (agora) ou só o item (próximas respostas) |
| Tempo máximo | no navegador: aviso em `max − min(60 s, max/2)`, pede a despedida (e pede de novo se a criança cortar, até 3×), corte de segurança em `max + 30 s`. A credencial HMAC limita a reconexão ao tempo da ligação |
| Reconexão | a conexão caiu → nova sessão com a credencial, o histórico e as notas; o personagem diz que "o sinal do Polo Norte falhou" e continua |
| Falha de campo opcional | se a OpenAI recusar `reasoning` ou a transcrição (400), o servidor tenta de novo sem eles |
| Resumo | `POST /v1/responses` com `gpt-5.4-mini`, `store: false` |
| Testes | nenhum teste chama a OpenAI: unitários com `fetch` falso; E2E com o simulador no navegador (`LIVE_MOCK=1` → `src/lib/call/mock-link.ts`). Validação real sem custo: `npm run testar:openai` (`/v1/realtime/client_secrets`) |
| Dados | nada guardado no servidor; configuração e fotos só no aparelho; logs sem conteúdo da conversa |

## 1b. Decisões do Papai Noel realista (fase 11)

| Tema | Decisão |
|---|---|
| Personagem | segundo item fixo da lista, `papai-noel-realista`, com a persona, a voz e o local do Papai Noel; o ilustrado continua o padrão |
| Rosto animado (padrão) | **foto viva**, motor próprio, tudo no aparelho: MediaPipe Face Landmarker (478 pontos, uma vez por foto, guardado no IndexedDB) → malha do rosto (topologia canônica sem os 18 triângulos da boca) + anéis e grade até as bordas da foto → campos de deslocamento por vértice (mandíbula, piscar ×2, sobrancelhas, sorriso, respiração) + rotação 3D leve pelo `z` dos pontos → WebGL com a foto como textura e um fundo de boca por baixo. A boca usa o mesmo motorista de volume da cena ilustrada. Teste: nenhum triângulo vira do avesso nas expressões extremas |
| Rosto 3D (opcional) | importar o `.zip` do **LAM** (cabeça *Gaussian splat* a partir de uma foto; precisa de GPU, por isso é feito fora, no ModelScope/Hugging Face) e desenhar com `@myned-ai/gsplat-flame-avatar-renderer` (MIT), guiado por blendshapes ARKit. Falhou (WebGL, memória, arquivo)? cai na foto viva, depois na foto parada |
| Retrato por IA | `/api/retrato` com a API de imagens da OpenAI (`OPENAI_IMAGE_MODEL`, padrão `gpt-image-2`, reserva `gpt-image-1`): Papai Noel do zero, "deixar realista" a partir de uma foto, ou pela descrição. Código de acesso, 10 por hora por IP; recusa de segurança → 422 com mensagem para os pais. A foto enviada não é guardada |
| Descartados | renderização no servidor (Wav2Lip, SadTalker, MuseTalk, LiveTalking): exigem GPU ligada durante a ligação e somam latência ao áudio |

## 2. Arquitetura

```
Navegador                                              Vercel (Node)                          OpenAI
┌──────────────────────────────────────────────┐  POST /api/codigo (sem custo)
│ Telas ── createCall (controller.ts)          │  POST /api/sessao {código|credencial, cfg,  ┌─────────────────────────────┐
│   ├─ audio-out.ts: <audio> + AnalyserNode ───┼─►  voz, sdp, histórico, notas} ──────────► │ POST /v1/realtime/calls     │
│   ├─ webrtc.ts: RTCPeerConnection + "oai-events"◄── {sdp, credencial, maxMinutos} ◄────── │  (sessão: instruções, voz,  │
│   ├─ protocol.ts: eventos da Realtime API     │                                           │   VAD, ferramentas)          │
│   └─ mock-link.ts: simulador (LIVE_MOCK=1)    │  POST /api/voz-teste (frase fixa)         └─────────────────────────────┘
│ Cena (boca = volume do AnalyserNode)          │  POST /api/resumo ─────────────────────────► POST /v1/responses
└──────────────────────────────────────────────┘
        ▲════════════ áudio + eventos direto por WebRTC (não passa pela Vercel) ════════════▲
```

## 3. Como escolher o modelo e o esforço do Claude

| Tipo de trabalho | Modelo | Esforço | Exemplos |
|---|---|---|---|
| Arquitetura, protocolo, concorrência, áudio em tempo real, segurança | **Opus 5.5** | alto | trocar de provedor, WebRTC, reconexão, controlador da ligação, credencial |
| Recurso novo dentro dos padrões que já existem; ajuste de prompt; correção a partir de um relatório do Diagnóstico | **Sonnet 5.5** | médio | nova tela/opção, frases do personagem, limite novo, bug com causa clara |
| Texto, documentação, troca de variável/modelo, capturas, testes de tela | **Haiku 5.5** | baixo | trocar `SANTA_MODEL`, atualizar README, novas capturas |

Regras de economia: um agente só (sem subagentes) quando o trabalho cabe numa sessão; esforço alto só quando há estado concorrente ou risco de segurança; **nunca** testar a OpenAI em laço — use o simulador e, para validar a chave e a sessão, o `npm run testar:openai` (grátis). Uma ligação real curta só no fim de uma fase que mexa na voz ou no protocolo.

## 4. Fases

| Fase | Entrega | Modelo | Esforço | Estado |
|---|---|---|---|---|
| 0–4 | v1 com NVIDIA: telas, cena de 13 camadas, personagens com foto, painel secreto, E2E, Vercel | Opus 5.5 (S, V, Q) e Sonnet 5.5 (C, T) | alto | feita |
| **5** | **v2 com a OpenAI Realtime**: ponte SDP, sessão e instruções, controlador por eventos, simulador, jornada curta, Diagnóstico novo, docs | Opus 5.5 | alto | **feita** |
| 6 | **Validação real** (o autor, no celular): Diagnóstico → Testar voz → 1 ligação de 2–3 min. Se algo falhar, mandar o relatório; a correção é com o relatório | Sonnet 5.5 | médio | próxima |
| 7 | **Ajuste fino da voz e do jeito** a partir de 2–3 ligações reais: frases de exemplo, ritmo, `speed`, `eagerness`, comparar `cedar` × `ash`/`ballad`; talvez `gpt-realtime-2.1` só para o Papai Noel | Sonnet 5.5 | médio | depois da 6 |
| 8 | **Custo visível**: somar `usage` dos `response.done` e mostrar na tela de fim ("esta ligação custou ~US$ 0,12"); alerta se passar de um teto (`CALL_MAX_USD`) | Sonnet 5.5 | médio | opcional |
| 9 | **Voz própria do Papai Noel**: voz personalizada da OpenAI (`voice_…`) ou a Live API (`gpt-live-1.1`, vozes desenhadas por prompt). Exige estudar as regras do canal de dados da Live | Opus 5.5 | alto | opcional |
| 10 | **Capturas e README** da jornada nova (com o simulador) | Haiku 5.5 | baixo | opcional |
| **11** | **Papai Noel realista**: segundo personagem, foto viva (MediaPipe + malha WebGL), retrato por IA (`/api/retrato`), "dar vida" a qualquer foto, importação de avatar 3D do LAM, bancadas em `tests/harness/` | Opus 5.5 (motor, integração) e Sonnet 5.5 (servidor, telas, 3D, E2E) | alto/médio | **feita** |
| 12 | **Validação do realista no celular**: retrato real com a chave, 1 ligação; conferir fps da foto viva em aparelho fraco; testar um `.zip` do LAM | Sonnet 5.5 | médio | próxima |
| 13 | **Foto viva 2**: visemas pelo áudio (formas de boca além de abrir/fechar), olhar que acompanha, dentes de verdade a partir de um retrato de boca aberta | Opus 5.5 | alto | opcional |
| — | Troca de modelo antes de datas de desligamento (`docs/VOZ.md`) | Haiku 5.5 | baixo | quando a OpenAI avisar |

**Pronto quando** (toda fase): `npm run typecheck`, `npm test`, `npm run build` e `npm run test:e2e` verdes; docs atualizadas; commit, push, PR e merge no `main`.

## 5. Mapa do código (para quem for mexer)

| Área | Arquivos | Testes |
|---|---|---|
| Servidor | `src/app/api/{sessao,codigo,voz-teste,resumo,retrato}/route.ts`, `src/lib/server/{env,session,prompts,openai,retrato,http,auth,ratelimit,schemas}.ts` | `tests/unit/server-*.test.ts` |
| Voz no navegador | `src/lib/call/{controller,protocol,webrtc,audio-out,link,mock-link,diag,index,sounds,wakelock}.ts` | `tests/unit/call-controller.test.ts` |
| Cena | `src/lib/scene/**` (foto viva em `vivo/`, avatar 3D em `avatar3d`), `src/lib/rosto/**`, `src/components/scene/**` | `tests/unit/scene-*.test.ts`; bancadas `tests/harness/{vivo,avatar3d}` |
| Telas | `src/components/**`, `src/lib/{settings,vozes,presets,fotos,format}.ts`, `src/app/globals.css` | `tests/unit/ui-*.test.ts` |
| Ponta a ponta | `playwright.config.ts`, `tests/e2e/**` | 20 testes (4 do Papai Noel realista em `realista.spec.ts`), simulador + microfone falso |

Regras de sempre: chaves nunca impressas, registradas ou commitadas; textos, comentários e mensagens em português do Brasil; nada de `window` no topo de módulos; `try/catch` em APIs do navegador; os `data-testid` são contrato com os E2E (mudou um, ajuste o teste).
