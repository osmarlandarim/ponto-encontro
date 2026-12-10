# Testes locais do banco

Roteiro SQL que aplica as migrations num Postgres 17 descartável, em Docker (a mesma versão do `config.jsonc` e dos projetos novos no Supabase), e confere o comportamento descrito na [SPEC.md](../../docs/SPEC.md). Não é pgTAP: fica fora de `supabase/tests/` para o `supabase test db` não tentar rodar estes arquivos.

## Como rodar

Com o Docker Desktop rodando, na raiz do repositório:

```powershell
powershell -File supabase\tests-local\rodar.ps1
```

O script roda dois cenários e apaga o container no final:

1. **Banco novo:** aplica todas as migrations de `../migrations` em ordem e roda `10_testes.sql`. Mostra quantas verificações passaram e para no primeiro erro.
2. **Dados antigos:** aplica a `001` e a `002`, insere `05_dados_antigos.sql` e então a `003` em diante. Mostra uma tabela para conferir a conversão (status, duração, código de convite, readiness, jobs).

Sai com código 1 se algo falhar.

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `00_stub_supabase.sql` | O mínimo do Supabase: papéis `anon`, `authenticated` e `service_role`, `auth.users`, `auth.uid()` (lê `request.jwt.claim.sub`), schema `extensions` com `pgcrypto` e a publicação `supabase_realtime`. |
| `05_dados_antigos.sql` | Eventos e participantes no formato da `001`/`002`. |
| `10_testes.sql` | As verificações: RLS e permissões, transições de status, R-08, alerta e timeout idempotentes, worker, fila de push, reagendamento, cancelamento, duração e encerramento, "Saí atrasado", exclusão de conta, amigos (pedido, link e e-mail), grupos (papéis, convites e link) e convite de evento por grupo ou amigos. |
| `rodar.ps1` | Sobe o container, roda os dois cenários e o remove. |

## Limites

- A imitação do Supabase é mínima. Realtime, `pg_cron`, `pg_net` e as Edge Functions não são testados aqui.
- Para simular a passagem do tempo, os testes mudam `starts_at` direto no banco.
- O próximo passo é transformar `10_testes.sql` em pgTAP (seção 15.1 da spec) e rodar com `supabase test db`.

## Escrevendo um teste novo

Dentro de `10_testes.sql`, troque de usuário com `set_config('request.jwt.claim.sub', '<uuid>', false)` e `set role authenticated` (ou `anon`, `service_role`), e use os auxiliares:

```sql
select pg_temp.ok(<condição>, 'descrição');                 -- falha se a condição não for verdadeira
select pg_temp.expect_err($$<sql>$$, 'ERR_CODIGO');          -- falha se o SQL não der esse erro (aceita % como curinga)
```

Volte ao `postgres` com `reset role` antes de ler tabelas que o usuário não enxerga.
