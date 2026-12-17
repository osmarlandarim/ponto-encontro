-- =====================================================================
-- Ponto · Migration 022 · Saída do grupo do ponto de encontro
-- Requer 001 a 021.
--
-- Depois de chegar no ponto, o celular vigia uma cerca de 1 km em volta
-- dele e, ao sair, chama mark_left_point. A localização nunca vem para cá:
-- só a saída.
--
-- O grupo conta como "saiu do ponto" (events.group_departed_at) no que vier
-- primeiro:
--   1) o organizador, ou o dono/admin do grupo que está no evento,
--      confirmado e que chegou no ponto, sai da cerca;
--   2) o organizador/admin toca em "Grupo saiu" (mark_group_departed);
--   3) sem eles, pelo menos metade de quem chegou saiu (mínimo 2 pessoas).
-- Depois disso a saída dos outros não é mais registrada: mark_left_point
-- não faz nada e o app para de vigiar a cerca.
--
-- Avisos (push):
--   - group_departed: na hora da saída, só para os confirmados que ainda
--     não chegaram (pendente, me preparando, a caminho ou sem resposta);
--   - group_departed_late: para quem chega no ponto depois da saída,
--     "O grupo saiu há 10 min". Os minutos são calculados no envio.
--
-- group_departed_by fica SEM chave estrangeira (mesmo motivo da 021).
-- Nulo: saída automática pela regra da metade.
-- Os valores novos do enum só aparecem dentro de funções plpgsql (ver 004).
-- =====================================================================

alter type public.push_kind add value if not exists 'group_departed';
alter type public.push_kind add value if not exists 'group_departed_late';

alter table public.events
  add column group_departed_at timestamptz,
  add column group_departed_by uuid;

alter table public.event_participants
  add column left_point_at timestamptz;

-- As leituras são liberadas por coluna (007)
grant select (group_departed_at, group_departed_by) on public.events to authenticated;
grant select (left_point_at) on public.event_participants to authenticated;

-- ---------- Regras ----------

-- Organizador, ou dono/admin do grupo que está no evento, e confirmado
create function private.is_event_leader(p_event uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.can_decide_poll(p_event, p_user)
     and exists (select 1 from event_participants p
                  where p.event_id = p_event and p.user_id = p_user and p.rsvp = 'confirmed');
$$;

-- Marca a saída do grupo e avisa quem ainda não chegou. Idempotente.
create function private.register_group_departure(p_event uuid, p_by uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_at timestamptz := now();
begin
  update events set group_departed_at = v_at, group_departed_by = p_by
   where id = p_event and group_departed_at is null and status = 'scheduled';
  if not found then return false; end if;

  insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id, payload)
  select p.event_id, p.user_id, 'group_departed', 'departed', p_by,
         jsonb_build_object('departed_at', v_at)
    from event_participants p join profiles pr on pr.id = p.user_id
   where p.event_id = p_event and p.rsvp = 'confirmed'
     and p.arrived_at is null and p.stopped_at is null
     and (p.readiness is null or p.readiness in ('pending','preparing','on_the_way','no_response'))
     and pr.deleted_at is null
  on conflict do nothing;
  return true;
end $$;

-- Depois da saída de p_user: o grupo saiu?
create function private.check_group_departure(p_event uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_left int; v_arrived int;
begin
  if private.is_event_leader(p_event, p_user) then
    return private.register_group_departure(p_event, p_user);
  end if;

  select count(*) filter (where left_point_at is not null), count(*)
    into v_left, v_arrived
    from event_participants
   where event_id = p_event and rsvp = 'confirmed' and arrived_at is not null;

  if v_left >= 2 and v_left * 2 >= v_arrived then
    return private.register_group_departure(p_event, null);
  end if;
  return false;
end $$;

-- ---------- Chamadas pelo app ----------

-- O celular saiu da cerca de 1 km do ponto. Devolve true se registrou.
create function public.mark_left_point(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
  v_par public.event_participants;
begin
  -- Trava o evento: duas saídas ao mesmo tempo não disparam a regra duas vezes
  select * into v_evt from events where id = p_event for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  select * into v_par from event_participants
   where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) then raise exception 'ERR_WINDOW_CLOSED'; end if;

  -- O grupo já saiu: não registra mais ninguém
  if v_evt.group_departed_at is not null then return false; end if;
  -- Só quem chegou no ponto e continua no evento
  if v_par.rsvp <> 'confirmed' or v_par.arrived_at is null or v_par.left_point_at is not null
     or v_par.stopped_at is not null or v_par.readiness is distinct from 'arrived' then
    return false;
  end if;

  update event_participants set left_point_at = now()
   where event_id = p_event and user_id = v_uid;
  perform private.check_group_departure(p_event, v_uid);
  return true;
end $$;

revoke all on function public.mark_left_point(uuid) from public, anon;
grant execute on function public.mark_left_point(uuid) to authenticated;

-- Botão "Grupo saiu" do organizador/admin (quando o GPS falha)
create function public.mark_group_departed(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
begin
  select * into v_evt from events where id = p_event for update;
  if not found or not private.is_event_leader(p_event, v_uid) then
    raise exception 'ERR_NOT_ORGANIZER';
  end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) then raise exception 'ERR_WINDOW_CLOSED'; end if;
  if now() < v_evt.alert_at then raise exception 'ERR_TOO_EARLY'; end if;
  perform private.register_group_departure(p_event, v_uid);   -- já saiu: não faz nada
end $$;

revoke all on function public.mark_group_departed(uuid) from public, anon;
grant execute on function public.mark_group_departed(uuid) to authenticated;

-- ---------- Quem chega depois que o grupo saiu ----------

create function private.notify_group_departed_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_at timestamptz;
begin
  select group_departed_at into v_at from events
   where id = new.event_id and status = 'scheduled';
  if v_at is null then return null; end if;

  insert into push_deliveries (event_id, user_id, kind, dedupe_key, payload)
  values (new.event_id, new.user_id, 'group_departed_late', 'late_arrival',
          jsonb_build_object('departed_at', v_at))
  on conflict do nothing;
  return null;
end $$;

create trigger trg_participant_arrived_after_departure
  after update of arrived_at on public.event_participants
  for each row
  when (old.arrived_at is null and new.arrived_at is not null)
  execute function private.notify_group_departed_late();

-- ---------- claim_push_batch ----------
-- Igual à última versão, mais:
--   - group_departed e group_departed_late vencem com o evento cancelado;
--   - group_departed é descartado se quem recebe já chegou, desistiu ou
--     parou antes do envio (quem chegou recebe o group_departed_late).
create or replace function public.claim_push_batch(p_limit integer default 100)
returns table (
  delivery_id    uuid,
  event_id       uuid,
  user_id        uuid,
  kind           public.push_kind,
  event_title    text,
  starts_at      timestamptz,
  timeout_at     timestamptz,
  timezone       text,
  tokens         text[],
  platforms      text[],
  subject_name   text,
  group_id       uuid,
  group_name     text,
  subject_status text,
  counts         jsonb,
  payload        jsonb
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- Travados há mais de 5 min voltam (pode gerar push duplicado se o envio
  -- chegou a acontecer antes da queda: risco aceito)
  update push_deliveries d set state = 'queued', locked_at = null
   where d.state = 'sending' and d.locked_at < now() - interval '5 minutes';

  -- Vencidos: prontidão ou convite depois do início ou de evento cancelado;
  -- avisos de evento cancelado; qualquer um depois do evento encerrar
  -- (o de emergência vale até 2 h depois do fim)
  update push_deliveries d set state = 'skipped', last_error = 'expired'
    from events e
   where e.id = d.event_id and d.state = 'queued'
     and (   (d.kind in ('readiness','event_invite') and (e.status = 'cancelled' or now() >= e.starts_at))
          or (d.kind in ('late_departure','status_update','poll_opened','poll_reminder','poll_result','poll_tie','finish_check','participant_stopped','group_departed','group_departed_late') and e.status = 'cancelled')
          or (d.kind <> 'emergency_view' and (e.status = 'finished' or now() >= e.ends_at))
          or (d.kind = 'emergency_view' and now() >= (case when e.status = 'finished' then least(e.finished_at, e.ends_at) else e.ends_at end) + interval '2 hours'));

  -- Já respondidos antes do envio
  update push_deliveries d set state = 'skipped', last_error = 'answered'
   where d.state = 'queued'
     and (   (d.kind = 'event_invite'
              and not exists (select 1 from event_participants p
                               where p.event_id = d.event_id and p.user_id = d.user_id
                                 and p.rsvp = 'invited'))
          -- item obrigatório que já saiu da lista, ou quem desistiu
          or (d.kind = 'required_added'
              and (   not exists (select 1 from event_required_items r
                                   where r.event_id = d.event_id and d.payload->'item_ids' ? r.id::text)
                   or not exists (select 1 from event_participants p
                                   where p.event_id = d.event_id and p.user_id = d.user_id
                                     and p.rsvp in ('confirmed','maybe'))))
          -- já finalizou ou parou; ou voltou atrás do "Parei no caminho"
          or (d.kind = 'finish_check'
              and not exists (select 1 from event_participants p
                               where p.event_id = d.event_id and p.user_id = d.user_id and private.still_out(p)))
          or (d.kind = 'participant_stopped'
              and not exists (select 1 from event_participants p
                               where p.event_id = d.event_id and p.user_id = d.subject_user_id
                                 and p.stopped_at is not null))
          -- grupo saiu: quem recebe já chegou, desistiu ou parou
          or (d.kind = 'group_departed'
              and not exists (select 1 from event_participants p
                               where p.event_id = d.event_id and p.user_id = d.user_id
                                 and p.rsvp = 'confirmed' and p.arrived_at is null and p.stopped_at is null
                                 and (p.readiness is null
                                      or p.readiness in ('pending','preparing','on_the_way','no_response'))))
          or (d.kind = 'friend_request'
              and not exists (select 1 from friendships f
                               where f.requester_id = d.subject_user_id and f.addressee_id = d.user_id
                                 and f.state = 'pending'))
          or (d.kind = 'group_invite'
              and not exists (select 1 from group_members m
                               where m.group_id = d.group_id and m.user_id = d.user_id
                                 and m.status = 'invited')));

  -- Aviso do grupo, em passos (cada um só olha o que sobrou do anterior):
  -- 1) quem recebe desligou, silenciou o evento ou não está mais nele
  update push_deliveries d set state = 'skipped', last_error = 'muted'
   where d.state = 'queued' and d.kind = 'status_update'
     and not exists (select 1 from event_participants p join profiles pr on pr.id = p.user_id
                      where p.event_id = d.event_id and p.user_id = d.user_id
                        and p.rsvp in ('confirmed','maybe') and p.readiness is distinct from 'cannot_go'
                        and not p.muted and pr.notify_group_updates);

  -- 2) a pessoa já mudou de status de novo, ou "A caminho" já saiu como "saiu atrasado"
  update push_deliveries d set state = 'skipped', last_error = 'superseded'
   where d.state = 'queued' and d.kind = 'status_update'
     and (   not exists (select 1 from event_participants s
                          where s.event_id = d.event_id and s.user_id = d.subject_user_id
                            and s.readiness = d.subject_status)
          or (d.subject_status = 'on_the_way'
              and exists (select 1 from push_deliveries l
                           where l.event_id = d.event_id and l.user_id = d.user_id
                             and l.kind = 'late_departure' and l.subject_user_id = d.subject_user_id)));

  -- 3) do mesmo evento, para a mesma pessoa, vai só o mais novo (com o resumo atual)
  update push_deliveries d set state = 'skipped', last_error = 'superseded'
   where d.state = 'queued' and d.kind = 'status_update'
     and exists (select 1 from push_deliveries n
                  where n.event_id = d.event_id and n.user_id = d.user_id
                    and n.kind = 'status_update' and n.state = 'queued'
                    and (n.created_at, n.id) > (d.created_at, d.id));

  -- Votação: apagada; convite e lembrete de quem já votou ou de votação fechada;
  -- empate já decidido; resultado trocado por uma decisão posterior
  update push_deliveries d set state = 'skipped', last_error = 'answered'
   where d.state = 'queued' and d.kind in ('poll_opened','poll_reminder','poll_result','poll_tie')
     and (   not exists (select 1 from polls p where p.id = (d.payload->>'poll_id')::uuid)
          or (d.kind in ('poll_opened','poll_reminder')
              and exists (select 1 from polls p where p.id = (d.payload->>'poll_id')::uuid
                            and (p.status <> 'open'
                                 or exists (select 1 from poll_votes v where v.poll_id = p.id and v.user_id = d.user_id))))
          or (d.kind = 'poll_tie'
              and exists (select 1 from polls p where p.id = (d.payload->>'poll_id')::uuid and p.winner_option_id is not null))
          or (d.kind = 'poll_result'
              and exists (select 1 from polls p where p.id = (d.payload->>'poll_id')::uuid
                            and p.winner_option_id is distinct from (d.payload->>'option_id')::uuid)));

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
    returning d.id, d.event_id, d.user_id, d.kind, d.subject_user_id, d.group_id, d.subject_status, d.payload
  )
  select u.id, u.event_id, u.user_id, u.kind, e.title, e.starts_at, e.timeout_at, pr.timezone,
         tk.tokens, tk.platforms,
         (select s.display_name from profiles s where s.id = u.subject_user_id),
         u.group_id, g.name,
         u.subject_status::text,
         case when u.kind = 'status_update' then
           (select coalesce(jsonb_object_agg(x.readiness, x.n), '{}')
              from (select p.readiness, count(*) as n from event_participants p
                     where p.event_id = u.event_id and p.rsvp = 'confirmed' and p.readiness is not null and p.stopped_at is null
                     group by p.readiness) x)
         end,
         case when u.kind = 'event_invite' then
           jsonb_strip_nulls(jsonb_build_object(
             'polls', (select jsonb_agg(p.title order by p.created_at) from polls p
                        where p.event_id = u.event_id and p.status = 'open' and p.closes_at > now()),
             'required', (select jsonb_agg(r.label order by r.position) from event_required_items r
                           where r.event_id = u.event_id)))
         when u.kind = 'readiness' then
           (select jsonb_build_object('list_done', count(*) filter (where l.done), 'list_total', count(*),
                                      'missing', coalesce(jsonb_agg(l.label order by l.position) filter (where l.required and not l.done), '[]'))
              from (select r.label, r.position, true as required,
                           exists (select 1 from event_required_checks k where k.item_id = r.id and k.user_id = u.user_id) as done
                      from event_required_items r where r.event_id = u.event_id
                    union all
                    select i.label, i.position, false, i.checked
                      from event_packing_items i where i.event_id = u.event_id and i.user_id = u.user_id) l
            having count(*) > 0)
         when u.kind = 'required_added' then
           (select jsonb_build_object('items', jsonb_agg(r.label order by r.position)) from event_required_items r
             where r.event_id = u.event_id and u.payload->'item_ids' ? r.id::text)
         else u.payload end
    from u
    join profiles pr     on pr.id = u.user_id
    left join events e   on e.id  = u.event_id
    left join groups g   on g.id  = u.group_id
    cross join lateral (
      select coalesce(array_agg(t.token order by t.last_seen desc), '{}')          as tokens,
             coalesce(array_agg(t.platform::text order by t.last_seen desc), '{}') as platforms
        from device_tokens t
       where t.user_id = u.user_id and t.active
    ) tk;
end $$;
