# Como publicar o Supabase

Passo a passo para quem nunca usou o Supabase. Na primeira vez, publique num projeto **de teste**. Só depois de testado, repita tudo num projeto de produção.

Os nomes dos menus podem mudar um pouco com o tempo. Se algum não bater, procure pelo nome parecido no painel.

## O que você vai precisar

- Uma conta em [supabase.com](https://supabase.com) (dá para entrar com o GitHub).
- Node.js instalado. A CLI do Supabase roda com `npx supabase`, sem instalar nada além disso.
- Este repositório clonado. Os comandos abaixo são rodados **na raiz do repositório** (a pasta que contém `supabase/`).

## 1. Criar o projeto no painel

1. No painel do Supabase, crie um projeto (**New project**).
   - **Nome:** `ponto-encontro-teste` (depois, `ponto-encontro` para produção).
   - **Senha do banco:** gere uma senha forte e guarde num gerenciador de senhas. Ela é pedida no passo 3.
   - **Região:** South America (São Paulo), mais perto dos usuários.
2. Espere o projeto ficar pronto (alguns minutos).
3. Anote o **Project ref**: é o código que aparece na URL do painel (`supabase.com/dashboard/project/<ref>`) e em **Project Settings → General**.

## 2. Extensões

Não precisa fazer nada: a migration `005_extensoes.sql` liga as duas no passo 4.

- `pg_cron` — agenda o worker a cada minuto;
- `pg_net` — deixa o banco chamar as Edge Functions.

Não altere as funções do schema `extensions` em **Database → Functions** (como `grant_pg_cron_access`): são internas do Supabase e o painel recusa com `must be owner of function`.

## 3. Ligar o repositório ao projeto

```powershell
npx supabase login                          # abre o navegador para autorizar
npx supabase link --project-ref <ref>       # pede a senha do banco do passo 1
```

## 4. Aplicar as migrations

Primeiro veja o que vai ser aplicado, sem aplicar:

```powershell
npx supabase db push --dry-run
```

Devem aparecer `001_schema_inicial.sql`, `002_status_finalizei.sql`, `003_ajustes_mvp.sql`, `004_amigos_e_grupos.sql` e `005_extensoes.sql`. Se aparecer tudo certo, aplique:

```powershell
npx supabase db push
```

Para conferir, abra **Table Editor** no painel: devem existir `profiles`, `events`, `event_participants`, `event_status_log`, `event_jobs`, `push_deliveries`, `device_tokens`, `friendships`, `friend_codes`, `groups`, `group_members` e `group_invite_codes`.

Se uma migration der erro, nada daquele arquivo fica aplicado. Leia a mensagem, corrija o arquivo (ele ainda não conta como aplicado) e rode o `db push` de novo.

## 5. Configurar o login

Em **Authentication**:

- **Providers → Email:** ligado, com **Confirm email** ligado (a spec exige confirmação de e-mail).
- **Providers → Google:** ligue quando tiver o *Client ID* e o *Client Secret* criados no Google Cloud Console. Para o login nativo no app, cadastre também os Client IDs de Android e iOS.
- **Sign In / Providers → Allow manual linking:** ligado (para "Conectar Google" e "Definir senha" em Configurações).
- **URL Configuration:** quando o app existir, cadastre o esquema de deep link do app nas URLs de redirecionamento.

O arquivo `supabase/config.jsonc` vale para rodar o Supabase **na sua máquina** (`supabase start`). No projeto da nuvem, estas opções são feitas pelo painel.

## 6. Pegar as chaves

Em **Project Settings → API Keys** (ou **API**):

| Chave | Onde usar | Cuidado |
|---|---|---|
| URL do projeto | app, página do convite, Edge Functions | pode ser pública |
| `anon` / *publishable* | app e página do convite | pode ser pública: as permissões do banco protegem os dados |
| `service_role` / *secret* | só nas Edge Functions e no cron | **nunca** no app, na página web, no GitHub ou em mensagem. Dá acesso total ao banco. |

## 7. Publicar as Edge Functions e ligar os crons

As funções ficam em `supabase/functions`: `dispatch-jobs` (alertas, timeouts e envio de push), `push-receipts` (recibos do Expo) `delete-account` (exclusão de conta) e `forecast` (previsão do tempo do evento, pela Open-Meteo).

```powershell
npx supabase functions deploy dispatch-jobs push-receipts delete-account forecast --use-api --no-verify-jwt --remote --yes
powershell -File supabase\scripts\configurar-cron.ps1 -ProjectRef <ref>
```

- `--use-api` empacota no servidor do Supabase, sem Docker.
- `--no-verify-jwt`: cada função faz a própria checagem. As do cron conferem o cabeçalho `x-cron-secret`, e a `delete-account` e a `forecast` validam o JWT do usuário.
- O script gera um segredo aleatório e grava o mesmo valor no segredo `CRON_SECRET` das funções e no Vault do banco (`ponto_cron_secret`, junto com `ponto_project_url`). O valor não aparece na tela. Rodar de novo troca o segredo nos dois lugares.
- Os crons vêm da migration `006_crons.sql`: `dispatch-jobs` a cada minuto, `push-receipts` a cada 15 minutos e uma limpeza diária do histórico do cron.

Para conferir, depois de 1 ou 2 minutos:

```powershell
npx supabase db query --remote --read-only "select status_code, content, created from net._http_response order by created desc limit 3"
```

Deve aparecer `status_code` 200, com um resumo do tipo `{"jobs":{...},"push":{...}}`. Com 401, o segredo das funções e o do Vault estão diferentes: rode o script de novo. Os logs de cada execução ficam em **Edge Functions → dispatch-jobs → Logs**.

**Antes de usuários reais:** no Expo, crie um access token e ligue **Enhanced Security for Push Notifications**. Depois grave o token no Supabase sem que ele apareça no histórico do terminal (por exemplo, com `npx supabase secrets set --env-file <arquivo> --remote --yes` e apagando o arquivo em seguida). As funções passam a enviar o token sozinhas.

## 8. Mudanças no banco depois de publicado

- **Nunca edite uma migration que já foi aplicada.** Crie um arquivo novo (`006_...`, `007_...`) com a mudança.
- Antes de aplicar, rode os testes locais (`powershell -File supabase\tests-local\rodar.ps1`) e aplique primeiro no projeto de teste.
- Para trocar de projeto (teste ↔ produção), rode `npx supabase link --project-ref <outro ref>` antes do `db push`.

## 9. Produção

- Crie um segundo projeto (`ponto-encontro`) e repita os passos 1 a 7.
- Passe para o plano **Pro** antes de abrir para usuários reais: o plano gratuito pausa o projeto depois de cerca de uma semana sem uso e não tem backup diário. Confira preços e limites atuais no site.
- Opcional, depois: um GitHub Action que roda `db push` e `functions deploy` quando algo chega no branch `main`.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| O app não conecta e o painel mostra o projeto pausado | Plano gratuito pausado por falta de uso: clique em **Restore** no painel. |
| `db push` pede senha | É a senha do banco do passo 1. Se esqueceu, troque em **Project Settings → Database**. |
| `db push --dry-run` não lista as migrations | Confirme que está na raiz do repositório (a pasta que contém `supabase/`). |
| `dispatch-jobs` responde 401 nos logs de `net._http_response` | Segredo do cron diferente nas funções e no Vault: rode `configurar-cron.ps1` de novo. |
| Erro `permission denied for function` ao chamar uma função pelo app | A função não foi liberada para `authenticated`. Toda função nova precisa de `grant execute` (SPEC 10.2). |
