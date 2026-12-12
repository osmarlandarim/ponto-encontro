-- 015 · Chegada e fim automáticos pela localização (SPEC P19)
--
-- O celular vigia as cercas (ponto de encontro com pino e lugar de saída) e
-- só chama o servidor quando uma é cruzada. A localização nunca vem para cá:
-- só a mudança de status, com origem 'geofence'.
--
-- set_readiness ganha p_auto. Com ele:
--   - só 'arrived' e 'finished' são aceitos;
--   - não mexe em quem já está à frente ou desistiu (vira no-op, sem erro):
--       arrived  só a partir de pending, preparing, on_the_way ou no_response;
--       finished só a partir de on_the_way ou arrived;
--   - nunca grava km.
-- A função passa a devolver true quando mudou o status.

alter type public.status_source add value if not exists 'geofence';

drop function public.set_readiness(uuid, public.readiness_status, numeric);

create function public.set_readiness(
  p_event       uuid,
  p_status      public.readiness_status,
  p_distance_km numeric default null,
  p_auto        boolean default false
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_par public.event_participants;
  v_evt public.events;
  v_km  numeric;
  v_src public.status_source := case when p_auto then 'geofence' else 'user' end;
begin
  if p_status is null or p_status in ('pending','no_response') then
    raise exception 'ERR_INVALID_TRANSITION';                          -- R-ST1
  end if;
  if p_auto and (p_status not in ('arrived','finished') or p_distance_km is not null) then
    raise exception 'ERR_INVALID_TRANSITION';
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

  -- Automático: só avança, nunca passa por cima do que a pessoa marcou
  if p_auto then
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
     and (v_par.readiness is null or v_par.readiness not in ('on_the_way','arrived','finished')) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  -- Reenviar "Finalizei" com km corrige a distância
  if v_par.readiness = p_status and not (p_status = 'finished' and v_km is not null) then
    return false;
  end if;

  update event_participants
     set readiness            = p_status,
         readiness_source     = v_src,
         readiness_updated_at = now(),
         arrived_at  = case when p_status = 'arrived' then coalesce(arrived_at, now()) else arrived_at end,
         finished_at = case when p_status = 'finished' then coalesce(finished_at, now()) end,
         distance_km = case when p_status = 'finished' then coalesce(v_km, distance_km) end
   where event_id = p_event and user_id = v_uid;

  if v_par.readiness is distinct from p_status then
    insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
    values (p_event, v_uid, 'readiness', v_par.readiness, p_status, v_src);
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

revoke all on function public.set_readiness(uuid, public.readiness_status, numeric, boolean) from public, anon;
grant execute on function public.set_readiness(uuid, public.readiness_status, numeric, boolean) to authenticated;

-- Aviso do grupo (9.1.2) também para a chegada automática. A condição usa
-- só valores antigos do enum (o novo não pode aparecer fora de plpgsql na
-- mesma transação em que foi criado).
drop trigger trg_participant_status_update on public.event_participants;

create trigger trg_participant_status_update
  after update of readiness on public.event_participants
  for each row
  when (new.readiness_source not in ('timeout','system')
        and new.readiness in ('preparing','on_the_way','arrived','cannot_go')
        and old.readiness is distinct from new.readiness)
  execute function private.notify_status_update();
