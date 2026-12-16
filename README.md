# Ligação do Papai Noel

Videochamada de mentirinha, para celular, em que a criança **conversa por voz com o Papai Noel** (ou com outro personagem que os pais criam com uma foto), sem precisar tocar na tela depois de atender. Os pais preparam a ligação (nome, família, missão secreta), entregam o celular e acompanham tudo por um painel secreto.

- **Papai Noel ilustrado e animado**, com a boca seguindo o volume real da voz, piscando, respirando, pensando e acenando (13 camadas, 60 fps).
- **Conversa contínua**: o app percebe quando a criança para de falar, o Papai Noel responde em voz de vovô em português e a criança pode interromper a qualquer momento.
- **Missão secreta** (descobrir o presente, comer direitinho, dormir na hora…) e **instruções secretas** durante a ligação.
- **Outros personagens**: uma foto estática de fundo, um nome, "quem é" e o jeito de falar (vovó, super-herói, fada do dente…).
- **Instalável** no Android (Chrome) e no iPhone (Safari), em tela cheia.
- Reaproveita a chave da NVIDIA e a lógica de conversa ao vivo do app **Business Result** (veja `docs/passo-zero.md`).

Publicar na Vercel: **[`docs/VERCEL.md`](docs/VERCEL.md)** (passo a passo).

| Área dos pais | Chamada recebida | Papai Noel falando | Painel secreto | Fim da ligação |
|---|---|---|---|---|
| ![Área dos pais](docs/capturas/01-area-dos-pais.png) | ![Chamada recebida](docs/capturas/03-chamada-recebida.png) | ![Papai Noel falando](docs/capturas/04-chamada-papai-noel-falando.png) | ![Painel secreto](docs/capturas/05-painel-secreto.png) | ![Fim com resumo](docs/capturas/06-fim-com-resumo.png) |

Mais capturas (diagnóstico, personagem com foto, editor) em [`docs/capturas/`](docs/capturas/). Foram tiradas com o simulador (`LIVE_MOCK=1`), então as falas são de mentirinha.

## Como funciona

```
Celular                                        Vercel (servidor)                 NVIDIA (mesma chave do Business Result)
detector de fala (VAD Silero) ── fala (WAV) ─► /api/turno ─► transcrição Parakeet (pt-BR)
toca a voz frase a frase      ◄─ texto + voz ─┘            ─► resposta Nemotron (em fluxo)
boca segue o volume da voz                                 ─► voz Magpie (PT-BR.Diego)
```

1. **Iniciar ligação** (área dos pais): o app valida o código de acesso em `/api/sessao`, recebe uma **credencial temporária** só para esta ligação, abre o microfone e já pede a saudação do Papai Noel **enquanto o telefone toca**.
2. **Atender**: a saudação toca na hora, com o nome da criança. Daí em diante a conversa segue sozinha: cada fala da criança vai para `/api/turno`, que transcreve, responde e devolve a voz **frase a frase** (a primeira frase começa a tocar enquanto o resto ainda está sendo escrito).
3. **Interromper**: se a criança fala por mais de ~0,35 s enquanto o Papai Noel fala, ele para e escuta.
4. **Fim**: o Papai Noel se despede sozinho quando a missão termina (ou perto do tempo máximo), acena e encerra. A tela final mostra a duração, os pedidos anotados e um **resumo para os pais**.

A chave da NVIDIA **nunca** vai para o celular. As regras do personagem (público infantil: nunca assustar, não pedir dados pessoais, pedir para chamar os pais se algo preocupante aparecer…) ficam só no servidor; o que os pais escrevem entra como dado, delimitado, dentro dessas regras. Nada da conversa fica guardado no servidor, e os logs não levam o conteúdo.

## Rodar no PC

```bash
npm install
cp .env.example .env.local     # no Windows: copy .env.example .env.local
npm run dev                    # http://localhost:3000
```

**Sem a chave da NVIDIA**, use o provedor simulado (frases prontas e uma "voz" sintética), pondo no `.env.local`:

```
LIVE_MOCK=1
APP_ACCESS_CODE=teste123
```

**Com a chave**, preencha `NVIDIA_API_KEY` e `APP_ACCESS_CODE` no `.env.local`. Para conferir a transcrição e a voz em português direto pelo terminal (lê a chave do `.env.local` sem mostrá-la):

```bash
npx tsx --conditions=react-server scripts/testar-voz.mts
```

O microfone só funciona em `localhost` ou em `https`. Para testar no celular pela rede de casa, use a prévia da Vercel.

## Variáveis de ambiente

| Variável | Obrigatória | Para quê |
|---|---|---|
| `NVIDIA_API_KEY` | **sim** | chave da NVIDIA (build.nvidia.com). **Copie do Business Result.** Só no servidor. |
| `APP_ACCESS_CODE` | sim* | código que os pais digitam uma vez no celular; impede que o link público gaste a chave |
| `APP_PASSWORD` | * | senha do Business Result; vira o código de acesso se `APP_ACCESS_CODE` estiver vazio |
| `AUTH_SECRET` | não | assina a credencial temporária de cada ligação. Pode ser a do Business Result; se vazio, é derivado da chave |
| `CALL_MAX_MINUTES` | não | duração máxima da ligação (padrão `10`). Um minuto antes, o Papai Noel se despede sozinho |
| `SANTA_VOICE` | não | voz padrão (padrão `PT-BR.Diego`, a masculina em português) |
| `SANTA_MODEL` | não | modelo de texto (padrão: `NVIDIA_LIVE_MODEL` ou `nvidia/nemotron-3.5-lightning-30b-a3b`). Aceita lista separada por vírgula |
| `NVIDIA_LIVE_MODEL`, `NVIDIA_MODEL` | não | os mesmos do Business Result (podem ser copiados) |
| `NVIDIA_ASR_FUNCTION_ID`, `NVIDIA_TTS_FUNCTION_ID` | não | **não copie do Business Result** (lá a transcrição é em inglês). Vazios = Parakeet multilíngue (`pt-BR`) e Magpie multilíngue. Se vier o id do transcritor em inglês, o app o ignora |
| `NVIDIA_BASE_URL` | não | só para um simulador local da API de texto |
| `LIVE_MOCK` | não | `1` = provedor simulado, para testes. **Nunca na Vercel** (é ignorado em produção) |

\* É preciso um dos dois: `APP_ACCESS_CODE` ou `APP_PASSWORD`.

As variáveis de Redis do Business Result (`STORAGE_*`, `PROGRESS_STORE`) não são usadas: este app não guarda nada no servidor.

## Usar no celular

1. Instale: no Chrome do Android, menu **⋮ → Instalar app**; no iPhone, Safari → **Compartilhar → Adicionar à Tela de Início**.
2. Área dos pais: digite o **código de acesso** (fica salvo), toque em **Liberar microfone** (para a criança não ver o pedido do navegador), escolha a voz e o **tom** e toque em **Testar voz**.
3. Preencha nome, idade, família, "coisas que o Papai Noel sabe" e a **missão** (os atalhos ajudam).
4. **Iniciar ligação** → o celular toca → entregue para a criança atender.
5. Durante a ligação, **segure 1,5 s os três pontinhos** do canto para abrir o painel secreto: transcrição ao vivo, **Papai Noel fala disso agora**, **Usar na próxima resposta**, **Pedir para se despedir**, **Digitar pela criança** e **Encerrar agora**.
6. No iPhone, tire o aparelho do modo silencioso.

### Personagens com foto

Na área dos pais, **Novo personagem**: escolha uma foto (ela é reduzida e fica **só neste aparelho**), dê um nome, escreva quem é ("a vovó Lúcia, que mora em Curitiba e faz bolo de fubá"), o jeito de falar e de onde fala ("Casa da vovó"), e escolha a voz e o tom. Na ligação, a foto fica parada ao fundo e brilha de leve quando o personagem fala. Ao servidor vão só o nome e os textos, nunca a foto.

### Voz

A voz é o **Magpie TTS** da NVIDIA em português. `PT-BR.Diego` é a masculina; o app a toca um pouco mais devagar (**tom 0,88**), o que também a deixa mais grave, com jeito de vovô. Ajuste em **Tom da voz**. As vozes `EN-US.*` falam português com sotaque americano. Se a voz da NVIDIA falhar, o app usa a voz do próprio celular (o Diagnóstico mostra qual está em uso).

### Diagnóstico

**Diagnóstico: testar tudo** roda cada peça neste aparelho: suporte do navegador, microfone (volume), código de acesso, sessão, conexão com a NVIDIA (tempo até a primeira frase e o primeiro áudio), áudio de saída e volume medido pelo `AnalyserNode`, transcrição de uma fala sua, desenho (13 camadas), fluidez (fps) e o sino. **Copiar relatório** gera um texto para mandar se algo der errado.

## Testes

| Comando | O que faz |
|---|---|
| `npm test` | testes unitários (instruções do personagem, código de acesso e credencial, texto e frases, rotas com o provedor simulado, fila de turnos, controlador da ligação, cronômetro, enquadramento, boca pelo volume, configurações) |
| `npm run typecheck` | TypeScript |
| `npm run build` | build de produção |
| `npm run test:e2e` | Playwright (Chromium) com o provedor simulado e uma fala de criança gravada no lugar do microfone: os 10 cenários do SPEC (atender e saudação com o nome, conversa sem toques, interrupção, instruções dos pais, tempo máximo, código errado, provedor fora e microfone negado, desligar, desenho a 60 fps, sem erros no console). Rode `npm run build` antes |

O GitHub Actions (`.github/workflows/ci.yml`) roda tudo isso em cada push e pull request.

## Estrutura

| Pasta | O quê |
|---|---|
| `src/app/api/` | rotas: `sessao`, `turno`, `vozes`, `voz-teste`, `resumo` |
| `src/lib/server/` | NVIDIA (gRPC do Riva para transcrição e voz, HTTP em fluxo para o texto), instruções do personagem, credencial, limites, provedor simulado |
| `src/lib/call/` | voz no navegador: microfone + VAD, reprodução com `AnalyserNode`, interrupção, fila de turnos, saudação no toque, reconexão, tempo máximo, diagnóstico |
| `src/lib/scene/`, `src/components/scene/` | o Papai Noel em camadas e a cena de foto |
| `src/components/` | telas: área dos pais, editor de personagem, toque, chamada, painel secreto, fim, diagnóstico |
| `src/lib/types.ts`, `src/lib/vozes.ts` | contratos entre servidor e navegador |
| `proto/` | `.proto` do NVIDIA Riva (copiados do Business Result) |
| `referencia/` | a versão antiga (página única que exigia um toque a cada fala) |
| `docs/` | Passo zero, plano em etapas, passo a passo da Vercel, capturas |

## Limites e cuidados

- **Espera**: entre 1 e 3 s entre a criança parar de falar e o Papai Noel começar a responder (transcrição + primeira frase + primeira voz). O Papai Noel faz a pose de "pensando" enquanto isso.
- **Eco**: em volume muito alto, o alto-falante pode "interromper" o Papai Noel. Se acontecer, desligue **Interromper quando a criança fala** ou baixe um pouco o volume.
- **Primeira ligação**: o detector de fala baixa ~17 MB uma vez (depois fica guardado no aparelho).
- **Privacidade**: o áudio e o texto passam pela API gratuita da NVIDIA, que registra o que recebe para melhorar os modelos. O app não guarda nada no servidor. Não use dados sensíveis na missão.
- **Limites de uso**: 20 ligações por hora por endereço de internet e um tempo máximo por ligação, para não gastar a cota gratuita.
