-- =====================================================================
-- Ponto · Migration 013 · Votações do grupo (SPEC P17)
-- Requer 001 a 012.
--
-- O organizador decide, por evento, se um ponto (rota, ponto de encontro,
-- parada, outra decisão) fica definido, como hoje, ou vai para votação.
--   - 2 ou 3 opções ao criar; até 5 com sugestões promovidas.
--   - "Outra" só se quem criou habilitar (allow_other): quem vota escreve
--     uma sugestão, os outros apoiam votando nela, e quem decide pode
--     promovê-la a opção (os votos vão junto).
--   - Votam confirmados, "talvez" e convidados (o convidado que vota passa
--     a "talvez"). Um voto por pessoa, que pode trocar até o prazo.
--   - Prazo: por padrão 4 h antes do início, e nunca depois disso.
--   - Quem decide: o organizador e, em evento de grupo, o dono e os admins
--     do grupo que estão no evento. Eles encerram antes, desempatam e podem
--     escolher qualquer opção (palavra final).
--   - No prazo (run_poll_tasks, chamado pelo worker a cada minuto): a mais
--     votada vence; empate ou nenhum voto avisa quem decide. Lembrete para
--     quem não votou 1 h antes do prazo (ou na metade, se for mais curto).
--
-- O valor novo do enum só aparece dentro de funções plpgsql (ver 004).
-- =====================================================================

alter type public.push_kind add value if not exists 'poll_opened';
alter type public.push_kind add value if not exists 'poll_reminder';
alter type public.push_kind add value if not exists 'poll_result';
alter type public.push_kind add value if not exists 'poll_tie';

-- Dados extras do push (título da votação, opção vencedora, votos, prazo)
alter table public.push_deliveries add column payload jsonb;

create table public.polls (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events(id) on delete cascade,
  kind             text not null check (kind in ('route','meeting_point','stop','other')),
  title            text not null check (char_length(btrim(title)) between 1 and 60),
  allow_other      boolean not null default false,
  closes_at        timestamptz not null,
  status           text not null default 'open' check (status in ('open','closed')),
  winner_option_id uuid,
  decided_by       uuid references public.profiles(id) on delete set null,   -- nulo: pela contagem
  reminder_sent_at timestamptz,
  created_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  closed_at        timestamptz
);
create index polls_event_idx on public.polls (event_id);
create index polls_open_idx  on public.polls (closes_at) where status = 'open';

create table public.poll_options (
  id          uuid primary key default gen_random_uuid(),
  poll_id     uuid not null references public.polls(id) on delete cascade,
  event_id    uuid not null references public.events(id) on delete cascade,
  label       text not null check (char_length(btrim(label)) between 1 and 80),
  url         text check (url ~* '^https?://' and char_length(url) <= 500),
  distance_km numeric(6,1) check (distance_km between 0 and 1000),
  elevation_m int check (elevation_m between 0 and 10000),
  position    int not null,
  suggested_by uuid references public.profiles(id) on delete set null,      -- veio de uma sugestão
  created_at  timestamptz not null default now()
);
create index poll_options_poll_idx on public.poll_options (poll_id, position);
alter table public.polls add constraint polls_winner_fk
  foreign key (winner_option_id) references public.poll_options(id) on delete set null;

create table public.poll_suggestions (
  id         uuid primary key default gen_random_uuid(),
  poll_id    uuid not null references public.polls(id) on delete cascade,
  event_id   uuid not null references public.events(id) on delete cascade,
  text       text not null check (char_length(btrim(text)) between 1 and 80),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index poll_suggestions_text_idx on public.poll_suggestions (poll_id, lower(btrim(text)));

create table public.poll_votes (
  poll_id       uuid not null references public.polls(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  event_id      uuid not null references public.events(id) on delete cascade,
  option_id     uuid references public.poll_options(id) on delete cascade,
  suggestion_id uuid references public.poll_suggestions(id) on delete cascade,
  voted_at      timestamptz not null default now(),
  primary key (poll_id, user_id),
  check (num_nonnulls(option_id, suggestion_id) = 1)
);
create index poll_votes_event_idx on public.poll_votes (event_id);

alter table public.polls            enable row level security;
alter table public.poll_options     enable row level security;
alter table public.poll_suggestions enable row level security;
alter table public.poll_votes       enable row level security;
create policy polls_select   on public.polls            for select using (public.is_event_member(event_id));
create policy popts_select   on public.poll_options     for select using (public.is_event_member(event_id));
create policy psugg_select   on public.poll_suggestions for select using (public.is_event_member(event_id));
create policy pvotes_select  on public.poll_votes       for select using (public.is_event_member(event_id));
grant select on public.polls, public.poll_options, public.poll_suggestions, public.poll_votes to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.polls, public.poll_options, public.poll_suggestions, public.poll_votes;
  end if;
end $$;

-- ---------- Regras ----------
-- Prazo mais tarde possível: 4 h antes do início
create function private.poll_latest_close(p_starts_at timestamptz) returns timestamptz
language sql immutable as $$ select p_starts_at - interval '4 hours' $$;

-- Organizador, ou dono/admin do grupo do evento que também está no evento
create function private.can_decide_poll(p_event uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from events e
     where e.id = p_event
       and (   e.organizer_id = p_user
            or (e.group_id is not null
                and private.group_role(e.group_id, p_user) in ('owner','admin')
                and exists (select 1 from event_participants p
                             where p.event_id = e.id and p.user_id = p_user))));
$$;

-- Enfileira um push da votação para uma lista de pessoas
create function private.enqueue_poll_push(
  p_poll public.polls, p_kind text, p_users uuid[], p_dedupe text, p_payload jsonb
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into push_deliveries (event_id, user_id, kind, dedupe_key, payload)
  select p_poll.event_id, u, p_kind::public.push_kind, p_dedupe,
         jsonb_build_object('poll_id', p_poll.id, 'title', p_poll.title, 'closes_at', p_poll.closes_at) || coalesce(p_payload, '{}')
    from unnest(p_users) u
    join profiles pr on pr.id = u and pr.deleted_at is null
  on conflict do nothing;
end $$;

-- Fecha a votação. Com p_option: decisão de quem decide. Sem: pela contagem
-- (vence a mais votada; empate ou nenhum voto avisa quem decide).
create function private.finish_poll(p_poll uuid, p_option uuid, p_by uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_poll   public.polls;
  v_win    uuid;
  v_votos  int;
  v_label  text;
  v_users  uuid[];
begin
  select * into v_poll from polls where id = p_poll for update;
  if p_option is null then
    if v_poll.status <> 'open' then return; end if;
    select option_id, n into v_win, v_votos from (
      select option_id, count(*)::int n, rank() over (order by count(*) desc) r
        from poll_votes where poll_id = p_poll and option_id is not null
       group by option_id) x
     where r = 1;
    if (select count(*) from (
          select option_id, rank() over (order by count(*) desc) r
            from poll_votes where poll_id = p_poll and option_id is not null
           group by option_id) x where r = 1) <> 1 then
      v_win := null;
    end if;
  else
    v_win := p_option;
    select count(*)::int into v_votos from poll_votes where poll_id = p_poll and option_id = p_option;
  end if;

  update polls set status = 'closed', closed_at = coalesce(closed_at, now()),
                   winner_option_id = v_win, decided_by = case when p_option is null then null else p_by end
   where id = p_poll
  returning * into v_poll;

  if v_win is null then
    -- Empate ou ninguém votou: quem decide escolhe
    select array_agg(p.user_id) into v_users from event_participants p
     where p.event_id = v_poll.event_id and private.can_decide_poll(v_poll.event_id, p.user_id);
    perform private.enqueue_poll_push(v_poll, 'poll_tie', coalesce(v_users, '{}'), 'tie:' || p_poll,
      jsonb_build_object('no_votes', not exists (select 1 from poll_votes where poll_id = p_poll)));
  else
    select label into v_label from poll_options where id = v_win;
    select array_agg(p.user_id) into v_users from event_participants p
     where p.event_id = v_poll.event_id and p.rsvp in ('confirmed','maybe')
       and p.user_id is distinct from p_by;
    perform private.enqueue_poll_push(v_poll, 'poll_result', coalesce(v_users, '{}'), 'res:' || v_win,
      jsonb_build_object('option_id', v_win, 'label', v_label, 'votes', v_votos, 'manual', p_option is not null));
  end if;
end $$;

-- ---------- API do app ----------
-- p_options: [{ "label": "...", "url": "https://...", "distance_km": 62, "elevation_m": 900 }], 2 ou 3
create function public.create_poll(
  p_event       uuid,
  p_kind        text,
  p_title       text,
  p_options     jsonb,
  p_allow_other boolean default false,
  p_closes_at   timestamptz default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_evt   public.events;
  v_poll  public.polls;
  v_max   timestamptz;
  v_o     jsonb;
  v_i     int := 0;
  v_users uuid[];
begin
  select * into v_evt from events where id = p_event for update;
  if not found or not private.can_decide_poll(p_event, v_uid) then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_evt.status <> 'scheduled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  v_max := private.poll_latest_close(v_evt.starts_at);
  if now() >= v_max - interval '5 minutes' then raise exception 'ERR_POLL_TOO_LATE'; end if;
  if p_closes_at is null then p_closes_at := v_max; end if;
  if p_closes_at > v_max or p_closes_at < now() + interval '5 minutes' then raise exception 'ERR_INVALID_DEADLINE'; end if;
  if p_kind is null or p_kind not in ('route','meeting_point','stop','other') then raise exception 'ERR_INVALID_INPUT'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'ERR_INVALID_TITLE'; end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) not between 2 and 3 then
    raise exception 'ERR_INVALID_OPTIONS';
  end if;
  if (select count(*) from polls where event_id = p_event) >= 3 then raise exception 'ERR_TOO_MANY'; end if;

  insert into polls (event_id, kind, title, allow_other, closes_at, created_by)
  values (p_event, p_kind, btrim(p_title), coalesce(p_allow_other, false), p_closes_at, v_uid)
  returning * into v_poll;

  for v_o in select * from jsonb_array_elements(p_options) loop
    v_i := v_i + 1;
    begin
      insert into poll_options (poll_id, event_id, label, url, distance_km, elevation_m, position)
      values (v_poll.id, p_event, btrim(v_o->>'label'), nullif(btrim(v_o->>'url'), ''),
              (v_o->>'distance_km')::numeric, (v_o->>'elevation_m')::int, v_i);
    exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'ERR_INVALID_OPTIONS';
    end;
  end loop;

  select array_agg(p.user_id) into v_users from event_participants p
   where p.event_id = p_event and p.rsvp in ('invited','confirmed','maybe') and p.user_id <> v_uid;
  perform private.enqueue_poll_push(v_poll, 'poll_opened', coalesce(v_users, '{}'), 'open:' || v_poll.id, null);
  return v_poll.id;
end $$;

-- Vota numa opção, numa sugestão (apoiar) ou escreve uma sugestão ("Outra")
create function public.vote_poll(
  p_poll uuid, p_option uuid default null, p_suggestion uuid default null, p_text text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_poll public.polls;
  v_par  public.event_participants;
  v_sug  uuid := p_suggestion;
begin
  select * into v_poll from polls where id = p_poll for update;
  if not found or not public.is_event_member(v_poll.event_id) then raise exception 'ERR_POLL_NOT_FOUND'; end if;
  if v_poll.status <> 'open' or now() >= v_poll.closes_at then raise exception 'ERR_POLL_CLOSED'; end if;
  if num_nonnulls(p_option, p_suggestion, nullif(btrim(p_text), '')) <> 1 then raise exception 'ERR_INVALID_INPUT'; end if;

  select * into v_par from event_participants where event_id = v_poll.event_id and user_id = v_uid;
  if not found or v_par.rsvp = 'declined' then raise exception 'ERR_CANNOT_VOTE'; end if;
  if v_par.rsvp = 'invited' then
    perform private.apply_rsvp(v_poll.event_id, v_uid, 'maybe', 'user');
  end if;

  if p_option is not null and not exists (select 1 from poll_options where id = p_option and poll_id = p_poll) then
    raise exception 'ERR_INVALID_INPUT';
  end if;
  if p_suggestion is not null and not exists (select 1 from poll_suggestions where id = p_suggestion and poll_id = p_poll) then
    raise exception 'ERR_INVALID_INPUT';
  end if;
  if nullif(btrim(p_text), '') is not null then
    if not v_poll.allow_other then raise exception 'ERR_OTHER_DISABLED'; end if;
    if char_length(btrim(p_text)) > 80 then raise exception 'ERR_INVALID_INPUT'; end if;
    select id into v_sug from poll_suggestions where poll_id = p_poll and lower(btrim(text)) = lower(btrim(p_text));
    if v_sug is null then
      if (select count(*) from poll_suggestions where poll_id = p_poll) >= 10 then raise exception 'ERR_TOO_MANY'; end if;
      insert into poll_suggestions (poll_id, event_id, text, created_by)
      values (p_poll, v_poll.event_id, btrim(p_text), v_uid) returning id into v_sug;
    end if;
  end if;

  insert into poll_votes (poll_id, user_id, event_id, option_id, suggestion_id)
  values (p_poll, v_uid, v_poll.event_id, p_option, case when p_option is null then v_sug end)
  on conflict (poll_id, user_id) do update
    set option_id = excluded.option_id, suggestion_id = excluded.suggestion_id, voted_at = now();

  -- Sugestão que ficou sem nenhum voto some
  delete from poll_suggestions s where s.poll_id = p_poll
     and not exists (select 1 from poll_votes v where v.suggestion_id = s.id);
end $$;

-- Quem decide promove uma sugestão a opção; os votos vão junto
create function public.promote_suggestion(p_suggestion uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_sug  public.poll_suggestions;
  v_poll public.polls;
  v_opt  uuid;
begin
  select * into v_sug from poll_suggestions where id = p_suggestion;
  if not found then raise exception 'ERR_INVALID_INPUT'; end if;
  select * into v_poll from polls where id = v_sug.poll_id for update;
  if not private.can_decide_poll(v_poll.event_id, v_uid) then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_poll.status <> 'open' then raise exception 'ERR_POLL_CLOSED'; end if;
  if (select count(*) from poll_options where poll_id = v_poll.id) >= 5 then raise exception 'ERR_TOO_MANY'; end if;

  insert into poll_options (poll_id, event_id, label, position, suggested_by)
  values (v_poll.id, v_poll.event_id, v_sug.text,
          (select coalesce(max(position), 0) + 1 from poll_options where poll_id = v_poll.id), v_sug.created_by)
  returning id into v_opt;
  update poll_votes set option_id = v_opt, suggestion_id = null where suggestion_id = p_suggestion;
  delete from poll_suggestions where id = p_suggestion;
  return v_opt;
end $$;

-- Quem decide encerra agora pela contagem, ou escolhe a opção final (também depois de fechada)
create function public.decide_poll(p_poll uuid, p_option uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_poll public.polls;
  v_evt  public.events;
begin
  select * into v_poll from polls where id = p_poll;
  if not found or not private.can_decide_poll(v_poll.event_id, v_uid) then raise exception 'ERR_NOT_ORGANIZER'; end if;
  select * into v_evt from events where id = v_poll.event_id;
  if v_evt.status <> 'scheduled' or now() >= v_evt.ends_at then raise exception 'ERR_EVENT_ENDED'; end if;
  if p_option is null and v_poll.status <> 'open' then raise exception 'ERR_POLL_CLOSED'; end if;
  if p_option is not null and not exists (select 1 from poll_options where id = p_option and poll_id = p_poll) then
    raise exception 'ERR_INVALID_INPUT';
  end if;
  perform private.finish_poll(p_poll, p_option, case when p_option is null then null else v_uid end);
end $$;

-- Quem decide apaga a votação (antes do início)
create function public.delete_poll(p_poll uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_poll public.polls;
begin
  select * into v_poll from polls where id = p_poll;
  if not found or not private.can_decide_poll(v_poll.event_id, v_uid) then raise exception 'ERR_NOT_ORGANIZER'; end if;
  delete from polls where id = p_poll;
end $$;

-- ---------- Worker: prazo e lembrete ----------
create function public.run_poll_tasks() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_poll  public.polls;
  v_users uuid[];
  v_n     int := 0;
begin
  -- Votações vencidas fecham pela contagem
  for v_poll in select * from polls where status = 'open' and closes_at <= now() order by closes_at loop
    perform private.finish_poll(v_poll.id, null, null);
    v_n := v_n + 1;
  end loop;

  -- Lembrete para quem não votou: 1 h antes (ou na metade, se a votação for curta)
  for v_poll in
    select * from polls
     where status = 'open' and reminder_sent_at is null
       and now() >= closes_at - least(interval '1 hour', (closes_at - created_at) / 2)
     for update skip locked
  loop
    select array_agg(p.user_id) into v_users from event_participants p
     where p.event_id = v_poll.event_id and p.rsvp in ('invited','confirmed','maybe')
       and not exists (select 1 from poll_votes v where v.poll_id = v_poll.id and v.user_id = p.user_id);
    perform private.enqueue_poll_push(v_poll, 'poll_reminder', coalesce(v_users, '{}'), 'rem:' || v_poll.id, null);
    update polls set reminder_sent_at = now() where id = v_poll.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------- Consequências de mudanças no evento ----------
-- Novo horário: o prazo nunca passa de 4 h antes do início
create function private.clamp_poll_deadline() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update polls set closes_at = least(closes_at, private.poll_latest_close(new.starts_at))
   where event_id = new.id and status = 'open';
  return null;
end $$;
create trigger trg_event_poll_deadline
  after update of starts_at on public.events
  for each row when (old.starts_at is distinct from new.starts_at)
  execute function private.clamp_poll_deadline();

-- Quem passa a "Não vou" perde o voto nas votações abertas
create function private.drop_votes_on_decline() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from poll_votes v using polls p
   where v.poll_id = p.id and p.status = 'open' and v.event_id = new.event_id and v.user_id = new.user_id;
  delete from poll_suggestions s using polls p
   where s.poll_id = p.id and p.status = 'open' and s.event_id = new.event_id
     and not exists (select 1 from poll_votes v where v.suggestion_id = s.id);
  return null;
end $$;
create trigger trg_participant_declined_votes
  after update of rsvp on public.event_participants
  for each row when (new.rsvp = 'declined' and old.rsvp is distinct from 'declined')
  execute function private.drop_votes_on_decline();

revoke all on function private.poll_latest_close(timestamptz) from public, anon, authenticated;
revoke all on function private.can_decide_poll(uuid, uuid) from public, anon, authenticated;
revoke all on function private.enqueue_poll_push(public.polls, text, uuid[], text, jsonb) from public, anon, authenticated;
revoke all on function private.finish_poll(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.create_poll(uuid, text, text, jsonb, boolean, timestamptz) from public, anon;
revoke all on function public.vote_poll(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.promote_suggestion(uuid) from public, anon;
revoke all on function public.decide_poll(uuid, uuid) from public, anon;
revoke all on function public.delete_poll(uuid) from public, anon;
revoke all on function public.run_poll_tasks() from public, anon, authenticated;
grant execute on function public.create_poll(uuid, text, text, jsonb, boolean, timestamptz) to authenticated;
grant execute on function public.vote_poll(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.promote_suggestion(uuid) to authenticated;
grant execute on function public.decide_poll(uuid, uuid) to authenticated;
grant execute on function public.delete_poll(uuid) to authenticated;
grant execute on function public.run_poll_tasks() to service_role;

-- Quem decide (o app mostra os botões de decisão)
create function public.can_decide_polls(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.can_decide_poll(p_event, auth.uid());
$$;
revoke all on function public.can_decide_polls(uuid) from public, anon;
grant execute on function public.can_decide_polls(uuid) to authenticated;

-- ---------- claim_push_batch: pushes da votação ----------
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
  payload        jsonb          -- votação: poll_id, title, closes_at, label, votes, manual, no_votes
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
         u.payload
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
