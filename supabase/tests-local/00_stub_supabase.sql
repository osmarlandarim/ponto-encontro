-- Simula o mínimo do Supabase para rodar as migrations num Postgres comum.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create schema extensions;
create extension pgcrypto schema extensions;
-- Sem "extensions" no search_path, como no `supabase db push`: as migrations
-- precisam qualificar extensions.<função> ou fixar o search_path da função.
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}',
                         email_confirmed_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create publication supabase_realtime;
-- Como nos projetos novos do Supabase: tabelas novas NÃO dão permissão
-- automática a anon/authenticated/service_role (as migrations concedem
-- explicitamente). Funções novas continuam executáveis por padrão.
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- Storage (só o que as migrations 017 e 019 usam)
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text
);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
