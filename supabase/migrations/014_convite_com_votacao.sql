-- =====================================================================
-- Ponto · Migration 014 · Convite avisa da votação aberta (SPEC P17)
-- Requer 013.
--
-- O push de convite (event_invite) leva, em payload.polls, os títulos das
-- votações abertas do evento, calculados na hora do envio: vale também
-- para quem é convidado depois que a votação foi criada. O texto fica
-- "Pedal, sáb. 07:00. Tem votação: Rota. Você vai?".
-- =====================================================================

drop function public.claim_push_batch(int);

create function public.claim_push_batch(p_limit int default 100)
returns table (
  delivery_id    uuid,
  event_id       uuid,          -- nulo em friend_request e group_invite
  user_id        uuid,
  kind           public.push_kind,
  event_title    text,
  starts_at      timestamptz,
  timeout_at     timestamptz,
  timezone       text,
  tokens         text[],
  platforms      text[],        -- 'ios' | 'android', na mesma ordem de tokens
  subject_name   text,          -- quem saiu (late_departure), quem convidou, pediu amizade ou mudou de status
  group_id       uuid,
  group_name     text,          -- group_invite
  subject_status text,          -- status_update: o status de quem mudou
  counts         jsonb,         -- status_update: confirmados por status, ex. {"on_the_way": 3}
  payload        jsonb          -- votação: poll_id, title, closes_at, label, votes, manual, no_votes; convite: polls (títulos abertos)
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- Travados há mais de 5 min voltam (pode gerar push duplicado se o envio
  -- chegou a acontecer antes da queda: risco aceito)
  update push_deliveries d set state = 'queued', locked_at = null
   where d.state = 'sending' and d.locked_at < now() - interval '5 minutes';

  -- Vencidos: prontidão ou convite depois do início ou de evento cancelado;
  -- do evento encerrar (o de emergência vale até 2 h depois do fim)
  -- do evento encerrar
  update push_deliveries d set state = 'skipped', last_error = 'expired'
    from events e
   where e.id = d.event_id and d.state = 'queued'
     and (   (d.kind in ('readiness','event_invite') and (e.status = 'cancelled' or now() >= e.starts_at))
          or (d.kind in ('late_departure','status_update','poll_opened','poll_reminder','poll_result','poll_tie') and e.status = 'cancelled')
          or (d.kind <> 'emergency_view' and (e.status = 'finished' or now() >= e.ends_at))
          or (d.kind = 'emergency_view' and now() >= (case when e.status = 'finished' then least(e.finished_at, e.ends_at) else e.ends_at end) + interval '2 hours'));

  -- Já respondidos antes do envio
  update push_deliveries d set state = 'skipped', last_error = 'answered'
   where d.state = 'queued'
     and (   (d.kind = 'event_invite'
              and not exists (select 1 from event_participants p
                               where p.event_id = d.event_id and p.user_id = d.user_id
                                 and p.rsvp = 'invited'))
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
                     where p.event_id = u.event_id and p.rsvp = 'confirmed' and p.readiness is not null
                     group by p.readiness) x)
         end,
         case when u.kind = 'event_invite' then
           (select jsonb_build_object('polls', jsonb_agg(p.title order by p.created_at))
              from polls p
             where p.event_id = u.event_id and p.status = 'open' and p.closes_at > now()
            having count(*) > 0)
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

revoke all on function public.claim_push_batch(int) from public, anon, authenticated;
grant execute on function public.claim_push_batch(int) to service_role;
