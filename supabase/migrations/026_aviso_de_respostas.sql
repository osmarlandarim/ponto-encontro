-- 026: aviso de respostas ao convite (R-28).
-- Quem lidera o evento (organizador e, em evento de grupo, dono e admins do
-- grupo que estão no evento: private.can_decide_poll) recebe um push quando
-- alguém responde Vou, Talvez ou Não vou, inclusive pelo link ou pelos botões
-- da notificação. Respostas em sequência viram um push só: a primeira abre um
-- push com 2 min de espera e as seguintes entram nele (payload.answers, uma
-- por pessoa, a última resposta vale). Só até o início do evento.
-- Chave no Perfil: profiles.notify_rsvp_updates (ligada por padrão); o sino
-- do painel (event_participants.muted) também silencia.

alter type public.push_kind add value if not exists 'rsvp_update';

alter table public.profiles
  add column if not exists notify_rsvp_updates boolean not null default true;
grant update (notify_rsvp_updates) on public.profiles to authenticated;

-- ------------------------------------------------------------------ fila
create or replace function private.queue_rsvp_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_evt public.events;
  r     record;
begin
  if new.kind <> 'rsvp' or new.source <> 'user'
     or new.to_rsvp not in ('confirmed', 'maybe', 'declined') then
    return new;
  end if;
  select * into v_evt from events where id = new.event_id;
  if not found or v_evt.status <> 'scheduled' or now() >= v_evt.starts_at then return new; end if;

  for r in
    select pr.id as user_id
      from profiles pr
     where pr.deleted_at is null and pr.notify_rsvp_updates
       and pr.id <> new.user_id
       and pr.id in (select v_evt.organizer_id
                     union
                     select m.user_id from group_members m
                      where m.group_id = v_evt.group_id and m.status = 'active' and m.role in ('owner', 'admin'))
       and private.can_decide_poll(new.event_id, pr.id)
  loop
    -- Já tem um esperando: a resposta entra nele
    update push_deliveries d
       set payload = jsonb_set(coalesce(d.payload, '{}'), array['answers', new.user_id::text],
                               to_jsonb(new.to_rsvp::text), true)
     where d.event_id = new.event_id and d.user_id = r.user_id
       and d.kind = 'rsvp_update' and d.state = 'queued';
    if not found then
      insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id, not_before, payload)
      values (new.event_id, r.user_id, 'rsvp_update',
              'rsvp:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
              new.user_id, now() + interval '2 minutes',
              jsonb_build_object('answers', jsonb_build_object(new.user_id::text, new.to_rsvp::text)))
      on conflict do nothing;
    end if;
  end loop;
  return new;
end $$;

revoke all on function private.queue_rsvp_update() from public, anon, authenticated;

drop trigger if exists trg_status_log_rsvp_update on public.event_status_log;
create trigger trg_status_log_rsvp_update
  after insert on public.event_status_log
  for each row execute function private.queue_rsvp_update();

-- ------------------------------------------------------------------ envio
-- claim_push_batch (versão da 025): três trechos.
-- 1) vence no início ou com o evento cancelado, como o convite;
-- 2) não sai para quem desligou a chave, silenciou o evento ou deixou de liderar;
-- 3) o payload leva o nome e a resposta de cada um e a contagem atual.
-- Troca só esses trechos, para não copiar a função inteira de novo.
do $$
declare
  v_def text := pg_get_functiondef('public.claim_push_batch(integer)'::regprocedure);
  v_trechos text[][] := array[
    array[$a$(d.kind in ('readiness','event_invite') and$a$,
          $a$(d.kind in ('readiness','event_invite','rsvp_update') and$a$],
    array[$a$  -- Votação$a$,
          $a$  -- Respostas ao convite (026): chave desligada, evento silenciado ou não lidera mais
  update push_deliveries d set state = 'skipped', last_error = 'muted'
   where d.state = 'queued' and d.kind = 'rsvp_update'
     and (   not exists (select 1 from profiles pr where pr.id = d.user_id and pr.notify_rsvp_updates)
          or exists (select 1 from event_participants p where p.event_id = d.event_id and p.user_id = d.user_id and p.muted)
          or not private.can_decide_poll(d.event_id, d.user_id));

  -- Votação$a$],
    array[$a$         when u.kind = 'readiness' then$a$,
          $a$         when u.kind = 'rsvp_update' then
           jsonb_build_object(
             'answers', (select coalesce(jsonb_agg(jsonb_build_object('name', s.display_name, 'rsvp', a.value)
                                                   order by s.display_name), '[]')
                           from jsonb_each_text(coalesce(u.payload->'answers', '{}')) a
                           join profiles s on s.id = a.key::uuid),
             'rsvp_counts', (select coalesce(jsonb_object_agg(x.rsvp::text, x.n), '{}')
                               from (select p.rsvp, count(*) as n from event_participants p
                                      where p.event_id = u.event_id group by p.rsvp) x))
         when u.kind = 'readiness' then$a$]
  ];
  i int;
begin
  for i in 1 .. array_length(v_trechos, 1) loop
    if (length(v_def) - length(replace(v_def, v_trechos[i][1], ''))) / length(v_trechos[i][1]) <> 1 then
      raise exception 'claim_push_batch mudou: trecho % não encontrado uma única vez', i;
    end if;
    v_def := replace(v_def, v_trechos[i][1], v_trechos[i][2]);
  end loop;
  execute v_def;
end $$;
