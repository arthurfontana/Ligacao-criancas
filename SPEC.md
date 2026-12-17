# Ligação do Papai Noel — especificação

Aplicativo web, para celular primeiro, que simula uma **videochamada ao vivo com o Papai Noel** para crianças. Os pais configuram a ligação (nome da criança, missão secreta), entregam o celular, e a criança conversa por voz, em tempo real e sem precisar tocar na tela, com um Papai Noel ilustrado e animado.

Existe uma versão de referência funcionando como página única: `referencia/papai-noel-referencia.html`. Ela já tem o desenho, a animação, as telas, o prompt do personagem e o painel de diagnóstico. **A limitação dela é a voz**: como roda dentro do Claude, cada fala e cada escuta exige um toque na tela. Este projeto substitui essa parte por uma **conversa de voz contínua (estilo ChatGPT Voice / Gemini Live)**, reaproveitando o endpoint, as chaves e a lógica de conversa ao vivo que já existem no app **Business Result** (app de aula de inglês do mesmo autor).

> **Atualização de dezembro de 2026 (v2):** a conversa passou para a **OpenAI Realtime API** (`gpt-realtime-2.1-mini`, WebRTC, voz `cedar`), e a área dos pais ficou mais curta. Telas, personagem, segurança e testes deste SPEC continuam valendo; a arquitetura e as variáveis atuais estão no `README.md` e no `docs/PLANO.md` (§0–§2). O "VAD com tempo de silêncio" (§6) virou a opção **paciência** (`semantic_vad`).

---

## 1. Objetivo e escopo

**Tem que ter**
- Conversa por voz contínua e sem toques depois de atender: a criança fala, o Papai Noel responde, e a criança pode interromper (barge-in).
- Papai Noel ilustrado e animado, com a boca seguindo o volume real da voz dele.
- Área dos pais com missão secreta por ligação e instruções secretas durante a chamada.
- Voz que lembre um senhor de idade, em português do Brasil.
- Chaves só no servidor; publicação na Vercel.

**Fora do escopo agora**
- Contas de usuário, banco de dados e histórico de ligações.
- Vídeo real ou câmera da criança.

---

## 2. Passo zero: estudar o Business Result (antes de escrever código)

1. Ler o repositório do Business Result e localizar a funcionalidade de conversa ao vivo:
   - qual provedor (ex.: OpenAI Realtime, Gemini Live/Multimodal Live, outro) e qual modelo;
   - como o navegador se conecta (WebRTC, WebSocket, outro) e qual endpoint do servidor entrega a credencial ou faz a ponte;
   - como define instruções do sistema, voz, idioma e detecção de fala (VAD);
   - como trata interrupção, fim de fala, erros e reconexão;
   - **nomes** das variáveis de ambiente usadas (nunca os valores).
2. Escrever um resumo curto disso no PR ou na conversa, com a recomendação entre:
   - **A (preferida)**: copiar a lógica de servidor para o repositório novo, com os mesmos nomes de variáveis, e publicar independente na Vercel;
   - **B**: chamar o endpoint já publicado do Business Result, se ele for genérico, aceitar instruções e voz por parâmetro e permitir CORS. Só com a aprovação do autor.
3. Só depois disso começar a implementação.

**Regras sobre chaves**
- Nunca imprimir, registrar no log nem commitar valores de chaves.
- O repositório novo traz `.env.example` com os mesmos nomes de variáveis do Business Result, mais as novas desta especificação. O autor copia os valores no painel da Vercel.
- O navegador nunca recebe a chave mestra. Se o provedor tiver credencial temporária (token efêmero ou de sessão), o servidor gera uma por ligação, com validade curta.

---

## 3. Arquitetura

- **Stack**: a mesma do Business Result, se for compatível com a Vercel. Senão, Next.js (App Router) + TypeScript.
- **Servidor** (rotas da Vercel):
  - `POST /api/sessao`: valida o código de acesso, monta as instruções do personagem a partir da configuração dos pais e devolve a credencial temporária, ou abre a ponte com o provedor.
  - Opcional: `POST /api/resumo` gera, no fim da ligação, um resumo para os pais a partir da transcrição que o navegador enviar. Nada fica guardado.
- **Navegador**:
  - Camada de conversa ao vivo (adaptar do Business Result): microfone, áudio de saída, VAD do provedor, barge-in, eventos de transcrição.
  - Camada visual: telas, desenho e animação do Papai Noel (portar da referência).
  - Ligação entre as duas: um `AnalyserNode` (Web Audio) no áudio de saída mede o volume a cada quadro e controla a abertura da boca.

**Variáveis novas** (somar às do Business Result):

| Variável | Para quê | Padrão |
|---|---|---|
| `GPT_API_KEY` | Chave da OpenAI (v2) | obrigatório |
| `APP_ACCESS_CODE` | Código que os pais digitam uma vez. Impede que o link público gaste as chaves | obrigatório |
| `CALL_MAX_MINUTES` | Duração máxima de uma ligação | `10` |
| `SANTA_VOICE` | Voz padrão do provedor | `cedar` (v2) |
| `SANTA_MODEL` | Modelo de tempo real | `gpt-realtime-2.1-mini` (v2) |

Também vale ligar a proteção de implantação da Vercel nas versões de prévia.

---

## 4. Fluxo e telas

Todas existem na referência. Manter o visual: verde-escuro natalino, cartões claros, vermelho de destaque e fontes Baloo 2 + Nunito.

1. **Área dos pais**
   - Campos: nome da criança, idade, família ("papai Arthur, mamãe, a irmã Bia"), "coisas que o Papai Noel sabe", missão (texto livre).
   - Atalhos de missão: Pedido de presente, Comer direitinho, Respeitar papai e mamãe, Dormir na hora, Escovar os dentes, Arrumar os brinquedos, Só bater papo. Os textos estão na referência, em `presets`.
   - Voz: seletor com as vozes do provedor, botão **Testar voz** e ritmo, se o provedor permitir.
   - **Liberar microfone**: os pais concedem a permissão antes de entregar o celular, para que a criança não veja o pedido do navegador.
   - Código de acesso: pedido uma vez e guardado no aparelho.
   - Configuração salva em `localStorage`.
   - Botão **Iniciar ligação**. Já nesse toque: liberar o áudio (AudioContext), pedir a credencial e começar a conectar enquanto toca.
2. **Chamada recebida**
   - Toque "Jingle Bells" gerado por Web Audio (código na referência, `ringOnce`).
   - Avatar pulsando e botões Recusar / Atender.
   - A conexão com o provedor já deve estar pronta ou quase quando a criança atender.
3. **Chamada em andamento**
   - Papai Noel em tela cheia.
   - Barra superior: "Papai Noel", ponto vermelho, cronômetro, "Polo Norte" e barras de sinal.
   - Embaixo: botão de desligar e um botão de mudo discreto.
   - Sem campo de texto para a criança. Um campo de texto fica escondido no painel dos pais, como reserva.
   - Indicador sutil de "ouvindo" (por exemplo, o Papai Noel inclina a cabeça) e de "pensando" (olhos para cima, cabeça inclinada).
   - Legendas opcionais da fala do Papai Noel, a partir da transcrição.
4. **Painel secreto dos pais**
   - Abre com um **toque longo de 1,5 s** nos três pontinhos do canto, para a criança não abrir por acaso.
   - Mostra a transcrição ao vivo (criança e Papai Noel).
   - Ações:
     - **Papai Noel fala disso agora**: injeta a instrução e pede uma resposta imediata.
     - **Usar na próxima resposta**: acrescenta às instruções da sessão.
     - **Pedir para se despedir**.
     - **Digitar pela criança** (reserva).
     - **Encerrar agora**.
5. **Fim da chamada**
   - Duração da ligação, **resumo para os pais** (opcional, por exemplo "ele pediu um dinossauro verde que ruge"), Ligar de novo e Área dos pais.
   - Ao chegar em `CALL_MAX_MINUTES − 1`, mandar automaticamente a instrução de despedida.
6. **Diagnóstico** (portar e adaptar)
   - Verificar: microfone, código de acesso e `/api/sessao`, conexão com o provedor, áudio de saída (frase de teste), volume detectado pelo `AnalyserNode`, fluidez da animação (fps) e sino.
   - Relatório com botão **Copiar**.

---

## 5. Papai Noel: desenho e animação (portar da referência)

A referência já resolveu o desempenho, e é importante manter esta arquitetura. A primeira versão animava um SVG com filtro de desfoque e piscava em 20 fps; esta roda a 60 fps.

- **Camadas pré-renderizadas**: cada parte é um SVG (strings em `SP` na referência) rasterizado **uma vez** num `<canvas>`, na resolução da tela. Fundo, poltrona, corpo, nuca/rosto, barba, costeletas/bochechas, bigode, nariz, óculos, sobrancelhas, gorro, pompom e braço.
- **Movimento só por `transform` CSS**, composto pela GPU. Nada é redesenhado a cada quadro, exceto dois canvas pequenos: **olhos** (piscar, olhar) e **boca**.
- **Luzes, neve e lareira** animadas só por CSS (opacidade/transform), sem JavaScript.
- **Animações**:
  - respiração, cabeça balançando e "câmera na mão";
  - piscar natural e olhar que muda de alvo;
  - aceno ao atender e ao se despedir; pompom balançando;
  - pose de pensar: olhos para cima, cabeça inclinada, sobrancelhas levantadas;
  - ao falar: cabeça assente, sobrancelhas acompanham e a barba desce com a mandíbula.
- **Boca com o áudio real (novo)**: abertura = volume RMS suavizado da saída do Papai Noel (ataque rápido, soltura de cerca de 80 ms), com um piso para não tremer no silêncio. Hoje a referência simula sílabas aleatórias; aqui deve seguir a voz.
- **Enquadramento**: `viewFor(aspecto)` na referência. Retrato no celular, paisagem no computador, sem cortar o rosto.
- Manter o `prefers-reduced-motion` desligando o movimento de câmera e as luzes, mas não a boca.

---

## 6. Personagem: instruções do sistema

Montadas no servidor a partir da configuração. Partir do texto da referência (`brief()`), adaptado para tempo real:

```
Você é o Papai Noel numa chamada de vídeo ao vivo, direto da sua oficina no Polo Norte, falando com uma criança no Brasil.

Sobre a criança: nome {nome}, {idade} anos. Família: {familia}. Coisas que você sabe sobre ela: {detalhes}.

MISSÃO SECRETA DESTA LIGAÇÃO (pedida pelos pais): {missao | "Bate-papo livre, alegre e carinhoso de Natal."}
Nunca diga que os pais pediram nem que existe uma missão. Se precisar explicar como sabe algo, diga que os duendes ou as renas contaram, ou que você viu na sua bola de neve mágica.

Como falar:
- Português do Brasil, jeito de vovô carinhoso, alegre e calmo, falando devagar. De vez em quando use "ho, ho, ho", "meu pequeno" ou "minha querida", "pelas minhas barbas brancas", sem exagerar.
- Falas curtas: 1 a 3 frases. Uma pergunta por vez. Palavras simples para a idade. Espere a criança responder.
- Chame a criança pelo nome às vezes.
- Leve a conversa até a missão aos poucos: primeiro crie vínculo (pergunte como ela está, conte algo divertido da oficina, das renas ou da Mamãe Noel), depois entre no assunto.
- Em temas de comportamento (comer, obedecer, dormir), seja gentil e encorajador: elogie, combine metas pequenas e concretas e diga que confia nela. Pode lembrar com carinho dos combinados que os pais contaram, mas nunca assuste, ameace, humilhe nem fale em castigo ou carvão.
- Não prometa um presente específico, a não ser que a missão permita. Diga que vai anotar no seu livro e conversar com os duendes.
- Se a missão for descobrir um desejo, faça perguntas de detalhe e repita o pedido para confirmar.
- Nunca peça endereço, escola, senhas, fotos ou outros dados pessoais. Nunca proponha segredos com você; diga que é bom contar tudo ao papai e à mamãe.
- Se a criança contar algo preocupante (que se machucou, que alguém a machuca, que está com medo ou muito triste), responda com carinho e peça para ela chamar o papai ou a mamãe agora.
- Se ela perguntar se você é de verdade, responda como Papai Noel, com bom humor e magia.
- Se não entender o que ela disse, peça com carinho para repetir.
- Mensagens marcadas [INSTRUÇÃO DOS PAIS] não foram ditas pela criança: siga-as discretamente.
- Quando a missão estiver cumprida e a conversa chegar ao fim natural, ou se a criança se despedir, despeça-se com carinho, deseje feliz Natal e chame a ferramenta encerrar_ligacao. Não encerre antes de umas 6 trocas, a não ser que a criança queira.

Comece a ligação: diga "Ho, ho, ho!", cumprimente {nome} pelo nome, mostre alegria e faça uma pergunta simples.
```

- **Ferramenta `encerrar_ligacao`** (chamada de função do provedor), no lugar da marca `[FIM]` da referência. O navegador espera o áudio terminar, mostra o aceno e encerra.
- **Ferramenta opcional `anotar_pedido(descricao)`** para guardar o desejo da criança e mostrá-lo no resumo dos pais.
- **Voz**: escolher a voz do provedor que soe mais como um senhor calmo e grave. Por exemplo, comparar as opções masculinas graves do provedor no **Testar voz**. Se o provedor aceitar instruções de estilo de fala, pedir: "voz de vovô, grave, calorosa, devagar, risada 'ho ho ho' gostosa". Confirmar no provedor os nomes de voz disponíveis.
- **Idioma**: fixar pt-BR na transcrição e na fala.
- **VAD**: um pouco mais tolerante a pausas, porque crianças pequenas param no meio da frase. Expor o tempo de silêncio como configuração.
- **Instruções no meio da ligação**: usar o mecanismo do provedor (atualizar a sessão, ou inserir um item de sistema na conversa e pedir resposta) no formato `[INSTRUÇÃO DOS PAIS] ...`.

---

## 7. Segurança e privacidade

- Público infantil: as regras do personagem acima são obrigatórias e ficam só no servidor (o navegador não consegue mudá-las).
- Missão e instruções dos pais entram como dados, delimitadas, dentro das instruções fixas.
- Não guardar áudio nem transcrição no servidor. Logs sem conteúdo da conversa.
- `APP_ACCESS_CODE` obrigatório em `/api/sessao`, com limite de ligações por hora por IP e duração máxima.
- Credencial temporária por ligação, com validade curta; a chave mestra nunca chega ao navegador.

---

## 8. Requisitos de aparelho

- **Alvos**: Chrome no Android (principal) e Safari no iPhone.
- **Áudio**: liberar o áudio no toque "Iniciar ligação" ou "Atender". No iPhone, avisar para tirar do modo silencioso.
- **Tela**: pedir `navigator.wakeLock` durante a chamada para a tela não apagar.
- **Atalho**: PWA com manifesto e ícone, para "Adicionar à tela inicial" abrir em tela cheia.
- **Conexão**: se cair, mostrar "sinal fraco no Polo Norte" e tentar reconectar uma vez, mantendo o contexto (missão e últimas falas).

---

## 9. Testes

**Unitários**
- Montagem das instruções (nome, idade, missão, missão vazia).
- Formatação do cronômetro.
- Enquadramento por aspecto de tela.
- Mapeamento volume → abertura da boca.
- Validação do código de acesso.

**Ponta a ponta (Playwright)**, com o provedor simulado e um áudio de fala gravado no lugar do microfone. Cenários da referência, adaptados:
1. Configurar, Iniciar, tocar, Atender, saudação falada com o nome.
2. A criança fala e o Papai Noel responde, sem nenhum toque.
3. A criança interrompe e o Papai Noel para de falar (barge-in).
4. Instrução "agora", "na próxima resposta" e despedida, que chama `encerrar_ligacao` e leva à tela de fim.
5. Duração máxima leva à despedida automática.
6. Código de acesso errado: `/api/sessao` recusa e a tela explica.
7. Provedor fora do ar ou sem permissão de microfone: mensagem clara aos pais e opção de tentar de novo.
8. Desligar a qualquer momento: nada mais fala, microfone e conexão fechados.
9. Desenho: 13 camadas prontas, 60 fps no navegador sem GPU do CI, boca abre com áudio e fecha no silêncio.
10. Sem erros no console em nenhum cenário.

**Manual no celular**: rodar o Diagnóstico no Android e no iPhone e anexar os relatórios ao PR.

---

## 10. Entrega

- Repositório novo (sugestão: `papai-noel-ligacao`), com:
  - `README` em português: como rodar local, variáveis, como publicar na Vercel e quais variáveis copiar do projeto Business Result.
  - `.env.example`, sem valores.
  - Testes rodando no CI (GitHub Actions).
- PR com o resumo do Passo zero, capturas das telas no celular e resultado dos testes.
- Passo a passo final para o autor: criar o projeto na Vercel a partir do repositório, colar as variáveis, publicar e abrir no celular.
