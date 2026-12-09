-- =====================================================================
-- Ponto · Migration 002 · Status opcional "Finalizei" + distância informada
-- Requer a migration 001. Não altera dados existentes.
-- A distância é informada pelo próprio usuário: não vem do Strava.
-- =====================================================================

-- Novo status, depois de "arrived". Participar dele é opcional:
-- quem não tocar em "Finalizei" continua com o último status.
alter type public.readiness_status add value if not exists 'finished' after 'arrived';

alter table public.event_participants
  add column if not exists finished_at  timestamptz,
  add column if not exists distance_km  numeric(6,2)
    check (distance_km is null or (distance_km > 0 and distance_km <= 1000));

-- Substitui a função anterior por uma versão com distância opcional
drop function if exists public.set_readiness(uuid, public.readiness_status);

create function public.set_readiness(
  p_event       uuid,
  p_status      public.readiness_status,
  p_distance_km numeric default null     -- só vale para 'finished'
) returns void
language plpgsql security definer set search_path = public as $$
declare v_old public.readiness_status;
begin
  if p_status in ('pending','no_response') then
    raise exception 'status não permitido para o usuário';
  end if;

  select readiness into v_old from event_participants
   where event_id = p_event and user_id = auth.uid() for update;
  if not found then raise exception 'não é participante'; end if;

  -- Reenviar "Finalizei" permite corrigir ou informar a distância depois
  if v_old = p_status and not (p_status = 'finished' and p_distance_km is not null) then
    return;
  end if;

  update event_participants
     set readiness            = p_status,
         readiness_source     = 'user',
         readiness_updated_at = now(),
         arrived_at  = case when p_status = 'arrived'  then coalesce(arrived_at, now())  else arrived_at end,
         finished_at = case when p_status = 'finished' then coalesce(finished_at, now()) else finished_at end,
         distance_km = case when p_status = 'finished' then p_distance_km else distance_km end
   where event_id = p_event and user_id = auth.uid();

  if v_old is distinct from p_status then
    insert into event_status_log (event_id, user_id, from_status, to_status, source)
    values (p_event, auth.uid(), v_old, p_status, 'user');
  end if;
end $$;

grant execute on function public.set_readiness(uuid, public.readiness_status, numeric) to authenticated;
