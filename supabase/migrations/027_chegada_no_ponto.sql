-- 027: chegada no ponto (29/12/2026, depois do pedal do Shopping Jockey).
--
-- 1) O aviso "fulano chegou no ponto" passa a dizer o lugar do ponto
--    (events.location_name). Antes só trazia o título do evento, que no pedal
--    era o destino ("Praça Quatro Barras") e confundiu quem leu.
-- 2) Diagnóstico da marcação automática: quando alguém marca "No ponto" na mão,
--    o app manda a distância até o pino (só os metros, nunca a posição), a
--    precisão do GPS e se a marcação automática estava ligada. Serve para saber
--    se a cerca não disparou porque o pino está longe de onde o grupo para ou
--    porque o Android demorou. Ninguém lê pelo app: só o dono do projeto, no banco.

-- ------------------------------------------------------------------ 2) diagnóstico
create table public.arrival_checks (
  event_id    uuid not null references public.events(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  meters      int check (meters between 0 and 100000),
  accuracy_m  int check (accuracy_m between 0 and 100000),
  auto_on     boolean not null,
  background  boolean not null,
  had_fence   boolean not null,
  created_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.arrival_checks enable row level security;   -- sem políticas: só pela função
revoke all on public.arrival_checks from anon, authenticated;

create or replace function public.note_arrival_check(
  p_event uuid, p_meters int, p_accuracy int, p_auto_on boolean, p_background boolean, p_had_fence boolean
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'ERR_NOT_ALLOWED'; end if;
  -- Só de quem está "No ponto" neste evento; uma vez por pessoa e evento
  if not exists (select 1 from event_participants p
                  where p.event_id = p_event and p.user_id = auth.uid() and p.readiness = 'arrived') then
    return;
  end if;
  insert into arrival_checks (event_id, user_id, meters, accuracy_m, auto_on, background, had_fence)
  values (p_event, auth.uid(),
          case when p_meters between 0 and 100000 then p_meters end,
          case when p_accuracy between 0 and 100000 then p_accuracy end,
          coalesce(p_auto_on, false), coalesce(p_background, false), coalesce(p_had_fence, false))
  on conflict (event_id, user_id) do nothing;
end $$;
revoke execute on function public.note_arrival_check(uuid, int, int, boolean, boolean, boolean) from public, anon;
grant execute on function public.note_arrival_check(uuid, int, int, boolean, boolean, boolean) to authenticated;

-- ------------------------------------------------------------------ 1) lugar no aviso
-- claim_push_batch (versão da 026): um trecho a mais no payload. Só o aviso de
-- chegada leva o lugar; os outros status ficam como estão.
do $$
declare
  v_def text := pg_get_functiondef('public.claim_push_batch(integer)'::regprocedure);
  v_de  text := $a$         when u.kind = 'rsvp_update' then$a$;
  v_para text := $a$         when u.kind = 'status_update' and u.subject_status = 'arrived' then
           coalesce(u.payload, '{}') || jsonb_strip_nulls(jsonb_build_object('place', nullif(btrim(e.location_name), '')))
         when u.kind = 'rsvp_update' then$a$;
begin
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then
    raise exception 'claim_push_batch mudou: trecho não encontrado uma única vez';
  end if;
  execute replace(v_def, v_de, v_para);
end $$;
