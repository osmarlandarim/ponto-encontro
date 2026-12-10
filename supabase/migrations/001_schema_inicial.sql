-- =====================================================================
-- Ponto (nome de trabalho) · Migration 001 · Supabase / PostgreSQL
-- Login: Supabase Auth (Google, e-mail/senha, vínculo de identidades).
-- Este arquivo NÃO recria usuários/senhas: isso é do schema "auth".
-- Tudo em UTC (timestamptz). Fuso do usuário fica em profiles.timezone.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tipos ----------
create type public.rsvp_status      as enum ('invited','confirmed','maybe','declined');
create type public.readiness_status as enum ('pending','preparing','on_the_way','arrived','cannot_go','no_response');
create type public.status_source    as enum ('user','timeout','system');
create type public.event_status     as enum ('scheduled','in_progress','finished','cancelled');
create type public.timeout_policy   as enum ('mark_absent','remove_from_count');
create type public.member_role      as enum ('owner','admin','member');
create type public.push_platform    as enum ('ios','android');
create type public.ext_provider     as enum ('strava');
create type public.job_kind         as enum ('alert','timeout');

-- ---------- Utilitário: updated_at ----------
create function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- =====================================================================
-- 1) PERFIL (1:1 com auth.users)
-- =====================================================================
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Participante',
  avatar_url   text,
  phone        text,                                  -- opcional (E.164)
  timezone     text not null default 'America/Sao_Paulo',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz                            -- exclusão lógica (LGPD)
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- Cria o perfil automaticamente no primeiro login (Google ou e-mail)
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name',
             new.raw_user_meta_data->>'name',
             split_part(new.email,'@',1), 'Participante'),
    coalesce(new.raw_user_meta_data->>'avatar_url',
             new.raw_user_meta_data->>'picture')
  )
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- 2) CONEXÕES EXTERNAS (Strava etc.) — NÃO é login, é vínculo de serviço
-- =====================================================================
create table public.external_connections (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,
  provider         public.ext_provider not null,
  provider_user_id text not null,                     -- id do atleta no Strava
  scopes           text[] not null default '{}',
  connected_at     timestamptz not null default now(),
  revoked_at       timestamptz,
  unique (user_id, provider),
  unique (provider, provider_user_id)
);

-- Tokens ficam separados: RLS ligada e SEM policies = só service_role acessa.
-- Em produção, prefira Supabase Vault ou criptografia em nível de coluna.
create table public.external_connection_tokens (
  connection_id uuid primary key references public.external_connections(id) on delete cascade,
  access_token  text not null,
  refresh_token text not null,
  expires_at    timestamptz not null,
  updated_at    timestamptz not null default now()
);

-- =====================================================================
-- 3) DISPOSITIVOS (tokens de push)
-- =====================================================================
create table public.device_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  token      text not null unique,
  platform   public.push_platform not null,
  active     boolean not null default true,
  last_seen  timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index on public.device_tokens (user_id) where active;

-- =====================================================================
-- 4) GRUPOS RECORRENTES
-- =====================================================================
create table public.groups (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles(id),
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_groups_updated before update on public.groups
  for each row execute function public.set_updated_at();

create table public.group_members (
  group_id  uuid not null references public.groups(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  role      public.member_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index on public.group_members (user_id);

-- =====================================================================
-- 5) EVENTOS
-- =====================================================================
create table public.events (
  id                      uuid primary key default gen_random_uuid(),
  organizer_id            uuid not null references public.profiles(id),
  group_id                uuid references public.groups(id) on delete set null,
  title                   text not null,
  description             text,
  starts_at               timestamptz not null,
  location_name           text,
  latitude                double precision,
  longitude               double precision,
  alert_lead_minutes      int not null default 30 check (alert_lead_minutes between 5 and 240),
  response_timeout_minutes int not null default 15 check (response_timeout_minutes between 1 and 120),
  timeout_policy          public.timeout_policy not null default 'mark_absent',
  alert_at                timestamptz not null,       -- calculado por trigger
  timeout_at              timestamptz not null,       -- calculado por trigger
  status                  public.event_status not null default 'scheduled',
  invite_code             text not null unique
                          default substr(encode(extensions.gen_random_bytes(9),'base64'),1,10),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index on public.events (starts_at);
create index on public.events (organizer_id);

create function public.events_compute_times() returns trigger language plpgsql as $$
begin
  new.alert_at   := new.starts_at - make_interval(mins => new.alert_lead_minutes);
  new.timeout_at := new.alert_at  + make_interval(mins => new.response_timeout_minutes);
  new.updated_at := now();
  return new;
end $$;
create trigger trg_events_times before insert or update on public.events
  for each row execute function public.events_compute_times();

-- Participantes: RSVP prévio + status de prontidão atual
create table public.event_participants (
  event_id             uuid not null references public.events(id) on delete cascade,
  user_id              uuid not null references public.profiles(id) on delete cascade,
  rsvp                 public.rsvp_status not null default 'invited',
  readiness            public.readiness_status not null default 'pending',
  readiness_source     public.status_source not null default 'system',
  readiness_updated_at timestamptz,
  arrived_at           timestamptz,
  created_at           timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index on public.event_participants (user_id);

-- Histórico imutável de mudanças de status
create table public.event_status_log (
  id          bigint generated always as identity primary key,
  event_id    uuid not null references public.events(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  from_status public.readiness_status,
  to_status   public.readiness_status not null,
  source      public.status_source not null,
  created_at  timestamptz not null default now()
);
create index on public.event_status_log (event_id, created_at);

-- Controle dos jobs (idempotência): um "alert" e um "timeout" por evento
create table public.event_jobs (
  event_id    uuid not null references public.events(id) on delete cascade,
  kind        public.job_kind not null,
  run_at      timestamptz not null,
  executed_at timestamptz,
  primary key (event_id, kind)
);

-- =====================================================================
-- 6) FUNÇÕES DE NEGÓCIO
-- =====================================================================
create function public.is_event_member(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_participants where event_id = p_event and user_id = auth.uid())
      or exists (select 1 from events where id = p_event and organizer_id = auth.uid());
$$;

-- Entrar em um evento pelo link de convite
create function public.join_event_by_code(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_event uuid;
begin
  select id into v_event from events where invite_code = p_code and status <> 'cancelled';
  if v_event is null then raise exception 'convite inválido'; end if;
  insert into event_participants (event_id, user_id) values (v_event, auth.uid())
  on conflict do nothing;
  return v_event;
end $$;

-- Responder RSVP
create function public.set_rsvp(p_event uuid, p_rsvp public.rsvp_status) returns void
language sql security definer set search_path = public as $$
  update event_participants set rsvp = p_rsvp
  where event_id = p_event and user_id = auth.uid();
$$;

-- Atualizar status de prontidão (botões da notificação e do painel)
create function public.set_readiness(p_event uuid, p_status public.readiness_status)
returns void language plpgsql security definer set search_path = public as $$
declare v_old public.readiness_status;
begin
  if p_status in ('pending','no_response') then
    raise exception 'status não permitido para o usuário';
  end if;
  select readiness into v_old from event_participants
   where event_id = p_event and user_id = auth.uid() for update;
  if not found then raise exception 'não é participante'; end if;
  if v_old = p_status then return; end if;

  update event_participants
     set readiness = p_status, readiness_source = 'user', readiness_updated_at = now(),
         arrived_at = case when p_status = 'arrived' then now() else arrived_at end
   where event_id = p_event and user_id = auth.uid();

  insert into event_status_log (event_id, user_id, from_status, to_status, source)
  values (p_event, auth.uid(), v_old, p_status, 'user');
end $$;

-- Timeout (chamada pelo job, com service_role). Idempotente.
create function public.apply_timeout(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with t as (
    update event_participants
       set readiness = 'no_response', readiness_source = 'timeout', readiness_updated_at = now()
     where event_id = p_event and rsvp = 'confirmed' and readiness = 'pending'
    returning user_id
  )
  insert into event_status_log (event_id, user_id, from_status, to_status, source)
  select p_event, user_id, 'pending', 'no_response', 'timeout' from t;
  get diagnostics n = row_count;

  update event_jobs set executed_at = now()
   where event_id = p_event and kind = 'timeout' and executed_at is null;
  return n;
end $$;
revoke all on function public.apply_timeout(uuid) from public, anon, authenticated;

-- Agenda os dois jobs quando o evento é criado/alterado
create function public.events_schedule_jobs() returns trigger language plpgsql as $$
begin
  insert into event_jobs (event_id, kind, run_at) values
    (new.id,'alert',   new.alert_at),
    (new.id,'timeout', new.timeout_at)
  on conflict (event_id, kind) do update
    set run_at = excluded.run_at, executed_at = null
    where event_jobs.executed_at is null or event_jobs.run_at <> excluded.run_at;
  return new;
end $$;
create trigger trg_events_jobs after insert or update of starts_at, alert_lead_minutes, response_timeout_minutes
  on public.events for each row execute function public.events_schedule_jobs();

-- O organizador entra como participante confirmado
create function public.events_add_organizer() returns trigger language plpgsql as $$
begin
  insert into event_participants (event_id, user_id, rsvp) values (new.id, new.organizer_id, 'confirmed')
  on conflict do nothing;
  return new;
end $$;
create trigger trg_events_organizer after insert on public.events
  for each row execute function public.events_add_organizer();

-- =====================================================================
-- 7) SEGURANÇA (RLS)
-- =====================================================================
alter table public.profiles                 enable row level security;
alter table public.external_connections     enable row level security;
alter table public.external_connection_tokens enable row level security; -- sem policies
alter table public.device_tokens            enable row level security;
alter table public.groups                   enable row level security;
alter table public.group_members            enable row level security;
alter table public.events                   enable row level security;
alter table public.event_participants       enable row level security;
alter table public.event_status_log         enable row level security;
alter table public.event_jobs               enable row level security;            -- sem policies

-- Perfil: o próprio usuário, ou quem divide um evento com ele
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or exists (
    select 1 from event_participants a join event_participants b using (event_id)
    where a.user_id = auth.uid() and b.user_id = profiles.id));
create policy profiles_update on public.profiles for update using (id = auth.uid());

create policy conn_select on public.external_connections for select using (user_id = auth.uid());
create policy conn_delete on public.external_connections for delete using (user_id = auth.uid());

create policy dev_all on public.device_tokens for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy groups_select on public.groups for select using (
  owner_id = auth.uid() or exists (select 1 from group_members m where m.group_id = id and m.user_id = auth.uid()));
create policy groups_insert on public.groups for insert with check (owner_id = auth.uid());
create policy groups_update on public.groups for update using (owner_id = auth.uid());
create policy gm_select on public.group_members for select using (user_id = auth.uid());

create policy events_select on public.events for select using (public.is_event_member(id));
create policy events_insert on public.events for insert with check (organizer_id = auth.uid());
create policy events_update on public.events for update using (organizer_id = auth.uid());
create policy events_delete on public.events for delete using (organizer_id = auth.uid());

-- Participantes: todos do evento veem o painel; alterações só via funções acima
create policy part_select on public.event_participants for select using (public.is_event_member(event_id));
create policy log_select  on public.event_status_log   for select using (public.is_event_member(event_id));

-- =====================================================================
-- 8) TEMPO REAL (painel do grupo)
-- =====================================================================
alter publication supabase_realtime add table public.event_participants;
