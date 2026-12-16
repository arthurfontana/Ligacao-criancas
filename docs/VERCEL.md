# Passo a passo: publicar na Vercel e instalar no celular

Tempo estimado: 10 minutos. Você só precisa do navegador.

## 1. Criar o projeto

1. Abra <https://vercel.com/new> (entre com a mesma conta do Business Result).
2. Em **Import Git Repository**, escolha **`arthurfontana/Ligacao-criancas`**.
   - Se ele não aparecer: **Adjust GitHub App Permissions** → dê acesso a esse repositório → volte.
3. **Framework Preset**: Next.js (vem sozinho). Não mude Build Command, Output Directory nem Root Directory.
4. **Ainda não clique em Deploy**: abra **Environment Variables** (passo 2).

## 2. Colar as variáveis

Abra numa outra aba o projeto **Business Result** na Vercel → **Settings** → **Environment Variables**. Copie os valores de lá para cá:

| Nome (exatamente assim) | Valor | De onde |
|---|---|---|
| `NVIDIA_API_KEY` | a chave da NVIDIA | **copie do Business Result** (se estiver marcada como *Sensitive* e não der para ver, gere outra em <https://build.nvidia.com> → seu perfil → **API Keys**) |
| `APP_ACCESS_CODE` | um código só seu, por exemplo 6 letras/números | **novo** (é o que você digita uma vez no celular). Se preferir usar a senha do Business Result, deixe este vazio e cadastre `APP_PASSWORD` |
| `APP_PASSWORD` | a senha do Business Result | opcional: **copie do Business Result** (só é usada se `APP_ACCESS_CODE` estiver vazio) |
| `AUTH_SECRET` | o mesmo do Business Result | opcional: **copie do Business Result** (se não tiver, o app deriva um da chave) |
| `CALL_MAX_MINUTES` | `10` | novo |
| `SANTA_VOICE` | `PT-BR.Diego` | novo |

Marque **Production** e **Preview** em todas.

**Não copie** do Business Result: `NVIDIA_ASR_FUNCTION_ID`, `NVIDIA_TTS_FUNCTION_ID` (lá apontam para o reconhecimento em inglês), `STORAGE_*` e `PROGRESS_STORE` (este app não guarda nada). Nunca cadastre `LIVE_MOCK` na Vercel.

## 3. Publicar

1. Clique em **Deploy** e espere terminar (2 a 3 minutos).
2. Anote o endereço, algo como `https://ligacao-criancas.vercel.app`.
3. Se você mudar uma variável depois, ela só vale num **novo deploy**: **Deployments** → no último → **⋯** → **Redeploy**.

## 4. Proteger as prévias

**Settings** → **Deployment Protection** → **Vercel Authentication**: deixe em **Standard Protection** (as versões de prévia ficam só para você; a de produção continua aberta, protegida pelo código de acesso).

## 5. Instalar no Android (Chrome)

1. No celular, abra o endereço no **Chrome**.
2. Menu **⋮** → **Instalar app** (ou **Adicionar à tela inicial**) → **Instalar**. O ícone do Papai Noel aparece na tela inicial e abre em tela cheia.
3. No iPhone: abra no **Safari** → **Compartilhar** → **Adicionar à Tela de Início**.

## 6. Primeira vez no celular (área dos pais)

1. Digite o **código de acesso** e toque em **Verificar** (fica salvo no aparelho).
2. Toque em **Liberar microfone** e aceite (assim a criança não vê o pedido do navegador).
3. Escolha a voz (**Diego** é a masculina em português), ajuste o **Tom da voz** e toque em **Testar voz**.
4. Toque em **Diagnóstico: testar tudo** → **Rodar todos os testes**. Se algo der **FALHA**, toque em **Copiar relatório** e me mande.
5. Preencha o nome, a idade, a família e a missão → **Iniciar ligação** → entregue o celular quando tocar.

Durante a ligação, **segure por 1,5 s** os três pontinhos do canto de cima para abrir o painel secreto (transcrição ao vivo e instruções para o Papai Noel).

## Se algo der errado

| Sintoma | O que fazer |
|---|---|
| "Configuração incompleta" | falta `NVIDIA_API_KEY` ou o código (`APP_ACCESS_CODE`/`APP_PASSWORD`). Cadastre e faça **Redeploy**. |
| "Código de acesso incorreto" | confira o código; ele diferencia maiúsculas e minúsculas. |
| A voz soa como a do celular | a voz da NVIDIA falhou e o app usou a do aparelho. Rode o Diagnóstico; veja em **Logs** da Vercel as linhas `[turno]`/`[riva]`. |
| O Papai Noel demora | normal: 1 a 3 s por resposta. Se passar de 6 s, rode o Diagnóstico e mande o relatório. |
| Ele se interrompe sozinho | eco do alto-falante: desligue **Interromper quando a criança fala** ou baixe um pouco o volume. |
