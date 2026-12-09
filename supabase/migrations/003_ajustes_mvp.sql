-- =====================================================================
-- Ponto · Migration 003 · Ajustes para o MVP
-- Requer 001 e 002. Alinha o banco à SPEC.md (v0.1) e corrige falhas.
--
-- Decisões aplicadas (propostas da spec):
--   P2  events.status usa 'scheduled', 'cancelled' e 'finished' (encerrado
--       pelo organizador). Cada evento tem duração estimada (duration_minutes,
--       padrão 6h) e modo de encerramento (end_mode):
--         'auto'   -> encerra sozinho em ends_at = starts_at + duração;
--         'manual' -> o organizador encerra; se não encerrar, ends_at =
--                     starts_at + 24h.
--       Encerrado = status 'finished' ou now() >= ends_at.
--   P4  O usuário pode voltar uma etapa de prontidão.
--   P5  response_timeout_minutes <= alert_lead_minutes.
--   P6  Quem confirma depois do alerta entra em 'pending' e recebe o push
--       na hora; vale o mesmo timeout_at (se já passou, fica sem timeout).
--   P7  'maybe' não recebe o alerta.
--   P9  Exclusão de conta: perfil anonimizado, histórico mantido.
--   P10 Qualquer participante vê o painel.
--   P11 Status alterável até o evento encerrar.
--   P12 (regra de exibição, no cliente) quem responde depois do timeout
--       volta para a contagem.
--   R-18 "Saí atrasado": qualquer participante, depois do prazo e até o
--       evento encerrar, avisa os confirmados que está a caminho.
--   readiness fica NULL até o alerta (R-07).
--
-- Erros: raise exception 'ERR_<CODIGO>' (SQLSTATE P0001).
--
-- Fluxo do worker (Edge Function dispatch-jobs, com service_role):
--   1. claim_due_jobs(50)
--   2. para cada job: kind 'alert' -> run_alert(event_id)
--                     kind 'timeout' -> apply_timeout(event_id)
--      e então finish_job(event_id, kind, erro_ou_null)
--   3. claim_push_batch(100) -> envia pelo Expo em lotes de 100
--      -> complete_push(delivery_id, tickets, erro_ou_null)
-- Exclusão de conta: Edge Function delete-account chama delete_my_account()
-- com o JWT do usuário e, se der certo, auth.admin.deleteUser(uid).
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public;

-- ---------- Tipos novos ----------
create type public.job_state   as enum ('pending','running','done','cancelled','failed');
create type public.join_source as enum ('organizer','link');
create type public.log_kind    as enum ('rsvp','readiness');
create type public.push_kind   as enum ('readiness','event_cancelled','event_rescheduled','late_departure');
create type public.push_state  as enum ('queued','sending','sent','failed','skipped');
create type public.end_mode    as enum ('auto','manual');

-- =====================================================================
-- 1) PERFIS
-- =====================================================================
-- P9: o perfil precisa sobreviver à exclusão em auth.users (anonimizado).
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- Sem uso no MVP e exposto a quem divide evento (minimização, LGPD).
alter table public.profiles drop column if exists phone;

alter table public.profiles
  add constraint profiles_display_name_chk
  check (char_length(btrim(display_name)) between 1 and 60) not valid;

create function public.profiles_check_timezone() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'ERR_INVALID_TIMEZONE';
  end if;
  return new;
end $$;
create trigger trg_profiles_timezone before insert or update of timezone on public.profiles
  for each row execute function public.profiles_check_timezone();

-- =====================================================================
-- 2) EVENTOS
-- =====================================================================
-- Código de convite: 22 caracteres base62 (~131 bits), seguro em URL.
create function public.gen_invite_code(p_len int default 22) returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  c_alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  v_bytes bytea;
  v_byte  int;
  v_code  text := '';
begin
  while char_length(v_code) < p_len loop
    v_bytes := gen_random_bytes(32);
    for i in 0 .. 31 loop
      v_byte := get_byte(v_bytes, i);
      if v_byte < 248 then                       -- 248 = 62*4: sem viés de módulo
        v_code := v_code || substr(c_alphabet, (v_byte % 62) + 1, 1);
        exit when char_length(v_code) = p_len;
      end if;
    end loop;
  end loop;
  return v_code;
end $$;
revoke all on function public.gen_invite_code(int) from public, anon, authenticated;

alter table public.events alter column invite_code set default public.gen_invite_code();
-- Os códigos antigos (base64, 60 bits) são trocados: links já enviados deixam de valer.
update public.events set invite_code = public.gen_invite_code();
alter table public.events
  add constraint events_invite_code_chk check (invite_code ~ '^[0-9A-Za-z]{22}$');

-- P2: scheduled / cancelled / finished
alter table public.events
  add column if not exists cancelled_at     timestamptz,
  add column if not exists finished_at      timestamptz,
  add column if not exists duration_minutes int not null default 360,
  add column if not exists end_mode         public.end_mode not null default 'auto',
  add column if not exists ends_at          timestamptz;   -- encerramento automático (calculado)
update public.events set status = 'scheduled' where status = 'in_progress';
update public.events set cancelled_at = updated_at where status = 'cancelled' and cancelled_at is null;
update public.events set finished_at  = updated_at where status = 'finished'  and finished_at  is null;
update public.events set ends_at = starts_at + make_interval(mins => duration_minutes);
alter table public.events alter column ends_at set not null;
alter table public.events
  add constraint events_status_chk check (status in ('scheduled','cancelled','finished')),
  add constraint events_finished_chk check ((status = 'finished') = (finished_at is not null)),
  add constraint events_duration_chk check (duration_minutes between 30 and 1440) not valid;
create index if not exists events_ends_at_idx on public.events (ends_at);

-- Horário de encerramento automático conforme o modo
create function public.event_auto_end(p_starts_at timestamptz, p_mode public.end_mode, p_duration int)
returns timestamptz language sql immutable as $$
  select p_starts_at + case p_mode when 'manual' then interval '24 hours'
                                   else make_interval(mins => p_duration) end;
$$;
revoke all on function public.event_auto_end(timestamptz, public.end_mode, int) from public, anon, authenticated;

-- Recalcula também ends_at
create or replace function public.events_compute_times() returns trigger language plpgsql as $$
begin
  new.alert_at   := new.starts_at - make_interval(mins => new.alert_lead_minutes);
  new.timeout_at := new.alert_at  + make_interval(mins => new.response_timeout_minutes);
  new.ends_at    := public.event_auto_end(new.starts_at, new.end_mode, new.duration_minutes);
  new.updated_at := now();
  return new;
end $$;

-- Limites da spec (5.1). NOT VALID: vale para linhas novas/alteradas.
alter table public.events drop constraint if exists events_alert_lead_minutes_check;
alter table public.events drop constraint if exists events_response_timeout_minutes_check;
alter table public.events
  add constraint events_alert_lead_chk
    check (alert_lead_minutes between 5 and 180) not valid,
  add constraint events_response_timeout_chk
    check (response_timeout_minutes between 5 and alert_lead_minutes) not valid,
  add constraint events_title_chk
    check (char_length(btrim(title)) between 1 and 80) not valid,
  add constraint events_description_chk
    check (description is null or char_length(description) <= 1000) not valid,
  add constraint events_location_chk
    check ((latitude is null) = (longitude is null)
           and (latitude  is null or latitude  between -90  and 90)
           and (longitude is null or longitude between -180 and 180)) not valid;

-- =====================================================================
-- 3) JOBS (estado, tentativas, trava)
-- =====================================================================
-- Mantém uma linha por (event_id, kind): já garante "no máximo um pendente".
alter table public.event_jobs
  add column if not exists state      public.job_state not null default 'pending',
  add column if not exists attempts   int not null default 0,
  add column if not exists last_error text,
  add column if not exists locked_at  timestamptz;

update public.event_jobs set state = 'done' where executed_at is not null;
update public.event_jobs j set state = 'cancelled'
  from public.events e
 where e.id = j.event_id and e.status in ('cancelled','finished') and j.state = 'pending';

create index if not exists event_jobs_due_idx on public.event_jobs (run_at) where state = 'pending';

-- =====================================================================
-- 4) PARTICIPANTES
-- =====================================================================
-- readiness NULL até o alerta (R-07)
alter table public.event_participants alter column readiness drop default;
alter table public.event_participants alter column readiness drop not null;
update public.event_participants p set readiness = null
 where p.readiness = 'pending' and p.readiness_source = 'system'
   and exists (select 1 from public.event_jobs j
                where j.event_id = p.event_id and j.kind = 'alert' and j.state <> 'done');

alter table public.event_participants
  add column if not exists joined_via public.join_source not null default 'link';
update public.event_participants p set joined_via = 'organizer'
  from public.events e where e.id = p.event_id and e.organizer_id = p.user_id;

-- Distância: 0 < km <= 500, uma casa decimal
alter table public.event_participants drop constraint if exists event_participants_distance_km_check;
update public.event_participants set distance_km = null where distance_km > 500;
alter table public.event_participants
  alter column distance_km type numeric(4,1) using round(distance_km, 1);
alter table public.event_participants
  add constraint event_participants_distance_km_chk
  check (distance_km is null or (distance_km > 0 and distance_km <= 500));

create index if not exists event_participants_event_rsvp_idx
  on public.event_participants (event_id, rsvp);

-- =====================================================================
-- 5) HISTÓRICO (RSVP + prontidão, só inserção)
-- =====================================================================
alter table public.event_status_log
  add column if not exists kind      public.log_kind not null default 'readiness',
  add column if not exists from_rsvp public.rsvp_status,
  add column if not exists to_rsvp   public.rsvp_status;
alter table public.event_status_log alter column to_status drop not null;
alter table public.event_status_log
  add constraint event_status_log_kind_chk check (
    (kind = 'readiness' and to_status is not null and from_rsvp is null and to_rsvp is null)
 or (kind = 'rsvp'      and to_rsvp   is not null and from_status is null and to_status is null));

create function public.forbid_update() returns trigger language plpgsql as $$
begin raise exception 'ERR_IMMUTABLE'; end $$;
create trigger trg_status_log_immutable before update on public.event_status_log
  for each row execute function public.forbid_update();

-- =====================================================================
-- 6) ENTREGAS DE PUSH (fila + registro, sem duplicar)
-- =====================================================================
create table public.push_deliveries (
  id                  uuid primary key default gen_random_uuid(),
  event_id            uuid not null references public.events(id) on delete cascade,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  kind                public.push_kind not null,
  dedupe_key          text not null,          -- 'alert', 'cancel', epoch do novo horário, 'late:<user_id>'
  subject_user_id     uuid references public.profiles(id) on delete cascade,  -- de quem o push fala (late_departure)
  state               public.push_state not null default 'queued',
  attempts            int not null default 0,
  not_before          timestamptz not null default now(),
  locked_at           timestamptz,
  tickets             jsonb not null default '[]',  -- [{token, ticket_id}]
  last_error          text,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  receipts_checked_at timestamptz,
  unique (event_id, user_id, kind, dedupe_key)
);
create index push_deliveries_queued_idx on public.push_deliveries (not_before) where state = 'queued';
create index push_deliveries_receipts_idx on public.push_deliveries (sent_at)
  where state = 'sent' and receipts_checked_at is null;
alter table public.push_deliveries enable row level security;   -- sem policies: só service_role

-- =====================================================================
-- 7) FUNÇÕES INTERNAS (schema private, fora do PostgREST)
-- =====================================================================
create function private.require_uid() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'ERR_NOT_AUTHENTICATED'; end if;
  if exists (select 1 from profiles where id = v_uid and deleted_at is not null) then
    raise exception 'ERR_ACCOUNT_DELETED';
  end if;
  return v_uid;
end $$;

create function private.validate_event(
  p_title text, p_starts_at timestamptz, p_latitude double precision, p_longitude double precision,
  p_lead int, p_timeout int, p_duration int
) returns void language plpgsql immutable as $$
begin
  if p_duration is null or p_duration not between 30 and 1440 then
    raise exception 'ERR_INVALID_DURATION';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 80 then
    raise exception 'ERR_INVALID_TITLE';
  end if;
  if p_starts_at is null then raise exception 'ERR_INVALID_TIME'; end if;
  if p_lead is null or p_timeout is null
     or p_lead not between 5 and 180 or p_timeout not between 5 and p_lead then
    raise exception 'ERR_INVALID_WINDOW';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'ERR_INVALID_LOCATION';
  end if;
end $$;

-- Enfileira push para confirmados e "talvez" do evento
create function private.enqueue_push(
  p_event uuid, p_kind public.push_kind, p_dedupe text, p_exclude_user uuid
) returns void language sql security definer set search_path = public as $$
  insert into push_deliveries (event_id, user_id, kind, dedupe_key)
  select p.event_id, p.user_id, p_kind, p_dedupe
    from event_participants p join profiles pr on pr.id = p.user_id
   where p.event_id = p_event and p.rsvp in ('confirmed','maybe')
     and pr.deleted_at is null and p.user_id is distinct from p_exclude_user
  on conflict do nothing;
$$;

-- Encerrado pelo organizador ou pela duração estimada
create function private.event_ended(p_evt public.events) returns boolean
language sql stable as $$
  select p_evt.status = 'finished' or now() >= p_evt.ends_at;
$$;

-- R-18: avisa os outros confirmados (menos quem não vai) que p_user saiu.
-- Uma vez por pessoa por evento.
create function private.notify_late_departure(p_event uuid, p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id)
  select p.event_id, p.user_id, 'late_departure', 'late:' || p_user, p_user
    from event_participants p join profiles pr on pr.id = p.user_id
   where p.event_id = p_event and p.user_id <> p_user and p.rsvp = 'confirmed'
     and p.readiness is distinct from 'cannot_go' and pr.deleted_at is null
  on conflict do nothing;
$$;

-- Troca o RSVP, grava histórico e aplica R-08 (p_alert = false pula o R-08)
create function private.apply_rsvp(
  p_event uuid, p_user uuid, p_rsvp public.rsvp_status, p_source public.status_source,
  p_alert boolean default true
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_old   public.rsvp_status;
  v_ready public.readiness_status;
begin
  select rsvp, readiness into v_old, v_ready from event_participants
   where event_id = p_event and user_id = p_user for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  if v_old = p_rsvp then return; end if;

  update event_participants set rsvp = p_rsvp where event_id = p_event and user_id = p_user;
  insert into event_status_log (event_id, user_id, kind, from_rsvp, to_rsvp, source)
  values (p_event, p_user, 'rsvp', v_old, p_rsvp, p_source);

  -- R-08: confirmou depois do horário do alerta -> pending + push na hora
  if p_alert and p_rsvp = 'confirmed' and v_ready is null
     and exists (select 1 from events where id = p_event and now() >= alert_at) then
    update event_participants
       set readiness = 'pending', readiness_source = 'system', readiness_updated_at = now()
     where event_id = p_event and user_id = p_user;
    insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
    values (p_event, p_user, 'readiness', null, 'pending', 'system');
    insert into push_deliveries (event_id, user_id, kind, dedupe_key)
    values (p_event, p_user, 'readiness', 'alert')
    on conflict do nothing;
  end if;
end $$;

-- R-12: cancela, descarta pushes na fila e avisa confirmados e "talvez"
create function private.cancel_event(p_event uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update events set status = 'cancelled', cancelled_at = now()
   where id = p_event and status = 'scheduled';
  if not found then return; end if;     -- já cancelado ou encerrado: idempotente
  update push_deliveries set state = 'skipped', last_error = 'event_cancelled'
   where event_id = p_event and state = 'queued';
  perform private.enqueue_push(p_event, 'event_cancelled', 'cancel', p_actor);
end $$;

revoke all on all functions in schema private from public, anon, authenticated;

-- =====================================================================
-- 8) TRIGGERS DE EVENTO (agora security definer)
-- =====================================================================
create or replace function public.events_add_organizer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into event_participants (event_id, user_id, rsvp, joined_via)
  values (new.id, new.organizer_id, 'confirmed', 'organizer')
  on conflict do nothing;
  if found then
    insert into event_status_log (event_id, user_id, kind, from_rsvp, to_rsvp, source)
    values (new.id, new.organizer_id, 'rsvp', null, 'confirmed', 'system');
  end if;
  return new;
end $$;

-- R-04 / R-05 / R-12. Rodar o alerta de novo é seguro: run_alert só pega
-- quem ainda tem readiness NULL e o push tem dedupe 'alert'.
create or replace function public.events_schedule_jobs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into event_jobs (event_id, kind, run_at) values
      (new.id, 'alert',   new.alert_at),
      (new.id, 'timeout', new.timeout_at)
    on conflict (event_id, kind) do nothing;
    return new;
  end if;

  if new.status <> 'scheduled' then             -- cancelado ou encerrado
    if old.status = 'scheduled' then
      update event_jobs set state = 'cancelled', locked_at = null
       where event_id = new.id and state in ('pending','failed');
    end if;
    return new;
  end if;

  -- Job em execução mantém o estado; finish_job vê run_at no futuro e o devolve a 'pending'.
  update event_jobs j
     set run_at     = case j.kind when 'alert' then new.alert_at else new.timeout_at end,
         state      = case when j.state = 'running' then j.state else 'pending'::public.job_state end,
         attempts   = case when j.state = 'running' then j.attempts else 0 end,
         last_error = null
   where j.event_id = new.id
     and (   (j.kind = 'alert'   and new.alert_at   is distinct from old.alert_at)
          or (j.kind = 'timeout' and new.timeout_at is distinct from old.timeout_at));
  return new;
end $$;

drop trigger if exists trg_events_jobs on public.events;
create trigger trg_events_jobs
  after insert or update of starts_at, alert_lead_minutes, response_timeout_minutes, status
  on public.events for each row execute function public.events_schedule_jobs();

-- =====================================================================
-- 9) API DO APP (RPC)
-- =====================================================================
drop function if exists public.join_event_by_code(text);

create function public.create_event(
  p_title                    text,
  p_starts_at                timestamptz,
  p_location_name            text default null,
  p_latitude                 double precision default null,
  p_longitude                double precision default null,
  p_alert_lead_minutes       int default 30,
  p_response_timeout_minutes int default 15,
  p_timeout_policy           public.timeout_policy default 'mark_absent',
  p_description              text default null,
  p_duration_minutes         int default 360,
  p_end_mode                 public.end_mode default 'auto'
) returns public.events
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.events;
begin
  perform private.validate_event(p_title, p_starts_at, p_latitude, p_longitude,
                                 p_alert_lead_minutes, p_response_timeout_minutes, p_duration_minutes);
  if p_starts_at < now() + interval '10 minutes' then raise exception 'ERR_INVALID_TIME'; end if;

  insert into events (organizer_id, title, description, starts_at, location_name, latitude, longitude,
                      alert_lead_minutes, response_timeout_minutes, timeout_policy, duration_minutes,
                      end_mode)
  values (v_uid, btrim(p_title), nullif(btrim(p_description), ''), p_starts_at,
          nullif(btrim(p_location_name), ''), p_latitude, p_longitude,
          p_alert_lead_minutes, p_response_timeout_minutes, p_timeout_policy, p_duration_minutes,
          coalesce(p_end_mode, 'auto'))
  returning * into v_row;
  return v_row;
end $$;

-- p_patch: objeto JSON só com os campos a mudar. null explícito limpa
-- description, location_name, latitude e longitude.
-- Depois do início só duration_minutes e end_mode podem mudar (estender o
-- pedal ou trocar o modo de encerramento).
create function public.update_event(p_event uuid, p_patch jsonb) returns public.events
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_old public.events;
  v_new public.events;
  v_key text;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'ERR_INVALID_FIELD';
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if v_key not in ('title','description','starts_at','location_name','latitude','longitude',
                     'alert_lead_minutes','response_timeout_minutes','timeout_policy',
                     'duration_minutes','end_mode') then
      raise exception 'ERR_INVALID_FIELD' using detail = v_key;
    end if;
  end loop;

  select * into v_old from events where id = p_event for update;
  if not found or v_old.organizer_id <> v_uid then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_old.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_old) then raise exception 'ERR_EVENT_ENDED'; end if;
  if now() >= v_old.starts_at
     and exists (select 1 from jsonb_object_keys(p_patch) k
                  where k not in ('duration_minutes','end_mode')) then
    raise exception 'ERR_EVENT_PAST';
  end if;

  v_new := v_old;
  if p_patch ? 'title'          then v_new.title          := btrim(p_patch->>'title'); end if;
  if p_patch ? 'description'    then v_new.description    := nullif(btrim(p_patch->>'description'), ''); end if;
  if p_patch ? 'starts_at'      then v_new.starts_at      := (p_patch->>'starts_at')::timestamptz; end if;
  if p_patch ? 'location_name'  then v_new.location_name  := nullif(btrim(p_patch->>'location_name'), ''); end if;
  if p_patch ? 'latitude'       then v_new.latitude       := (p_patch->>'latitude')::double precision; end if;
  if p_patch ? 'longitude'      then v_new.longitude      := (p_patch->>'longitude')::double precision; end if;
  if p_patch ? 'alert_lead_minutes' then
    v_new.alert_lead_minutes := (p_patch->>'alert_lead_minutes')::int; end if;
  if p_patch ? 'response_timeout_minutes' then
    v_new.response_timeout_minutes := (p_patch->>'response_timeout_minutes')::int; end if;
  if p_patch ? 'timeout_policy' then
    v_new.timeout_policy := coalesce((p_patch->>'timeout_policy')::public.timeout_policy, v_old.timeout_policy);
  end if;
  if p_patch ? 'duration_minutes' then
    v_new.duration_minutes := (p_patch->>'duration_minutes')::int; end if;
  if p_patch ? 'end_mode' then
    v_new.end_mode := coalesce((p_patch->>'end_mode')::public.end_mode, v_old.end_mode); end if;

  perform private.validate_event(v_new.title, v_new.starts_at, v_new.latitude, v_new.longitude,
                                 v_new.alert_lead_minutes, v_new.response_timeout_minutes,
                                 v_new.duration_minutes);
  if v_new.starts_at is distinct from v_old.starts_at
     and v_new.starts_at < now() + interval '10 minutes' then
    raise exception 'ERR_INVALID_TIME';
  end if;
  -- Para encerrar agora existe finish_event; o novo encerramento automático
  -- não pode já ter passado.
  if public.event_auto_end(v_new.starts_at, v_new.end_mode, v_new.duration_minutes) <= now() then
    raise exception 'ERR_INVALID_DURATION';
  end if;

  update events set
    title = v_new.title, description = v_new.description, starts_at = v_new.starts_at,
    location_name = v_new.location_name, latitude = v_new.latitude, longitude = v_new.longitude,
    alert_lead_minutes = v_new.alert_lead_minutes,
    response_timeout_minutes = v_new.response_timeout_minutes,
    timeout_policy = v_new.timeout_policy,
    duration_minutes = v_new.duration_minutes,
    end_mode = v_new.end_mode
  where id = p_event
  returning * into v_new;

  -- 9.3: aviso de mudança de horário (só o mais recente fica na fila)
  if v_new.starts_at <> v_old.starts_at then
    update push_deliveries set state = 'skipped', last_error = 'superseded'
     where event_id = p_event and kind = 'event_rescheduled' and state = 'queued';
    perform private.enqueue_push(p_event, 'event_rescheduled',
                                 extract(epoch from v_new.starts_at)::bigint::text, v_uid);
  end if;
  return v_new;
end $$;

create function public.cancel_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
begin
  select * into v_evt from events where id = p_event for update;
  if not found or v_evt.organizer_id <> v_uid then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_evt.status = 'cancelled' then return; end if;
  if private.event_ended(v_evt) then raise exception 'ERR_EVENT_ENDED'; end if;
  perform private.cancel_event(p_event, v_uid);
end $$;

-- Organizador encerra o pedal antes da duração estimada. Idempotente.
create function public.finish_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
begin
  select * into v_evt from events where id = p_event for update;
  if not found or v_evt.organizer_id <> v_uid then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) then return; end if;
  if now() < v_evt.starts_at then raise exception 'ERR_EVENT_NOT_STARTED'; end if;
  update events set status = 'finished', finished_at = now() where id = p_event;
end $$;

-- Tela de convite (app e página web). Não expõe participantes.
-- event_id e my_rsvp só vêm preenchidos para quem já participa.
create function public.get_invite(p_invite_code text)
returns table (
  event_id             uuid,
  title                text,
  description          text,
  starts_at            timestamptz,
  location_name        text,
  latitude             double precision,
  longitude            double precision,
  organizer_name       text,
  organizer_avatar_url text,
  is_cancelled         boolean,
  is_past              boolean,     -- já começou: não aceita mais RSVP
  is_ended             boolean,     -- encerrado (organizador ou duração)
  ends_at              timestamptz,
  end_mode             public.end_mode,
  duration_minutes     int,
  my_rsvp              public.rsvp_status
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := auth.uid();
begin
  return query
  select case when p.user_id is not null then e.id end,
         e.title, e.description, e.starts_at, e.location_name, e.latitude, e.longitude,
         o.display_name, o.avatar_url,
         e.status = 'cancelled', now() >= e.starts_at,
         e.status = 'finished' or now() >= e.ends_at,
         coalesce(e.finished_at, e.ends_at),
         e.end_mode, e.duration_minutes,
         p.rsvp
    from events e
    join profiles o on o.id = e.organizer_id
    left join event_participants p on p.event_id = e.id and p.user_id = v_uid
   where e.invite_code = p_invite_code;
  if not found then raise exception 'ERR_INVITE_NOT_FOUND'; end if;
end $$;

create function public.join_event(p_invite_code text, p_rsvp public.rsvp_status default 'confirmed')
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
begin
  if p_rsvp = 'invited' then raise exception 'ERR_INVALID_RSVP'; end if;
  select * into v_evt from events where invite_code = p_invite_code;
  if not found then raise exception 'ERR_INVITE_NOT_FOUND'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if now() >= v_evt.starts_at then raise exception 'ERR_EVENT_PAST'; end if;

  insert into event_participants (event_id, user_id, rsvp, joined_via)
  values (v_evt.id, v_uid, 'invited', 'link')
  on conflict do nothing;
  perform private.apply_rsvp(v_evt.id, v_uid, p_rsvp, 'user');
  return v_evt.id;
end $$;

create or replace function public.set_rsvp(p_event uuid, p_rsvp public.rsvp_status) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
begin
  if p_rsvp = 'invited' then raise exception 'ERR_INVALID_RSVP'; end if;
  select * into v_evt from events where id = p_event;
  if not found or not exists (select 1 from event_participants
                               where event_id = p_event and user_id = v_uid) then
    raise exception 'ERR_NOT_PARTICIPANT';
  end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if now() >= v_evt.starts_at then raise exception 'ERR_EVENT_PAST'; end if;
  perform private.apply_rsvp(p_event, v_uid, p_rsvp, 'user');
end $$;

-- Seção 4.2 da spec
create or replace function public.set_readiness(
  p_event       uuid,
  p_status      public.readiness_status,
  p_distance_km numeric default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_par public.event_participants;
  v_evt public.events;
  v_km  numeric;
begin
  if p_status is null or p_status in ('pending','no_response') then
    raise exception 'ERR_INVALID_TRANSITION';                          -- R-ST1
  end if;

  select * into v_par from event_participants
   where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  if v_par.rsvp <> 'confirmed' then raise exception 'ERR_NOT_CONFIRMED'; end if;

  select * into v_evt from events where id = p_event;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if (now() < v_evt.alert_at and v_par.readiness is null) or private.event_ended(v_evt) then
    raise exception 'ERR_WINDOW_CLOSED';                               -- P11
  end if;

  if p_distance_km is not null then
    if p_status <> 'finished' then raise exception 'ERR_INVALID_DISTANCE'; end if;
    v_km := round(p_distance_km, 1);
    if v_km <= 0 or v_km > 500 then raise exception 'ERR_INVALID_DISTANCE'; end if;
  end if;

  -- R-ST3
  if p_status = 'finished'
     and (v_par.readiness is null or v_par.readiness not in ('on_the_way','arrived','finished')) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  -- Reenviar "Finalizei" com km corrige a distância
  if v_par.readiness = p_status and not (p_status = 'finished' and v_km is not null) then
    return;
  end if;

  update event_participants
     set readiness            = p_status,
         readiness_source     = 'user',
         readiness_updated_at = now(),
         arrived_at  = case when p_status = 'arrived' then coalesce(arrived_at, now()) else arrived_at end,
         finished_at = case when p_status = 'finished' then coalesce(finished_at, now()) end,
         distance_km = case when p_status = 'finished' then coalesce(v_km, distance_km) end
   where event_id = p_event and user_id = v_uid;

  if v_par.readiness is distinct from p_status then
    insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
    values (p_event, v_uid, 'readiness', v_par.readiness, p_status, 'user');
  end if;

  -- R-18: quem respondeu depois do prazo e saiu avisa os outros confirmados,
  -- para combinarem de se encontrar no caminho ou esperar. Uma vez por pessoa.
  if p_status = 'on_the_way' and v_par.readiness is distinct from 'on_the_way'
     and now() >= v_evt.timeout_at
     and exists (select 1 from event_status_log l
                  where l.event_id = p_event and l.user_id = v_uid
                    and (   (l.kind = 'readiness' and l.to_status = 'no_response')
                         or (l.kind = 'rsvp' and l.to_rsvp = 'confirmed'
                             and l.created_at >= v_evt.timeout_at))) then
    perform private.notify_late_departure(p_event, v_uid);
  end if;
end $$;

-- R-18: botão "Saí atrasado". Qualquer participante (confirmado, talvez,
-- recusado ou sem resposta), depois do prazo e até o evento encerrar.
-- Confirma a pessoa, marca "A caminho" e avisa os confirmados.
create function public.depart_late(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_par public.event_participants;
  v_evt public.events;
begin
  select * into v_par from event_participants
   where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;

  select * into v_evt from events where id = p_event;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) then raise exception 'ERR_WINDOW_CLOSED'; end if;
  if now() < v_evt.timeout_at then raise exception 'ERR_TOO_EARLY'; end if;  -- antes disso: set_readiness
  if v_par.readiness in ('arrived','finished') then raise exception 'ERR_INVALID_TRANSITION'; end if;

  if v_par.rsvp <> 'confirmed' then
    perform private.apply_rsvp(p_event, v_uid, 'confirmed', 'user', false);
  end if;

  if v_par.readiness is distinct from 'on_the_way' then
    update event_participants
       set readiness = 'on_the_way', readiness_source = 'user', readiness_updated_at = now()
     where event_id = p_event and user_id = v_uid;
    insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
    values (p_event, v_uid, 'readiness', v_par.readiness, 'on_the_way', 'user');
  end if;

  perform private.notify_late_departure(p_event, v_uid);
end $$;

-- Upsert do token do aparelho. Se o aparelho trocar de conta, o token passa
-- para o novo usuário (por isso não pode ser escrita direta com RLS).
create function public.register_push_token(p_token text, p_platform public.push_platform)
returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if p_token is null or char_length(p_token) not between 10 and 512 or p_platform is null then
    raise exception 'ERR_INVALID_TOKEN';
  end if;
  insert into device_tokens (user_id, token, platform, active, last_seen)
  values (v_uid, p_token, p_platform, true, now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, active = true, last_seen = now();
end $$;

-- Chamar ao sair da conta
create function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = public as $$
  update device_tokens set active = false where token = p_token and user_id = auth.uid();
$$;

-- Seção 10.3. Depois desta função, a Edge Function apaga o usuário em auth.users.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_row record;
begin
  for v_row in select id from events
                where organizer_id = v_uid and status = 'scheduled' and starts_at > now() loop
    perform private.cancel_event(v_row.id, v_uid);
  end loop;

  for v_row in select p.event_id from event_participants p join events e on e.id = p.event_id
                where p.user_id = v_uid and e.organizer_id <> v_uid
                  and e.status = 'scheduled' and e.starts_at > now()
                  and p.rsvp in ('invited','confirmed','maybe') loop
    perform private.apply_rsvp(v_row.event_id, v_uid, 'declined', 'system');
  end loop;

  update push_deliveries set state = 'skipped', last_error = 'account_deleted'
   where (user_id = v_uid or subject_user_id = v_uid) and state = 'queued';
  delete from device_tokens where user_id = v_uid;
  delete from external_connections where user_id = v_uid;   -- tokens vão em cascata

  update profiles
     set display_name = 'Participante removido', avatar_url = null, deleted_at = now()
   where id = v_uid;
end $$;

-- =====================================================================
-- 10) API DO WORKER (só service_role)
-- =====================================================================
create function public.claim_due_jobs(p_limit int default 50)
returns setof public.event_jobs
language plpgsql security definer set search_path = public as $$
begin
  -- Worker que caiu: job 'running' há mais de 5 min volta para a fila
  update event_jobs
     set state = case when attempts >= 5 then 'failed'::public.job_state else 'pending' end,
         locked_at = null,
         last_error = coalesce(last_error, 'lock_expired')
   where state = 'running' and locked_at < now() - interval '5 minutes';

  return query
  with due as (
    select j.event_id, j.kind from event_jobs j
     where j.state = 'pending' and j.run_at <= now()
     order by j.run_at
     limit p_limit
     for update skip locked
  )
  update event_jobs j
     set state = 'running', locked_at = now(), attempts = j.attempts + 1
    from due
   where j.event_id = due.event_id and j.kind = due.kind
  returning j.*;
end $$;

-- p_error null = sucesso. Erro: espera 2^attempts min; depois de 5 tentativas, 'failed'.
create function public.finish_job(p_event uuid, p_kind public.job_kind, p_error text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_error is null then
    update event_jobs
       set state       = case when run_at > now() then 'pending'::public.job_state else 'done' end,
           attempts    = case when run_at > now() then 0 else attempts end,
           executed_at = case when run_at > now() then executed_at else now() end,
           locked_at   = null,
           last_error  = null
     where event_id = p_event and kind = p_kind and state = 'running';
  else
    update event_jobs
       set state      = case when attempts >= 5 then 'failed'::public.job_state else 'pending' end,
           run_at     = greatest(run_at, now() + make_interval(mins => power(2, attempts)::int)),
           last_error = left(p_error, 2000),
           locked_at  = null
     where event_id = p_event and kind = p_kind and state = 'running';
  end if;
end $$;

-- R-07: confirmados com readiness NULL -> pending + push. Idempotente.
create function public.run_alert(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from events where id = p_event and status = 'scheduled') then
    return 0;
  end if;

  with t as (
    update event_participants
       set readiness = 'pending', readiness_source = 'system', readiness_updated_at = now()
     where event_id = p_event and rsvp = 'confirmed' and readiness is null
    returning user_id
  ), l as (
    insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
    select p_event, user_id, 'readiness', null, 'pending', 'system' from t
  ), q as (
    insert into push_deliveries (event_id, user_id, kind, dedupe_key)
    select p_event, user_id, 'readiness', 'alert' from t
    on conflict do nothing
  )
  select count(*) into n from t;
  return n;
end $$;

-- R-09 / R-10. Idempotente. Agora quem marca o job é finish_job.
create or replace function public.apply_timeout(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from events
                  where id = p_event and status = 'scheduled' and now() >= timeout_at) then
    return 0;
  end if;

  with t as (
    update event_participants
       set readiness = 'no_response', readiness_source = 'timeout', readiness_updated_at = now()
     where event_id = p_event and rsvp = 'confirmed' and readiness = 'pending'
    returning user_id
  )
  insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
  select p_event, user_id, 'readiness', 'pending', 'no_response', 'timeout' from t;
  get diagnostics n = row_count;
  return n;
end $$;

-- Pega pushes da fila, já com o que é preciso para montar a mensagem.
create function public.claim_push_batch(p_limit int default 100)
returns table (
  delivery_id uuid,
  event_id    uuid,
  user_id     uuid,
  kind        public.push_kind,
  event_title text,
  starts_at   timestamptz,
  timeout_at  timestamptz,
  timezone    text,
  tokens      text[],
  subject_name text          -- nome de quem saiu (late_departure)
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- Travados há mais de 5 min voltam (pode gerar push duplicado se o envio
  -- chegou a acontecer antes da queda: risco aceito)
  update push_deliveries d set state = 'queued', locked_at = null
   where d.state = 'sending' and d.locked_at < now() - interval '5 minutes';

  -- Vencidos: prontidão depois do início ou de evento cancelado; "saiu
  -- atrasado" de evento cancelado; qualquer um depois do evento encerrar
  update push_deliveries d set state = 'skipped', last_error = 'expired'
    from events e
   where e.id = d.event_id and d.state = 'queued'
     and (   (d.kind = 'readiness' and (e.status = 'cancelled' or now() >= e.starts_at))
          or (d.kind = 'late_departure' and e.status = 'cancelled')
          or e.status = 'finished' or now() >= e.ends_at);

  update push_deliveries d set state = 'skipped', last_error = 'no_active_device'
   where d.state = 'queued'
     and not exists (select 1 from device_tokens t where t.user_id = d.user_id and t.active);

  return query
  with c as (
    select d.id from push_deliveries d
     where d.state = 'queued' and d.not_before <= now()
     order by d.created_at
     limit p_limit
     for update skip locked
  ), u as (
    update push_deliveries d
       set state = 'sending', locked_at = now(), attempts = d.attempts + 1
      from c where d.id = c.id
    returning d.id, d.event_id, d.user_id, d.kind, d.subject_user_id
  )
  select u.id, u.event_id, u.user_id, u.kind, e.title, e.starts_at, e.timeout_at, pr.timezone,
         array(select t.token from device_tokens t
                where t.user_id = u.user_id and t.active order by t.last_seen desc),
         (select s.display_name from profiles s where s.id = u.subject_user_id)
    from u
    join events e    on e.id  = u.event_id
    join profiles pr on pr.id = u.user_id;
end $$;

-- p_tickets: [{ "token": "...", "ticket_id": "..." }]. p_error null = sucesso.
create function public.complete_push(p_delivery uuid, p_tickets jsonb default '[]', p_error text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_error is null then
    update push_deliveries
       set state = 'sent', sent_at = now(), tickets = coalesce(p_tickets, '[]'),
           locked_at = null, last_error = null
     where id = p_delivery and state = 'sending';
  else
    update push_deliveries
       set state      = case when attempts >= 5 then 'failed'::public.push_state else 'queued' end,
           not_before = now() + make_interval(mins => power(2, attempts)::int),
           tickets    = coalesce(p_tickets, tickets),
           last_error = left(p_error, 2000),
           locked_at  = null
     where id = p_delivery and state = 'sending';
  end if;
end $$;

-- =====================================================================
-- 11) PERMISSÕES
-- =====================================================================
-- No Supabase, funções novas em public ganham EXECUTE para anon e
-- authenticated por padrão: tudo é revogado e liberado um a um.
revoke all on function
  public.create_event(text, timestamptz, text, double precision, double precision, int, int, public.timeout_policy, text, int, public.end_mode),
  public.update_event(uuid, jsonb),
  public.cancel_event(uuid),
  public.finish_event(uuid),
  public.depart_late(uuid),
  public.get_invite(text),
  public.join_event(text, public.rsvp_status),
  public.set_rsvp(uuid, public.rsvp_status),
  public.set_readiness(uuid, public.readiness_status, numeric),
  public.register_push_token(text, public.push_platform),
  public.unregister_push_token(text),
  public.delete_my_account(),
  public.claim_due_jobs(int),
  public.finish_job(uuid, public.job_kind, text),
  public.run_alert(uuid),
  public.apply_timeout(uuid),
  public.claim_push_batch(int),
  public.complete_push(uuid, jsonb, text)
from public, anon, authenticated;

grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function
  public.create_event(text, timestamptz, text, double precision, double precision, int, int, public.timeout_policy, text, int, public.end_mode),
  public.update_event(uuid, jsonb),
  public.cancel_event(uuid),
  public.finish_event(uuid),
  public.depart_late(uuid),
  public.join_event(text, public.rsvp_status),
  public.set_rsvp(uuid, public.rsvp_status),
  public.set_readiness(uuid, public.readiness_status, numeric),
  public.register_push_token(text, public.push_platform),
  public.unregister_push_token(text),
  public.delete_my_account()
to authenticated;
grant execute on function
  public.claim_due_jobs(int),
  public.finish_job(uuid, public.job_kind, text),
  public.run_alert(uuid),
  public.apply_timeout(uuid),
  public.claim_push_batch(int),
  public.complete_push(uuid, jsonb, text)
to service_role;

-- Escrita só pelas funções (R-02, 10.2)
drop policy if exists events_insert on public.events;
drop policy if exists events_update on public.events;
drop policy if exists events_delete on public.events;
drop policy if exists dev_all       on public.device_tokens;

revoke insert, update, delete, truncate on
  public.events, public.event_participants, public.event_status_log,
  public.event_jobs, public.push_deliveries, public.device_tokens,
  public.external_connection_tokens
from anon, authenticated;
revoke select on
  public.event_jobs, public.push_deliveries, public.device_tokens, public.external_connection_tokens
from anon, authenticated;

-- Perfil: o usuário só altera nome, foto e fuso
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update
  using (id = auth.uid() and deleted_at is null)
  with check (id = auth.uid() and deleted_at is null);
revoke insert, update, delete, truncate on public.profiles from anon, authenticated;
grant update (display_name, avatar_url, timezone) on public.profiles to authenticated;

-- =====================================================================
-- 12) TEMPO REAL: o painel também assina events (cancelamento, horário)
-- =====================================================================
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'events') then
    alter publication supabase_realtime add table public.events;
  end if;
end $$;
