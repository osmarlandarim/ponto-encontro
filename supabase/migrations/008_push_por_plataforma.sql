-- =====================================================================
-- Ponto · Migration 008 · claim_push_batch devolve a plataforma de cada token
--
-- No Android, push com título/corpo é desenhado pelo sistema com o app
-- fechado e ignora a categoria: os 4 botões não aparecem. O push de
-- prontidão para Android passa a ir só com dados, e o app monta a
-- notificação com os botões. Para isso o worker precisa saber a plataforma
-- de cada token: nova coluna platforms, na mesma ordem de tokens.
-- =====================================================================

drop function public.claim_push_batch(int);

create function public.claim_push_batch(p_limit int default 100)
returns table (
  delivery_id  uuid,
  event_id     uuid,          -- nulo em friend_request e group_invite
  user_id      uuid,
  kind         public.push_kind,
  event_title  text,
  starts_at    timestamptz,
  timeout_at   timestamptz,
  timezone     text,
  tokens       text[],
  platforms    text[],        -- 'ios' | 'android', na mesma ordem de tokens
  subject_name text,          -- quem saiu (late_departure), quem convidou ou pediu amizade
  group_id     uuid,
  group_name   text           -- group_invite
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- Travados há mais de 5 min voltam (pode gerar push duplicado se o envio
  -- chegou a acontecer antes da queda: risco aceito)
  update push_deliveries d set state = 'queued', locked_at = null
   where d.state = 'sending' and d.locked_at < now() - interval '5 minutes';

  -- Vencidos: prontidão ou convite depois do início ou de evento cancelado;
  -- "saiu atrasado" de evento cancelado; qualquer um depois do evento encerrar
  update push_deliveries d set state = 'skipped', last_error = 'expired'
    from events e
   where e.id = d.event_id and d.state = 'queued'
     and (   (d.kind in ('readiness','event_invite') and (e.status = 'cancelled' or now() >= e.starts_at))
          or (d.kind = 'late_departure' and e.status = 'cancelled')
          or e.status = 'finished' or now() >= e.ends_at);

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
    returning d.id, d.event_id, d.user_id, d.kind, d.subject_user_id, d.group_id
  )
  select u.id, u.event_id, u.user_id, u.kind, e.title, e.starts_at, e.timeout_at, pr.timezone,
         tk.tokens, tk.platforms,
         (select s.display_name from profiles s where s.id = u.subject_user_id),
         u.group_id, g.name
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
