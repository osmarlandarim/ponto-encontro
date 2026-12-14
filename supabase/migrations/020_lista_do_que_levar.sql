-- =====================================================================
-- Ponto · Migration 020 · Lista do que levar e itens obrigatórios (SPEC P16)
-- Requer 001 a 019.
--
--   packing_templates       listas modelo da pessoa ("Pedal de estrada")
--   event_required_items    obrigatórios do evento, definidos pelo organizador
--   event_required_checks   o que cada pessoa já marcou dos obrigatórios
--   event_packing_items     itens pessoais de cada um naquele evento
--
-- Só a própria pessoa vê a lista dela e o que já marcou. Os obrigatórios são
-- um compromisso declarado: o servidor não impede de confirmar nem de sair.
-- Toda escrita é por função, como no resto do banco.
--
-- O valor novo do enum só aparece dentro de funções plpgsql (ver 004).
-- =====================================================================

alter type public.push_kind add value if not exists 'required_added';

create table public.packing_templates (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  items      text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index packing_templates_user_idx on public.packing_templates (user_id);

create table public.event_required_items (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  label      text not null check (char_length(btrim(label)) between 1 and 60),
  position   int not null,
  created_at timestamptz not null default now()
);
create unique index event_required_items_label_idx on public.event_required_items (event_id, lower(label));

create table public.event_required_checks (
  item_id    uuid not null references public.event_required_items(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  checked_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index event_required_checks_user_idx on public.event_required_checks (user_id);

create table public.event_packing_items (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  label      text not null check (char_length(btrim(label)) between 1 and 60),
  checked    boolean not null default false,
  position   int not null,
  created_at timestamptz not null default now()
);
create unique index event_packing_items_label_idx on public.event_packing_items (event_id, user_id, lower(label));
create index event_packing_items_user_idx on public.event_packing_items (user_id);

alter table public.packing_templates     enable row level security;
alter table public.event_required_items  enable row level security;
alter table public.event_required_checks enable row level security;
alter table public.event_packing_items   enable row level security;
create policy ptpl_select   on public.packing_templates     for select using (user_id = auth.uid());
create policy ereq_select   on public.event_required_items  for select using (public.is_event_member(event_id));
create policy echeck_select on public.event_required_checks for select using (user_id = auth.uid());
create policy epack_select  on public.event_packing_items   for select using (user_id = auth.uid());
grant select on public.packing_templates, public.event_required_items,
                public.event_required_checks, public.event_packing_items to authenticated;
grant select, insert, update, delete on public.packing_templates, public.event_required_items,
                public.event_required_checks, public.event_packing_items to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.event_required_items;
  end if;
end $$;

-- ---------- Regras ----------
-- Limpa uma lista de itens: tira espaços, vazios e repetidos (sem diferenciar
-- maiúsculas), na ordem em que vieram. Item longo demais ou lista grande: erro.
create function private.clean_items(p_items text[], p_max int) returns text[]
language plpgsql immutable set search_path = public as $$
declare v_out text[];
begin
  select coalesce(array_agg(t.label order by t.ord), '{}') into v_out
    from (select distinct on (lower(x.label)) x.label, x.ord
            from (select btrim(regexp_replace(i, '\s+', ' ', 'g')) as label, o as ord
                    from unnest(p_items) with ordinality as u(i, o)) x
           where x.label <> ''
           order by lower(x.label), x.ord) t;
  if exists (select 1 from unnest(v_out) i where char_length(i) > 60) then raise exception 'ERR_INVALID_ITEM'; end if;
  if cardinality(v_out) > p_max then raise exception 'ERR_TOO_MANY_ITEMS'; end if;
  return v_out;
end $$;

-- ---------- Listas modelo ----------
create function public.save_packing_template(p_id uuid, p_name text, p_items text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_items text[] := private.clean_items(p_items, 60);
  v_id    uuid;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'ERR_INVALID_LIST_NAME'; end if;
  if p_id is null then
    perform 1 from profiles where id = v_uid for update;   -- uma por vez: o limite vale
    if (select count(*) from packing_templates where user_id = v_uid) >= 20 then raise exception 'ERR_TOO_MANY_LISTS'; end if;
    insert into packing_templates (user_id, name, items) values (v_uid, btrim(p_name), v_items) returning id into v_id;
  else
    update packing_templates set name = btrim(p_name), items = v_items, updated_at = now()
     where id = p_id and user_id = v_uid returning id into v_id;
    if v_id is null then raise exception 'ERR_LIST_NOT_FOUND'; end if;
  end if;
  return v_id;
end $$;

create function public.delete_packing_template(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from packing_templates where id = p_id and user_id = private.require_uid();
end $$;

-- ---------- Obrigatórios do evento ----------
-- Troca a lista toda. Item que continua mantém o id, e com ele o que cada um
-- já marcou. Item novo avisa quem já tinha confirmado; a pessoa continua confirmada.
create function public.set_required_items(p_event uuid, p_items text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_items text[] := private.clean_items(p_items, 20);
  v_evt   public.events;
  v_new   uuid[];
  v_names jsonb;
begin
  select * into v_evt from events where id = p_event for update;
  if not found or v_evt.organizer_id <> v_uid then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if v_evt.status <> 'scheduled' or now() >= v_evt.starts_at then raise exception 'ERR_EVENT_PAST'; end if;

  delete from event_required_items r
   where r.event_id = p_event and not exists (select 1 from unnest(v_items) i where lower(i) = lower(r.label));
  update event_required_items r set label = u.i, position = u.o
    from unnest(v_items) with ordinality as u(i, o)
   where r.event_id = p_event and lower(r.label) = lower(u.i);
  with ins as (
    insert into event_required_items (event_id, label, position)
    select p_event, u.i, u.o from unnest(v_items) with ordinality as u(i, o)
     where not exists (select 1 from event_required_items r where r.event_id = p_event and lower(r.label) = lower(u.i))
    returning id, label, position
  )
  select array_agg(id order by position), jsonb_agg(label order by position) into v_new, v_names from ins;
  if v_new is null then return; end if;

  -- Quem tinha o item na lista pessoal: vira obrigatório e leva junto a marcação
  insert into event_required_checks (item_id, user_id)
  select r.id, p.user_id from event_packing_items p
    join event_required_items r on r.event_id = p.event_id and lower(r.label) = lower(p.label)
   where p.event_id = p_event and p.checked and r.id = any (v_new)
  on conflict do nothing;
  delete from event_packing_items p using event_required_items r
   where p.event_id = p_event and r.event_id = p_event and lower(r.label) = lower(p.label);

  insert into push_deliveries (event_id, user_id, kind, dedupe_key, payload)
  select p_event, p.user_id, 'required_added', 'req:' || v_new[1],
         jsonb_build_object('items', v_names, 'item_ids', to_jsonb(v_new))
    from event_participants p join profiles pr on pr.id = p.user_id and pr.deleted_at is null
   where p.event_id = p_event and p.rsvp in ('confirmed','maybe') and p.user_id <> v_uid
  on conflict do nothing;
end $$;

-- ---------- Minha lista no evento ----------
-- Acrescenta itens (um por um ou uma lista modelo inteira). O que já está na
-- lista, meu ou obrigatório, é ignorado. Devolve quantos entraram.
create function public.add_packing_items(p_event uuid, p_items text[]) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_items text[] := private.clean_items(p_items, 60);
  v_evt   public.events;
  v_pos   int;
  v_n     int;
begin
  perform 1 from event_participants where event_id = p_event and user_id = v_uid for update;
  if not found then raise exception 'ERR_NOT_PARTICIPANT'; end if;
  select * into v_evt from events where id = p_event;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if private.event_ended(v_evt) then raise exception 'ERR_EVENT_ENDED'; end if;

  select coalesce(max(position), 0) into v_pos from event_packing_items where event_id = p_event and user_id = v_uid;
  insert into event_packing_items (event_id, user_id, label, position)
  select p_event, v_uid, u.i, v_pos + u.o from unnest(v_items) with ordinality as u(i, o)
   where not exists (select 1 from event_required_items r where r.event_id = p_event and lower(r.label) = lower(u.i))
  on conflict do nothing;
  get diagnostics v_n = row_count;
  if (select count(*) from event_packing_items where event_id = p_event and user_id = v_uid) > 80 then
    raise exception 'ERR_TOO_MANY_ITEMS';
  end if;
  return v_n;
end $$;

create function public.remove_packing_items(p_items uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from event_packing_items where id = any (p_items) and user_id = private.require_uid();
end $$;

-- Marca ou desmarca um item, pessoal ou obrigatório. Repetir não muda nada: o
-- app reenvia quando volta a internet. Devolve false se o item não existe mais.
create function public.set_packing_checked(p_item uuid, p_checked boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_evt uuid;
begin
  if p_checked is null then raise exception 'ERR_INVALID_INPUT'; end if;
  update event_packing_items set checked = p_checked where id = p_item and user_id = v_uid;
  if found then return true; end if;

  select event_id into v_evt from event_required_items where id = p_item for key share;
  if v_evt is null or not public.is_event_member(v_evt) then return false; end if;
  if p_checked then
    insert into event_required_checks (item_id, user_id) values (p_item, v_uid) on conflict do nothing;
  else
    delete from event_required_checks where item_id = p_item and user_id = v_uid;
  end if;
  return true;
end $$;

-- ---------- Excluir a conta apaga as listas ----------
create function private.drop_packing_on_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from packing_templates where user_id = new.id;
  delete from event_packing_items where user_id = new.id;
  delete from event_required_checks where user_id = new.id;
  return null;
end $$;
create trigger trg_profile_deleted_packing
  after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.drop_packing_on_delete();

-- ---------- O convite mostra os obrigatórios (coluna nova no fim) ----------
drop function public.get_invite(text);
create function public.get_invite(p_invite_code text)
returns table (
  event_id             uuid,
  title                text,
  description          text,
  starts_at            timestamptz,
  location_name        text,
  latitude             double precision,
  longitude            double precision,
  organizer_name       text,
  organizer_avatar_url text,
  is_cancelled         boolean,
  is_past              boolean,     -- já começou: não aceita mais RSVP
  is_ended             boolean,     -- encerrado (organizador ou duração)
  ends_at              timestamptz,
  end_mode             public.end_mode,
  duration_minutes     int,
  my_rsvp              public.rsvp_status,
  required_items       text[]       -- o que é obrigatório levar (P16)
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := auth.uid();
begin
  return query
  select case when p.user_id is not null then e.id end,
         e.title, e.description, e.starts_at, e.location_name, e.latitude, e.longitude,
         o.display_name, o.avatar_url,
         e.status = 'cancelled', now() >= e.starts_at,
         e.status = 'finished' or now() >= e.ends_at,
         coalesce(e.finished_at, e.ends_at),
         e.end_mode, e.duration_minutes,
         p.rsvp,
         (select coalesce(array_agg(r.label order by r.position), '{}') from event_required_items r where r.event_id = e.id)
    from events e
    join profiles o on o.id = e.organizer_id
    left join event_participants p on p.event_id = e.id and p.user_id = v_uid
   where e.invite_code = p_invite_code;
  if not found then raise exception 'ERR_INVITE_NOT_FOUND'; end if;
end $$;

-- ---------- claim_push_batch: obrigatórios no convite, "Lista: 3 de 7" na prontidão ----------
-- Igual à 014, mais: os obrigatórios no convite, o andamento da lista no push
-- de prontidão (calculado na hora do envio) e o descarte de required_added velho.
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
          -- item obrigatório que já saiu da lista, ou quem desistiu
          or (d.kind = 'required_added'
              and (   not exists (select 1 from event_required_items r
                                   where r.event_id = d.event_id and d.payload->'item_ids' ? r.id::text)
                   or not exists (select 1 from event_participants p
                                   where p.event_id = d.event_id and p.user_id = d.user_id
                                     and p.rsvp in ('confirmed','maybe'))))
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

revoke all on function public.claim_push_batch(int) from public, anon, authenticated;
grant execute on function public.claim_push_batch(int) to service_role;

revoke all on function private.clean_items(text[], int) from public, anon, authenticated;
revoke all on function private.drop_packing_on_delete() from public, anon, authenticated;
revoke all on function public.get_invite(text), public.save_packing_template(uuid, text, text[]), public.delete_packing_template(uuid),
  public.set_required_items(uuid, text[]), public.add_packing_items(uuid, text[]), public.remove_packing_items(uuid[]),
  public.set_packing_checked(uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.save_packing_template(uuid, text, text[]), public.delete_packing_template(uuid),
  public.set_required_items(uuid, text[]), public.add_packing_items(uuid, text[]), public.remove_packing_items(uuid[]),
  public.set_packing_checked(uuid, boolean) to authenticated;
