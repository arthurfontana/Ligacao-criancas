# A voz do Papai Noel (OpenAI Realtime, português do Brasil)

Como o app chega na melhor voz de vovô em PT-BR com o `gpt-realtime-2.1-mini`, e o que dá para ajustar.

## O que está configurado

| Peça | Valor | Por quê |
|---|---|---|
| Modelo | `gpt-realtime-2.1-mini` | voz nativa (fala direto, sem texto → TTS), baixa latência, ~3× mais barato que o `gpt-realtime-2.1`. Aceita raciocínio |
| Voz | `cedar` | uma das duas que a OpenAI recomenda pela qualidade (`cedar` e `marin`); masculina, grave e calorosa |
| Velocidade | `0,95` (`audio.output.speed`) | um respiro a mais. É ajuste **depois** de gerar a voz (não muda o tom); o "devagar de vovô" vem das instruções |
| Raciocínio | `low` (`reasoning.effort`) | recomendado pela OpenAI para agentes de voz: segue melhor as regras sem atrasar a resposta |
| Detecção de fala | `semantic_vad`, `eagerness: low` ("Bem paciente") | espera mais quando a frase parece incompleta (até ~8 s): criança pequena para no meio da frase |
| Interrupção | `interrupt_response: true` | a criança fala e ele para; a parte não ouvida fica marcada (cinza) no painel |
| Ruído | `noise_reduction: far_field` | celular no viva-voz, longe da boca |
| Transcrição | `gpt-transcribe`, `languages: ["pt"]`, `keywords: [nome da criança, "o Papai Noel"]` | só para o painel e o resumo (o modelo de voz ouve o áudio direto) |

## O que faz a voz soar como Papai Noel (instruções)

As instruções (`src/lib/server/prompts.ts`) seguem o guia de prompts da Realtime API da OpenAI: seções curtas e rotuladas.

- **Voz**: "senhor de idade: grave, calorosa e aveludada, com um sorriso na voz"; risada "Ho, ho, ho!" da barriga, só na saudação e de vez em quando.
- **Ritmo**: "devagar e com calma, com pequenas pausas, como quem conta uma história perto da lareira".
- **Idioma e sotaque**: "só português do Brasil, com sotaque brasileiro natural; nunca sotaque de Portugal nem troca de idioma". (Sem essa trava, os modelos às vezes escorregam para PT-PT ou inglês.)
- **Pronúncia**: "Ho, ho, ho" com H aspirado, **"Rô, rô, rô"** (sem isso sai "ô, ô, ô").
- **Variedade**: não repetir bordões; frases de exemplo para inspirar, não para copiar.
- **Tamanho e vez de falar**: 1 ou 2 frases curtas (até ~25 palavras), no máximo uma pergunta, sempre no fim; depois de perguntar ele **para e espera** (o silêncio é a criança pensando). A saudação é só "Ho, ho, ho! Olá, Lucas! Tudo bem com você?".
- **Áudio pouco claro**: pedir para repetir com carinho (crianças falam baixo e trocam palavras).

## Ajustar sem mexer no código

- **Na área dos pais → Voz e ajustes**: voz, velocidade (0,8 a 1,2), paciência e interrupção. **Testar voz** abre uma sessão curtíssima que só diz uma frase fixa (custa uma fração de centavo).
- **Na Vercel**: `SANTA_VOICE` (voz padrão), `SANTA_MODEL` (ex.: `gpt-realtime-2.1` para a versão maior), `SANTA_REASONING` (`minimal` deixa mais rápido; `off` não manda o campo).

Alternativas: `ash` e `ballad` (masculinas) para o Papai Noel; `marin` e `coral` para vovós e fadas.
A voz **não pode mudar** depois que o personagem falou pela primeira vez na ligação (regra da OpenAI).

## Voz personalizada (futuro)

A OpenAI aceita vozes personalizadas (`{"id": "voice_..."}`) para contas habilitadas. O app já aceita esse id em `SANTA_VOICE` ou no seletor de voz (ele aparece como "Voz personalizada"). Prompt de voz desenhado ("voice design") existe só na Live API (`gpt-live-1.1`), que tem outras regras para o canal de dados: ver a fase 9 do `docs/PLANO.md`.

## Custos (estimativa, confira no painel da OpenAI)

Preços do `gpt-realtime-2.1-mini` (por milhão de tokens): áudio US$ 10 entrada / US$ 0,30 em cache / US$ 20 saída; texto US$ 0,60 / US$ 0,06 / US$ 2,40.
Uma ligação de 10 minutos deve ficar entre **alguns centavos e ~US$ 0,30**, conforme quanto o personagem fala (a fala dele é o que mais pesa). Depois da primeira ligação de verdade, confira em <https://platform.openai.com/usage> e ajuste `CALL_MAX_MINUTES` se precisar.

## Datas de desligamento de modelos (para não ser pego de surpresa)

| Modelo | Desliga em |
|---|---|
| `gpt-realtime`, `gpt-realtime-mini` (1ª geração) | 20/01/2027 |
| `whisper-1`, `gpt-4o-*-transcribe` | 26/02/2027 |
| `gpt-realtime-2` | 01/06/2027 |

O app usa `gpt-realtime-2.1-mini` e `gpt-transcribe`, fora dessa lista. Trocar de modelo é só mudar `SANTA_MODEL` / `OPENAI_TRANSCRIBE_MODEL` na Vercel.
