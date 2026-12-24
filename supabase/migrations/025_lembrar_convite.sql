-- 025: lembrar o convite (R-27).
-- Quem lidera o evento (organizador e, em evento de grupo, dono e admins do
-- grupo: private.can_decide_poll) pode mandar de novo o push do convite para
-- quem ainda não respondeu (rsvp = 'invited'), uma pessoa ou todas de uma vez.
-- O lembrete é o mesmo push event_invite, com os botões Vou / Talvez / Não vou,
-- e por isso funciona em qualquer versão do app; muda só o título ("está
-- esperando sua resposta"), pelo payload {"reminder": true}.
-- Limites, contra insistência: 1 h desde o convite ou o último lembrete, e no
-- máximo 3 lembretes por pessoa por evento. Só antes do início.

-- ------------------------------------------------------------------ lembrar
create or replace function public.remind_invite(p_event uuid, p_user uuid default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
  v_n   int;
begin
  select * into v_evt from events where id = p_event;
  if not found or not private.can_decide_poll(p_event, v_uid) then raise exception 'ERR_NOT_ALLOWED'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if now() >= v_evt.starts_at then raise exception 'ERR_EVENT_PAST'; end if;
  if p_user is not null and not exists (
       select 1 from event_participants p
        where p.event_id = p_event and p.user_id = p_user and p.rsvp = 'invited') then
    raise exception 'ERR_NOT_INVITED';
  end if;

  with alvo as (
    select p.user_id
      from event_participants p
      join profiles pr on pr.id = p.user_id and pr.deleted_at is null
      left join lateral (
        select max(d.created_at) as ultimo,
               count(*) filter (where d.dedupe_key like 'remind:%') as lembretes
          from push_deliveries d
         where d.event_id = p_event and d.user_id = p.user_id and d.kind = 'event_invite'
      ) h on true
     where p.event_id = p_event and p.rsvp = 'invited'
       and p.user_id <> v_uid
       and (p_user is null or p.user_id = p_user)
       and coalesce(h.lembretes, 0) < 3
       and (h.ultimo is null or h.ultimo <= now() - interval '1 hour')
  ), ins as (
    insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id, payload)
    select p_event, a.user_id, 'event_invite',
           'remind:' || floor(extract(epoch from clock_timestamp()))::bigint, v_uid, '{"reminder": true}'
      from alvo a
    on conflict do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end $$;

revoke all on function public.remind_invite(uuid, uuid) from public, anon;
grant execute on function public.remind_invite(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------ situação
-- Para o painel: de quem ainda não respondeu, quando foi o último convite ou
-- lembrete, quantos lembretes já foram e a partir de quando dá para lembrar.
-- Só para quem pode lembrar; para os outros, vazio.
create or replace function public.invite_reminders(p_event uuid)
returns table (user_id uuid, last_sent_at timestamptz, reminders int, next_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.user_id, h.ultimo, coalesce(h.lembretes, 0)::int,
         case when coalesce(h.lembretes, 0) >= 3 then null
              else greatest(coalesce(h.ultimo + interval '1 hour', now()), now()) end
    from event_participants p
    left join lateral (
      select max(d.created_at) as ultimo,
             count(*) filter (where d.dedupe_key like 'remind:%') as lembretes
        from push_deliveries d
       where d.event_id = p.event_id and d.user_id = p.user_id and d.kind = 'event_invite'
    ) h on true
   where p.event_id = p_event and p.rsvp = 'invited'
     and private.can_decide_poll(p_event, auth.uid());
$$;

revoke all on function public.invite_reminders(uuid) from public, anon;
grant execute on function public.invite_reminders(uuid) to authenticated;

-- ------------------------------------------------------------------ fila
-- claim_push_batch monta o payload do event_invite na hora (votações e
-- obrigatórios) e ignorava o gravado; agora leva também o "reminder" do
-- lembrete. Troca só esse trecho da versão em uso (última: 022), para não
-- copiar a função inteira de novo.
do $$
declare
  v_def  text := pg_get_functiondef('public.claim_push_batch(integer)'::regprocedure);
  v_de   text := $t$'required', (select jsonb_agg(r.label order by r.position) from event_required_items r$t$;
  v_para text := $t$'reminder', case when u.payload ? 'reminder' then true end,
             'required', (select jsonb_agg(r.label order by r.position) from event_required_items r$t$;
begin
  if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then
    raise exception 'claim_push_batch mudou: trecho do event_invite não encontrado uma única vez';
  end if;
  execute replace(v_def, v_de, v_para);
end $$;
