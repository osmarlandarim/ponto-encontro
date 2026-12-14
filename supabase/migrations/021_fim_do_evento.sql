-- =====================================================================
-- Ponto · Migration 021 · Fim do evento quando todos finalizam (SPEC P11)
-- Requer 001 a 020.
--
-- A duração vira previsão (expected_end_at). O evento encerra no que vier
-- primeiro:
--   1) todos finalizaram ou pararam: 30 min depois da última marcação;
--   2) o organizador, ou o dono/admin do grupo que está no evento, encerra;
--   3) prazo máximo (ends_at): 6 h depois do término previsto.
-- Na previsão, quem ainda está na rua recebe "Já finalizou?".
--
-- Encerrar não finaliza ninguém: quem não marcou fica "Sem confirmação"
-- (calculado no app) e ainda pode marcar por 24 h. Quem encerra pode dizer
-- de quem sabe que chegou bem (confirmed_by).
--
-- "Parei no caminho" é uma marca (stopped_at), e não um valor novo de
-- readiness: um app antigo quebraria ao ler um status que não conhece.
--
-- confirmed_by e finished_by ficam SEM chave estrangeira de propósito: uma
-- segunda ligação com profiles tornaria ambíguo o "profiles(...)" que o app
-- lê junto dos participantes. Perfis nunca são apagados, só anonimizados.
--
-- end_mode continua na tabela por causa dos apps antigos, mas não vale mais.
-- Os valores novos do enum só aparecem dentro de funções plpgsql (ver 004).
-- =====================================================================

alter type public.push_kind add value if not exists 'finish_check';
alter type public.push_kind add value if not exists 'participant_stopped';

alter table public.events
  add column expected_end_at  timestamptz,     -- início + duração
  add column finished_by      uuid,            -- nulo: encerrou sozinho
  add column finish_asked_for timestamptz;     -- previsão em que já perguntou "Já finalizou?"

alter table public.event_participants
  add column stopped_at   timestamptz,         -- "Parei no caminho"
  add column stop_note    text check (char_length(stop_note) <= 140),
  add column confirmed_by uuid;                -- quem encerrou disse que a pessoa chegou bem

-- O que já tinha acabado pela duração fica encerrado naquele horário (antes
-- de o prazo mudar, para não reabrir nada)
update public.events set status = 'finished', finished_at = ends_at
 where status = 'scheduled' and ends_at <= now();

-- ends_at passa a ser o prazo máximo
create or replace function public.event_auto_end(p_starts_at timestamptz, p_mode public.end_mode, p_duration int)
returns timestamptz language sql immutable as $$
  select p_starts_at + make_interval(mins => p_duration) + interval '6 hours';
$$;

create or replace function public.events_compute_times() returns trigger language plpgsql as $$
begin
  new.alert_at        := new.starts_at - make_interval(mins => new.alert_lead_minutes);
  new.timeout_at      := new.alert_at  + make_interval(mins => new.response_timeout_minutes);
  new.expected_end_at := new.starts_at + make_interval(mins => new.duration_minutes);
  new.ends_at         := public.event_auto_end(new.starts_at, new.end_mode, new.duration_minutes);
  new.updated_at      := now();
  return new;
end $$;

update public.events set expected_end_at = starts_at;   -- o trigger calcula o valor certo
alter table public.events alter column expected_end_at set not null;

-- ---------- Regras ----------
-- Ainda na rua (ou saindo): segura o encerramento e, depois dele, fica "Sem confirmação"
create function private.still_out(p public.event_participants) returns boolean
language sql immutable as $$
  select p.rsvp = 'confirmed' and p.stopped_at is null
     and coalesce(p.readiness in ('preparing','on_the_way','arrived'), false);
$$;

-- Até quando dá para corrigir o próprio fim: 24 h depois de encerrar
create function private.late_finish_until(p_evt public.events) returns timestamptz
language sql immutable as $$
  select coalesce(p_evt.finished_at, p_evt.ends_at) + interval '24 hours';
$$;

-- ---------- set_readiness ----------
-- Igual à 018, mais:
--   - com o evento encerrado, por 24 h ainda aceita avançar até "Finalizei"
--     (a volta automática ou o que ficou guardado sem internet);
--   - "Finalizei" a partir de "Me preparando" depois do início (quem esqueceu);
--   - qualquer status na mão desfaz "Parei no caminho"; o automático não.
create or replace function public.set_readiness(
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
  if p_auto and (p_status not in ('on_the_way','arrived','finished') or p_distance_km is not null) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  select * into v_par from event_participants
   where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  if v_par.rsvp <> 'confirmed' then raise exception 'ERR_NOT_CONFIRMED'; end if;

  select * into v_evt from events where id = p_event;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if now() < v_evt.alert_at and v_par.readiness is null then
    raise exception 'ERR_WINDOW_CLOSED';                               -- P11
  end if;
  if private.event_ended(v_evt) then
    if now() >= private.late_finish_until(v_evt)
       or p_status not in ('on_the_way','arrived','finished')
       or v_par.readiness is null or v_par.readiness = 'cannot_go'
       or (v_par.readiness = 'finished' and p_status <> 'finished') then
      raise exception 'ERR_WINDOW_CLOSED';
    end if;
    if p_auto and not private.still_out(v_par) then return false; end if;
  end if;

  -- Automático: só avança, nunca passa por cima do que a pessoa marcou
  if p_auto then
    if v_par.stopped_at is not null then return false; end if;
    if p_status = 'on_the_way' and v_par.readiness is distinct from 'preparing' then
      return false;
    end if;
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
     and (v_par.readiness is null
          or v_par.readiness not in ('preparing','on_the_way','arrived','finished')
          or (v_par.readiness = 'preparing' and now() < v_evt.starts_at)) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  -- Reenviar "Finalizei" com km corrige a distância; na mão, desfaz o "Parei"
  -- e troca a confirmação de quem encerrou pela da própria pessoa
  if v_par.readiness = p_status and v_par.stopped_at is null
     and (p_auto or v_par.confirmed_by is null)
     and not (p_status = 'finished' and v_km is not null) then
    return false;
  end if;

  update event_participants
     set readiness            = p_status,
         readiness_source     = v_src,
         readiness_updated_at = now(),
         arrived_at   = case when p_status = 'arrived' then coalesce(arrived_at, now()) else arrived_at end,
         finished_at  = case when p_status = 'finished' then coalesce(finished_at, now()) end,
         distance_km  = case when p_status = 'finished' then coalesce(v_km, distance_km) end,
         stopped_at   = null,
         stop_note    = null,
         confirmed_by = null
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

-- ---------- "Parei no caminho" ----------
-- Quem saiu e teve um problema encerra a própria participação, com um recado
-- opcional, e os outros confirmados recebem um aviso. Chamar de novo só troca
-- o recado.
create function public.stop_participation(p_event uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_par  public.event_participants;
  v_evt  public.events;
  v_note text := nullif(btrim(p_note), '');
begin
  if char_length(v_note) > 140 then raise exception 'ERR_INVALID_INPUT'; end if;
  select * into v_par from event_participants
   where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  if v_par.rsvp <> 'confirmed' then raise exception 'ERR_NOT_CONFIRMED'; end if;
  select * into v_evt from events where id = p_event;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) and now() >= private.late_finish_until(v_evt) then
    raise exception 'ERR_WINDOW_CLOSED';
  end if;
  if v_par.readiness is null or v_par.readiness not in ('preparing','on_the_way','arrived')
     or (v_par.readiness = 'preparing' and now() < v_evt.starts_at) then
    raise exception 'ERR_INVALID_TRANSITION';
  end if;

  update event_participants
     set stopped_at = coalesce(stopped_at, now()), stop_note = v_note
   where event_id = p_event and user_id = v_uid;

  if v_par.stopped_at is null then
    insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id, payload)
    select p.event_id, p.user_id, 'participant_stopped', 'stop:' || v_uid, v_uid,
           jsonb_strip_nulls(jsonb_build_object('note', v_note))
      from event_participants p join profiles pr on pr.id = p.user_id
     where p.event_id = p_event and p.user_id <> v_uid and p.rsvp = 'confirmed'
       and p.readiness is distinct from 'cannot_go' and pr.deleted_at is null
    on conflict do nothing;
  end if;
end $$;

-- ---------- Encerrar ----------
-- Organizador, ou dono/admin do grupo que está no evento. p_arrived: de quem
-- ele sabe que chegou bem. Os outros não mudam. Idempotente.
drop function public.finish_event(uuid);
create function public.finish_event(p_event uuid, p_arrived uuid[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt public.events;
begin
  select * into v_evt from events where id = p_event for update;
  if not found or not private.can_decide_poll(p_event, v_uid) then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) then return; end if;
  if now() < v_evt.starts_at then raise exception 'ERR_EVENT_NOT_STARTED'; end if;

  insert into event_status_log (event_id, user_id, kind, from_status, to_status, source)
  select p.event_id, p.user_id, 'readiness', p.readiness, 'finished', 'system'
    from event_participants p
   where p.event_id = p_event and p.user_id = any (p_arrived) and private.still_out(p);
  update event_participants p
     set readiness = 'finished', readiness_source = 'system', readiness_updated_at = now(),
         finished_at = now(), confirmed_by = v_uid
   where p.event_id = p_event and p.user_id = any (p_arrived) and private.still_out(p);

  update events set status = 'finished', finished_at = now(), finished_by = v_uid where id = p_event;
end $$;

-- ---------- Worker, a cada minuto ----------
create function public.run_event_closing() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_evt  public.events;
  v_last timestamptz;
  v_n    int := 0;
begin
  for v_evt in
    select * from events where status = 'scheduled' and starts_at <= now()
     order by starts_at for update skip locked
  loop
    -- Prazo máximo
    if now() >= v_evt.ends_at then
      update events set status = 'finished', finished_at = v_evt.ends_at where id = v_evt.id;
      v_n := v_n + 1;
      continue;
    end if;

    -- Todos finalizaram ou pararam: 30 min de folga para corrigir
    if not exists (select 1 from event_participants p where p.event_id = v_evt.id and private.still_out(p)) then
      select max(greatest(p.readiness_updated_at, p.stopped_at)) into v_last
        from event_participants p
       where p.event_id = v_evt.id and p.rsvp = 'confirmed'
         and (p.readiness = 'finished' or p.stopped_at is not null);
      if v_last is not null and now() >= greatest(v_last, v_evt.starts_at) + interval '30 minutes' then
        update events set status = 'finished', finished_at = now() where id = v_evt.id;
        v_n := v_n + 1;
      end if;
      continue;
    end if;

    -- Término previsto: pergunta a quem ainda está na rua, uma vez por previsão
    if now() >= v_evt.expected_end_at and v_evt.finish_asked_for is distinct from v_evt.expected_end_at then
      insert into push_deliveries (event_id, user_id, kind, dedupe_key)
      select p.event_id, p.user_id, 'finish_check', 'fin:' || extract(epoch from v_evt.expected_end_at)::bigint
        from event_participants p
       where p.event_id = v_evt.id and private.still_out(p)
      on conflict do nothing;
      update events set finish_asked_for = v_evt.expected_end_at where id = v_evt.id;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;

-- ---------- Excluir a conta apaga o recado ----------
create function private.drop_stop_note_on_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update event_participants set stop_note = null where user_id = new.id and stop_note is not null;
  return null;
end $$;
create trigger trg_profile_deleted_stop_note
  after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.drop_stop_note_on_delete();

revoke all on function private.still_out(public.event_participants), private.late_finish_until(public.events),
  private.drop_stop_note_on_delete() from public, anon, authenticated;
revoke all on function public.stop_participation(uuid, text), public.finish_event(uuid, uuid[]),
  public.run_event_closing() from public, anon, authenticated;
grant execute on function public.stop_participation(uuid, text), public.finish_event(uuid, uuid[]) to authenticated;
grant execute on function public.run_event_closing() to service_role;

-- ---------- claim_push_batch ----------
-- Igual à 020, mais: descarta finish_check de quem já finalizou e
-- participant_stopped de quem voltou atrás; quem parou sai do resumo do grupo.
create or replace function public.claim_push_batch(p_limit int default 100)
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
  payload        jsonb          -- votação: poll_id, title, closes_at, label, votes, manual, no_votes; convite: polls (títulos abertos) e required;
                                -- obrigatório novo: items; prontidão: list_done, list_total, missing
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
          or (d.kind in ('late_departure','status_update','poll_opened','poll_reminder','poll_result','poll_tie','finish_check','participant_stopped') and e.status = 'cancelled')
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
