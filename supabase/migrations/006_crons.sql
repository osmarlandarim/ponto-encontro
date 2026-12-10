-- =====================================================================
-- Ponto · Migration 006 · Crons que chamam as Edge Functions
-- Requer 005 (pg_cron e pg_net).
--
--   ponto-dispatch-jobs   a cada minuto   alertas, timeouts e envio de push
--   ponto-push-receipts   a cada 15 min   recibos do Expo
--   ponto-limpa-cron      diário, 03:30   apaga o histórico do cron com mais de 7 dias
--
-- A URL do projeto e o segredo do cron ficam no Vault (nunca no git):
--   ponto_project_url   https://<ref>.supabase.co
--   ponto_cron_secret   o mesmo valor do segredo CRON_SECRET das Edge Functions
-- O script supabase/scripts/configurar-cron.ps1 grava os dois.
-- Enquanto eles não existirem, as chamadas falham sem efeito.
--
-- Num Postgres sem pg_cron (os testes locais em Docker) a migration só avisa.
-- =====================================================================

-- Chamada HTTP para uma Edge Function, com o segredo no cabeçalho
create function private.call_edge_function(p_name text, p_timeout_ms int default 55000)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_url    text;
  v_secret text;
begin
  select decrypted_secret into v_url    from vault.decrypted_secrets where name = 'ponto_project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'ponto_cron_secret';
  if v_url is null or v_secret is null then
    raise warning 'ponto: segredos ponto_project_url/ponto_cron_secret ausentes no Vault';
    return null;
  end if;
  return net.http_post(
    url                  := rtrim(v_url, '/') || '/functions/v1/' || p_name,
    headers              := jsonb_build_object('Content-Type', 'application/json',
                                               'x-cron-secret', v_secret),
    body                 := '{}'::jsonb,
    timeout_milliseconds := p_timeout_ms
  );
end $$;
revoke all on function private.call_edge_function(text, int) from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net')
     or not exists (select 1 from pg_namespace where nspname = 'vault') then
    raise notice 'pg_cron, pg_net ou vault ausente: crons não criados';
    return;
  end if;

  -- cron.schedule com um nome que já existe atualiza o job
  perform cron.schedule('ponto-dispatch-jobs', '* * * * *',
    $c$ select private.call_edge_function('dispatch-jobs', 55000) $c$);
  perform cron.schedule('ponto-push-receipts', '*/15 * * * *',
    $c$ select private.call_edge_function('push-receipts', 55000) $c$);
  perform cron.schedule('ponto-limpa-cron', '30 3 * * *',
    $c$ delete from cron.job_run_details where end_time < now() - interval '7 days' $c$);
end $$;
