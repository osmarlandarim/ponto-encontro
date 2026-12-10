-- =====================================================================
-- Ponto · Migration 009 · Avisos do grupo (SPEC 9.1.2)
-- Requer 001 a 008.
--
-- Quando alguém marca o próprio status (Me preparando, A caminho, No ponto
-- ou Não vou), os outros confirmados e "talvez" do evento recebem um aviso
-- com o resumo do grupo. Cada pessoa gera no máximo um aviso por status
-- por evento.
--
-- Quem não quer receber:
--   - profiles.notify_group_updates = false desliga para todos os eventos (Perfil);
--   - event_participants.muted = true silencia um evento (set_event_muted).
--
-- No momento do envio (claim_push_batch) o aviso é descartado se:
--   - a pessoa já mudou de status de novo (vale o mais novo);
--   - existe um aviso mais novo do mesmo evento para quem recebe;
--   - é "A caminho" de quem já gerou o "saiu atrasado" (R-18);
--   - quem recebe desligou os avisos, silenciou o evento ou saiu dele.
--
-- O valor novo do enum só aparece dentro de funções plpgsql (ver 004).
-- =====================================================================

alter type public.push_kind add value if not exists 'status_update';

-- ---------- Preferências ----------
alter table public.profiles
  add column notify_group_updates boolean not null default true;
grant update (notify_group_updates) on public.profiles to authenticated;

alter table public.event_participants
  add column muted boolean not null default false;

-- Status que o aviso cita (o envio confere se ainda é o atual)
alter table public.push_deliveries
  add column subject_status public.readiness_status;

-- Silencia (ou volta a avisar) um evento para quem chama
create function public.set_event_muted(p_event uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if p_muted is null then raise exception 'ERR_INVALID_INPUT'; end if;
  update event_participants set muted = p_muted
   where event_id = p_event and user_id = v_uid;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
end $$;
revoke all on function public.set_event_muted(uuid, boolean) from public, anon;
grant execute on function public.set_event_muted(uuid, boolean) to authenticated;

-- ---------- Enfileira o aviso quando a própria pessoa muda o status ----------
create function private.notify_status_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id, subject_status)
  select p.event_id, p.user_id, 'status_update',
         'st:' || new.user_id || ':' || new.readiness, new.user_id, new.readiness
    from event_participants p join profiles pr on pr.id = p.user_id
   where p.event_id = new.event_id and p.user_id <> new.user_id
     and p.rsvp in ('confirmed','maybe') and p.readiness is distinct from 'cannot_go'
     and not p.muted and pr.notify_group_updates and pr.deleted_at is null
  on conflict do nothing;
  return null;
end $$;

create trigger trg_participant_status_update
  after update of readiness on public.event_participants
  for each row
  when (new.readiness_source = 'user'
        and new.readiness in ('preparing','on_the_way','arrived','cannot_go')
        and old.readiness is distinct from new.readiness)
  execute function private.notify_status_update();

-- ---------- claim_push_batch: regras do aviso e dados do resumo ----------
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
  counts         jsonb          -- status_update: confirmados por status, ex. {"on_the_way": 3}
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- Travados há mais de 5 min voltam (pode gerar push duplicado se o envio
  -- chegou a acontecer antes da queda: risco aceito)
  update push_deliveries d set state = 'queued', locked_at = null
   where d.state = 'sending' and d.locked_at < now() - interval '5 minutes';

  -- Vencidos: prontidão ou convite depois do início ou de evento cancelado;
  -- "saiu atrasado" e aviso do grupo de evento cancelado; qualquer um depois
  -- do evento encerrar
  update push_deliveries d set state = 'skipped', last_error = 'expired'
    from events e
   where e.id = d.event_id and d.state = 'queued'
     and (   (d.kind in ('readiness','event_invite') and (e.status = 'cancelled' or now() >= e.starts_at))
          or (d.kind in ('late_departure','status_update') and e.status = 'cancelled')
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
    returning d.id, d.event_id, d.user_id, d.kind, d.subject_user_id, d.group_id, d.subject_status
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
         end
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
