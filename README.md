# Ponto (nome de trabalho)

App mobile que mostra, em tempo real, em que etapa cada participante de um encontro em grupo está (se preparando, a caminho, no ponto ou desistiu) nos minutos antes do encontro.

Comece pela [especificação técnica](docs/SPEC.md).

## Estrutura

```
ponto-encontro/
├── app/                  App mobile (Expo / React Native)                     — a criar
├── supabase/             Banco + API (Supabase)
│   ├── config.jsonc      Configuração do projeto Supabase
│   ├── migrations/       Banco e regras de negócio, aplicados em ordem
│   ├── functions/        Edge Functions: envio de push, recibos, exclusão de conta
│   ├── scripts/          configurar-cron.ps1 (segredo do cron no Vault e nas funções)
│   └── tests-local/      Testes do banco em Docker
├── web/                  Página do convite (link compartilhado no WhatsApp)    — a criar
└── docs/
    ├── SPEC.md           Especificação técnica do MVP
    └── PUBLICAR.md       Como publicar o Supabase (passo a passo)
```

## Como as partes conversam

- **App** e **página do convite** falam direto com o Supabase: login, funções do banco (por exemplo `create_event`, `set_readiness`) e Realtime para o painel ao vivo. Não há servidor de API próprio.
- **Banco** (`supabase/migrations`): tabelas, permissões e quase todas as regras de negócio, como funções SQL.
- **Edge Functions** (`supabase/functions`): o que o banco não faz sozinho, como enviar pushes pelo Expo, terminar a exclusão de conta e ler os recibos de push. Chamadas a cada minuto pelo `pg_cron`.

## Publicação

| Parte | Onde | Como |
|---|---|---|
| Banco e Edge Functions | Supabase | `supabase db push` e `supabase functions deploy` (veja [PUBLICAR.md](docs/PUBLICAR.md)) |
| App | App Store e Google Play | EAS (Expo) |
| Página do convite | Vercel ou Netlify | deploy do diretório `web/` |

## Testes do banco

Com o Docker Desktop rodando:

```powershell
powershell -File supabase\tests-local\rodar.ps1
```

Detalhes em [supabase/tests-local/README.md](supabase/tests-local/README.md).

## Testes das Edge Functions

Com o banco e o Expo simulados, sem rede (o Deno vem pelo `npx`):

```powershell
npx deno test --allow-env supabase/functions/_testes/
```
