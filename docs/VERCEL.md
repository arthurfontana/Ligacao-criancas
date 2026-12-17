# Passo a passo: publicar na Vercel e instalar no celular

Tempo estimado: 10 minutos. Você só precisa do navegador.

## 1. Criar o projeto (se ainda não existe)

1. Abra <https://vercel.com/new>.
2. Em **Import Git Repository**, escolha **`arthurfontana/Ligacao-criancas`**.
   - Se ele não aparecer: **Adjust GitHub App Permissions** → dê acesso a esse repositório → volte.
3. **Framework Preset**: Next.js (vem sozinho). Não mude Build Command, Output Directory nem Root Directory.

Se o projeto já existe (da versão com a NVIDIA), só ajuste as variáveis do passo 2 e faça **Redeploy**.

## 2. Variáveis de ambiente

**Settings** → **Environment Variables**:

| Nome (exatamente assim) | Valor | Obrigatória |
|---|---|---|
| `GPT_API_KEY` | a chave da OpenAI (<https://platform.openai.com/api-keys>) | **sim** |
| `APP_ACCESS_CODE` | um código só seu, por exemplo 6 letras/números (é o que você digita uma vez no celular) | **sim** (ou `APP_PASSWORD`) |
| `CALL_MAX_MINUTES` | `10` | não |
| `SANTA_VOICE` | `cedar` | não |
| `AUTH_SECRET` | qualquer texto longo e aleatório | não (vazio = derivado da chave) |

Marque **Production** e **Preview** em todas. Os outros ajustes (`SANTA_MODEL`, `SANTA_REASONING`, `OPENAI_TRANSCRIBE_MODEL`, `OPENAI_SUMMARY_MODEL`) estão no `.env.example`; os padrões já são os recomendados.

**Pode apagar** as variáveis da versão antiga: `NVIDIA_API_KEY`, `NVIDIA_*`, e `SANTA_VOICE=PT-BR.Diego` (se ficar, o app ignora e usa `cedar`). Nunca cadastre `LIVE_MOCK` na Vercel.

## 3. Publicar

1. **Deploy** (ou, se o projeto já existia: **Deployments** → no último → **⋯** → **Redeploy**). Variável nova só vale num deploy novo.
2. Anote o endereço, algo como `https://ligacao-criancas.vercel.app`.

## 4. Proteger as prévias

**Settings** → **Deployment Protection** → **Vercel Authentication**: deixe em **Standard Protection** (as prévias ficam só para você; a produção continua aberta, protegida pelo código de acesso).

## 5. Instalar no celular

- **Android (Chrome)**: abra o endereço → menu **⋮** → **Instalar app**.
- **iPhone (Safari)**: abra o endereço → **Compartilhar** → **Adicionar à Tela de Início**.

## 6. Primeira vez (área dos pais)

1. Digite o **código de acesso** e toque em **Verificar** (não gasta créditos; fica salvo no aparelho).
2. Abra **Voz e ajustes** → **Testar voz**: o Papai Noel diz uma frase curta (uma fração de centavo).
3. Preencha o nome e a idade, escolha uma missão → **Ligar agora** → aceite o pedido do microfone → entregue o celular quando tocar.

Se algo falhar: **Diagnóstico** (no rodapé) → **Rodar todos os testes** → **Copiar relatório** e me mande.

## Se algo der errado

| Sintoma | O que fazer |
|---|---|
| "Configuração incompleta" | falta `GPT_API_KEY` ou o código (`APP_ACCESS_CODE`/`APP_PASSWORD`). Cadastre e faça **Redeploy**. |
| "A chave da OpenAI foi recusada" | a chave está errada ou foi revogada: gere outra e faça **Redeploy**. |
| "limite de uso ou falta de créditos" | confira o saldo e os limites em <https://platform.openai.com/settings/organization/billing>. |
| "A OpenAI recusou a configuração" | rode o Diagnóstico e mande o relatório; em **Logs** da Vercel aparece a linha `[sessao] OpenAI 400: …` com o campo recusado. |
| "O microfone está bloqueado" | no cadeado ao lado do endereço → Microfone → Permitir. |
| Ele se interrompe sozinho | eco do alto-falante: em **Voz e ajustes**, desligue **A criança pode interromper falando** ou baixe um pouco o volume. |
| Ele responde antes de a criança terminar | em **Voz e ajustes**, deixe **Bem paciente (criança pequena)**. |
