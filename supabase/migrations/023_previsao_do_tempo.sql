-- =====================================================================
-- Ponto · Migration 023 · Previsão do tempo no painel (SPEC P21, parte 1)
-- Requer 001 a 022.
--
-- A Edge Function forecast busca a previsão do pino do evento na Open-Meteo
-- e guarda aqui, por ponto de uma grade de 0,05° (~5 km), por 1 h. Assim,
-- várias pessoas abrindo o mesmo evento (ou eventos no mesmo lugar) fazem
-- uma chamada só. Guarda só a coordenada arredondada do pino, nunca a de uma
-- pessoa, e nenhuma ligação com o evento ou com quem consultou.
--
-- Só service_role lê e grava (RLS ligada e sem policies).
-- =====================================================================

create table if not exists public.forecast_cache (
  lat        numeric(5,2) not null check (lat between -90 and 90),
  lon        numeric(5,2) not null check (lon between -180 and 180),
  fetched_at timestamptz  not null default now(),
  payload    jsonb        not null,
  primary key (lat, lon)
);

comment on table public.forecast_cache is
  'Previsão da Open-Meteo por ponto da grade de 0,05° (SPEC P21). Só a Edge Function forecast usa.';

alter table public.forecast_cache enable row level security;   -- sem policies: só service_role
revoke all on table public.forecast_cache from public, anon, authenticated;
grant select, insert, update, delete on table public.forecast_cache to service_role;
