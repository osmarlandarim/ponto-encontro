-- =====================================================================
-- Ponto · Migration 011 · Tirar um evento da minha lista
-- Requer 001 a 010.
--
-- "Excluir" na lista de eventos não apaga nada: esconde o evento só para
-- quem pediu (event_participants.hidden). O histórico dos outros continua.
-- O app combina com cancel_event (organizador) ou set_rsvp 'declined'
-- (convidado) quando o evento ainda não começou.
-- =====================================================================

alter table public.event_participants
  add column hidden boolean not null default false;

create function public.set_event_hidden(p_event uuid, p_hidden boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if p_hidden is null then raise exception 'ERR_INVALID_INPUT'; end if;
  update event_participants set hidden = p_hidden
   where event_id = p_event and user_id = v_uid;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
end $$;
revoke all on function public.set_event_hidden(uuid, boolean) from public, anon;
grant execute on function public.set_event_hidden(uuid, boolean) to authenticated;
