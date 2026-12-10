-- =====================================================================
-- Ponto · Migration 005 · Extensões para os jobs
--   pg_cron: agenda a chamada da Edge Function dispatch-jobs a cada minuto
--   pg_net:  deixa o banco fazer a chamada HTTP para a Edge Function
-- Os crons em si entram numa migration seguinte, junto com as Edge Functions.
--
-- Do jeito que a documentação do Supabase indica: pg_cron no schema
-- pg_catalog (ele cria o schema "cron") e pg_net em extensions (ele cria o
-- schema "net"). As permissões do schema cron são dadas pelo próprio Supabase.
--
-- Num Postgres sem essas extensões (os testes locais em Docker) a migration
-- só avisa e segue. No Supabase elas sempre existem.
-- =====================================================================

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
  else
    raise notice 'pg_cron não está disponível neste Postgres: ignorado';
  end if;

  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  else
    raise notice 'pg_net não está disponível neste Postgres: ignorado';
  end if;
end $$;
