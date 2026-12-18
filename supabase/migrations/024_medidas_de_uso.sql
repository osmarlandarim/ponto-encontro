-- 024 · Medidas de uso (SPEC P23, parte 1): só os campos que precisam começar
-- a ser gravados antes da tela de administração existir. Nada aqui identifica
-- mais do que o banco já sabe; a tela vai mostrar só números agregados.
--   1. event_status_log.channel: por onde o status foi marcado (meta do MVP);
--   2. profiles.last_active_on: o dia (sem hora) em que a pessoa abriu o app;
--   3. device_tokens.app_version e update_id: versão (APK e EAS Update) de cada aparelho;
--   4. forecast_calls: buscas na Open-Meteo por dia (limite gratuito).
-- Compatível com o app 0.2.1: os parâmetros novos são opcionais.

-- ---------- 1. Canal do status ----------
alter table public.event_status_log
  add column if not exists channel text
  check (channel in ('app', 'push_action', 'auto'));
comment on column public.event_status_log.channel is
  'Por onde o status foi marcado: app (botão no painel), push_action (botão da notificação), auto (localização, P19). Nulo antes da 024 e nas mudanças do sistema.';

drop function if exists public.set_readiness(uuid, public.readiness_status, numeric, boolean);

create function public.set_readiness(
  p_event uuid,
  p_status public.readiness_status,
  p_distance_km numeric default null,
  p_auto boolean default false,
  p_channel text default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_par public.event_participants;
  v_evt public.events;
  v_km  numeric;
  v_src public.status_source := case when p_auto then 'geofence' else 'user' end;
  -- O automático é sempre 'auto'; canal desconhecido fica nulo em vez de recusar o status
  v_canal text := case when p_auto then 'auto'
                       when p_channel in ('app', 'push_action') then p_channel end;
begin
  if p_status is null or p_status in ('pending','no_response') then
    raise exception 'ERR_INVALID_TRANSITION';                          -- R-ST1
  end if;
  if p_auto and (p_status not in ('on_the_way','arrived','finished') or p_distance_km is not null) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  select * into v_par from event_participants
   where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  if v_par.rsvp <> 'confirmed' then raise exception 'ERR_NOT_CONFIRMED'; end if;

  select * into v_evt from events where id = p_event;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if now() < v_evt.alert_at and v_par.readiness is null then
    raise exception 'ERR_WINDOW_CLOSED';                               -- P11
  end if;
  if private.event_ended(v_evt) then
    if now() >= private.late_finish_until(v_evt)
       or p_status not in ('on_the_way','arrived','finished')
       or v_par.readiness is null or v_par.readiness = 'cannot_go'
       or (v_par.readiness = 'finished' and p_status <> 'finished') then
      raise exception 'ERR_WINDOW_CLOSED';
    end if;
    if p_auto and not private.still_out(v_par) then return false; end if;
  end if;

  -- Automático: só avança, nunca passa por cima do que a pessoa marcou
  if p_auto then
    if v_par.stopped_at is not null then return false; end if;
    if p_status = 'on_the_way' and v_par.readiness is distinct from 'preparing' then
      return false;
    end if;
    if p_status = 'arrived'
       and (v_par.readiness is null or v_par.readiness not in ('pending','preparing','on_the_way','no_response')) then
      return false;
    end if;
    if p_status = 'finished'
       and (v_par.readiness is null or v_par.readiness not in ('on_the_way','arrived')) then
      return false;
    end if;
  end if;

  if p_distance_km is not null then
    if p_status <> 'finished' then raise exception 'ERR_INVALID_DISTANCE'; end if;
    v_km := round(p_distance_km, 1);
    if v_km <= 0 or v_km > 500 then raise exception 'ERR_INVALID_DISTANCE'; end if;
  end if;

  -- R-ST3
  if p_status = 'finished'
     and (v_par.readiness is null
          or v_par.readiness not in ('preparing','on_the_way','arrived','finished')
          or (v_par.readiness = 'preparing' and now() < v_evt.starts_at)) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  -- Reenviar "Finalizei" com km corrige a distância; na mão, desfaz o "Parei"
  -- e troca a confirmação de quem encerrou pela da própria pessoa
  if v_par.readiness = p_status and v_par.stopped_at is null
     and (p_auto or v_par.confirmed_by is null)
     and not (p_status = 'finished' and v_km is not null) then
    return false;
  end if;

  update event_participants
     set readiness            = p_status,
         readiness_source     = v_src,
         readiness_updated_at = now(),
         arrived_at   = case when p_status = 'arrived' then coalesce(arrived_at, now()) else arrived_at end,
         finished_at  = case when p_status = 'finished' then coalesce(finished_at, now()) end,
         distance_km  = case when p_status = 'finished' then coalesce(v_km, distance_km) end,
         stopped_at   = null,
         stop_note    = null,
         confirmed_by = null
   where event_id = p_event and user_id = v_uid;

  if v_par.readiness is distinct from p_status then
    insert into event_status_log (event_id, user_id, kind, from_status, to_status, source, channel)
    values (p_event, v_uid, 'readiness', v_par.readiness, p_status, v_src, v_canal);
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
  return true;
end $$;

revoke all on function public.set_readiness(uuid, public.readiness_status, numeric, boolean, text) from public, anon;
grant execute on function public.set_readiness(uuid, public.readiness_status, numeric, boolean, text) to authenticated;

-- ---------- 2. Pessoa ativa ----------
alter table public.profiles add column if not exists last_active_on date;
comment on column public.profiles.last_active_on is
  'Último dia (no fuso da pessoa, sem hora) em que ela abriu o app. Só para contar pessoas ativas (P23).';

create or replace function public.mark_active()
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  -- No máximo uma escrita por dia
  update profiles p
     set last_active_on = (now() at time zone p.timezone)::date
   where p.id = v_uid
     and p.last_active_on is distinct from (now() at time zone p.timezone)::date;
end $$;
revoke all on function public.mark_active() from public, anon;
grant execute on function public.mark_active() to authenticated;

-- ---------- 3. Versão do app por aparelho ----------
alter table public.device_tokens
  add column if not exists app_version text check (char_length(app_version) <= 32),
  add column if not exists update_id text check (char_length(update_id) <= 64);
comment on column public.device_tokens.app_version is 'Versão do APK/app no aparelho, ex.: 0.3.0 (5). Gravada a cada registro do token (P23).';
comment on column public.device_tokens.update_id is 'EAS Update rodando no aparelho; nulo se for o código que veio no APK (P23).';

drop function if exists public.register_push_token(text, public.push_platform);

create function public.register_push_token(
  p_token text,
  p_platform public.push_platform,
  p_app_version text default null,
  p_update_id text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if p_token is null or char_length(p_token) not between 10 and 512 or p_platform is null then
    raise exception 'ERR_INVALID_TOKEN';
  end if;
  insert into device_tokens (user_id, token, platform, active, last_seen, app_version, update_id)
  values (v_uid, p_token, p_platform, true, now(), left(p_app_version, 32), left(p_update_id, 64))
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, active = true, last_seen = now(),
        -- App antigo (sem os parâmetros) não apaga a versão já gravada
        app_version = coalesce(excluded.app_version, device_tokens.app_version),
        -- Com versão informada, o update vale como veio (nulo = código do APK)
        update_id = case when excluded.app_version is null then device_tokens.update_id else excluded.update_id end;
end $$;
revoke all on function public.register_push_token(text, public.push_platform, text, text) from public, anon;
grant execute on function public.register_push_token(text, public.push_platform, text, text) to authenticated;

-- ---------- 4. Buscas na Open-Meteo por dia ----------
create table if not exists public.forecast_calls (
  day   date primary key,
  calls integer not null default 0 check (calls >= 0)
);
comment on table public.forecast_calls is
  'Buscas na Open-Meteo por dia (UTC), para comparar com o limite gratuito de 10 mil (P21/P23). Só service_role.';
alter table public.forecast_calls enable row level security;   -- sem policies: só service_role
revoke all on table public.forecast_calls from public, anon, authenticated;
grant select, insert, update, delete on table public.forecast_calls to service_role;

create or replace function public.count_forecast_call()
returns void language sql security definer set search_path = public as $$
  insert into forecast_calls (day, calls) values ((now() at time zone 'utc')::date, 1)
  on conflict (day) do update set calls = forecast_calls.calls + 1;
$$;
revoke all on function public.count_forecast_call() from public, anon, authenticated;
grant execute on function public.count_forecast_call() to service_role;
