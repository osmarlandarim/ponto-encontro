-- =====================================================================
-- Ponto · Migration 012 · Dados de emergência (SPEC 4.7)
-- Requer 001 a 011.
--
-- Cada pessoa pode guardar até 3 contatos de emergência e, se quiser, dados
-- de saúde (tipo sanguíneo, alergias, remédios, plano de saúde, observações).
-- Dado de saúde é sensível (LGPD art. 11): só entra se a pessoa preencher, e
-- ela escolhe com quem compartilha:
--   'confirmed' - quem confirmou presença no mesmo evento (padrão);
--   'organizer' - só o organizador do evento;
--   'nobody'    - ninguém (fica guardado só para ela).
--
-- Ninguém lê a tabela além do dono. Os outros só pelo get_emergency_info,
-- que confere:
--   - a janela: do alerta até 2 h depois do fim (ends_at ou o encerramento
--     manual), evento não cancelado;
--   - a pessoa e quem pede confirmados no evento (organizador sempre pode
--     quando a pessoa escolheu 'organizer');
-- e registra cada abertura (emergency_access_log, que a pessoa vê no perfil),
-- com um push "{quem} abriu seus dados de emergência" (um por quem abriu,
-- por evento).
--
-- Excluir a conta apaga os dados de emergência e o registro.
-- O valor novo do enum só aparece dentro de funções plpgsql (ver 004).
-- =====================================================================

alter type public.push_kind add value if not exists 'emergency_view';

create table public.emergency_info (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  contacts    jsonb not null default '[]' check (jsonb_typeof(contacts) = 'array' and jsonb_array_length(contacts) <= 3),
  blood_type  text check (blood_type in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  allergies   text check (char_length(allergies)   <= 500),
  medications text check (char_length(medications) <= 500),
  health_plan text check (char_length(health_plan) <= 200),
  notes       text check (char_length(notes)       <= 500),
  share_with  text not null default 'confirmed' check (share_with in ('confirmed','organizer','nobody')),
  updated_at  timestamptz not null default now()
);
alter table public.emergency_info enable row level security;
create policy emergency_info_select on public.emergency_info for select using (user_id = auth.uid());
grant select on public.emergency_info to authenticated;   -- escrita só pelas funções

create table public.emergency_access_log (
  id         uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.profiles(id) on delete cascade,  -- dono dos dados
  viewer_id  uuid not null references public.profiles(id) on delete cascade,  -- quem abriu
  event_id   uuid not null references public.events(id)   on delete cascade,
  created_at timestamptz not null default now()
);
create index emergency_access_log_subject_idx on public.emergency_access_log (subject_id, created_at desc);
alter table public.emergency_access_log enable row level security;
create policy emergency_log_select on public.emergency_access_log for select using (subject_id = auth.uid());
grant select on public.emergency_access_log to authenticated;

-- ---------- Salvar e apagar (dono) ----------
-- p_contacts: [{ "name": "...", "phone": "...", "relation": "..." }], até 3.
-- Sem contato e sem nenhum dado de saúde, a linha é apagada.
create function public.set_emergency_info(
  p_contacts    jsonb,
  p_blood_type  text default null,
  p_allergies   text default null,
  p_medications text default null,
  p_health_plan text default null,
  p_notes       text default null,
  p_share_with  text default 'confirmed'
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_c   jsonb;
  v_out jsonb := '[]';
  v_nome text; v_tel text; v_rel text;
begin
  if p_contacts is null or jsonb_typeof(p_contacts) <> 'array' or jsonb_array_length(p_contacts) > 3 then
    raise exception 'ERR_INVALID_CONTACTS';
  end if;
  for v_c in select * from jsonb_array_elements(p_contacts) loop
    if jsonb_typeof(v_c) <> 'object' then raise exception 'ERR_INVALID_CONTACTS'; end if;
    v_nome := btrim(coalesce(v_c->>'name', ''));
    v_tel  := btrim(coalesce(v_c->>'phone', ''));
    v_rel  := nullif(btrim(coalesce(v_c->>'relation', '')), '');
    if char_length(v_nome) not between 1 and 60
       or v_tel !~ '^\+?[0-9 ()-]{8,20}$' or char_length(regexp_replace(v_tel, '\D', '', 'g')) < 8
       or char_length(v_rel) > 30 then
      raise exception 'ERR_INVALID_CONTACTS';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('name', v_nome, 'phone', v_tel, 'relation', v_rel)));
  end loop;

  p_blood_type  := nullif(btrim(p_blood_type), '');
  p_allergies   := nullif(btrim(p_allergies), '');
  p_medications := nullif(btrim(p_medications), '');
  p_health_plan := nullif(btrim(p_health_plan), '');
  p_notes       := nullif(btrim(p_notes), '');
  if p_share_with is null or p_share_with not in ('confirmed','organizer','nobody') then
    raise exception 'ERR_INVALID_INPUT';
  end if;
  if p_blood_type is not null and p_blood_type not in ('A+','A-','B+','B-','AB+','AB-','O+','O-') then
    raise exception 'ERR_INVALID_INPUT';
  end if;
  if char_length(p_allergies) > 500 or char_length(p_medications) > 500
     or char_length(p_health_plan) > 200 or char_length(p_notes) > 500 then
    raise exception 'ERR_INVALID_INPUT';
  end if;

  if jsonb_array_length(v_out) = 0 and p_blood_type is null and p_allergies is null
     and p_medications is null and p_health_plan is null and p_notes is null then
    delete from emergency_info where user_id = v_uid;
    return;
  end if;

  insert into emergency_info (user_id, contacts, blood_type, allergies, medications, health_plan, notes, share_with, updated_at)
  values (v_uid, v_out, p_blood_type, p_allergies, p_medications, p_health_plan, p_notes, p_share_with, now())
  on conflict (user_id) do update
    set contacts = excluded.contacts, blood_type = excluded.blood_type, allergies = excluded.allergies,
        medications = excluded.medications, health_plan = excluded.health_plan, notes = excluded.notes,
        share_with = excluded.share_with, updated_at = now();
end $$;

create function public.delete_emergency_info() returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  delete from emergency_info where user_id = v_uid;
  delete from emergency_access_log where subject_id = v_uid;
end $$;

-- ---------- Quem pode ver ----------
-- Pode quando: janela aberta, evento não cancelado, a pessoa confirmada e
-- com dados, e quem pede atende à escolha dela.
create function private.can_view_emergency(p_event uuid, p_viewer uuid, p_subject uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_viewer <> p_subject and exists (
    select 1
      from events e
      join event_participants s on s.event_id = e.id and s.user_id = p_subject and s.rsvp = 'confirmed'
      join emergency_info i     on i.user_id = p_subject
      join profiles sp          on sp.id = p_subject and sp.deleted_at is null
     where e.id = p_event
       and e.status <> 'cancelled'
       and now() >= e.alert_at
       and now() <  (case when e.status = 'finished' then least(e.finished_at, e.ends_at) else e.ends_at end) + interval '2 hours'
       and (   (i.share_with = 'confirmed'
                and exists (select 1 from event_participants v
                             where v.event_id = e.id and v.user_id = p_viewer and v.rsvp = 'confirmed'))
            or (i.share_with in ('confirmed','organizer') and e.organizer_id = p_viewer)));
$$;
revoke all on function private.can_view_emergency(uuid, uuid, uuid) from public, anon, authenticated;

-- Quem do evento tem dados de emergência que eu posso abrir agora (sem registrar)
create function public.list_emergency_available(p_event uuid)
returns table (user_id uuid)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := private.require_uid();
begin
  return query
  select p.user_id from event_participants p
   where p.event_id = p_event and private.can_view_emergency(p_event, v_uid, p.user_id);
end $$;

-- Abre os dados de uma pessoa: registra e avisa a pessoa
create function public.get_emergency_info(p_event uuid, p_user uuid)
returns table (display_name text, contacts jsonb, blood_type text, allergies text,
               medications text, health_plan text, notes text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := private.require_uid();
begin
  if not private.can_view_emergency(p_event, v_uid, p_user) then
    raise exception 'ERR_EMERGENCY_UNAVAILABLE';   -- não diz se a pessoa tem dados
  end if;

  insert into emergency_access_log (subject_id, viewer_id, event_id) values (p_user, v_uid, p_event);
  insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id)
  values (p_event, p_user, 'emergency_view', 'em:' || v_uid, v_uid)
  on conflict do nothing;

  return query
  select pr.display_name, i.contacts, i.blood_type, i.allergies, i.medications, i.health_plan, i.notes
    from emergency_info i join profiles pr on pr.id = i.user_id
   where i.user_id = p_user;
end $$;

-- Quem abriu os meus dados (perfil)
create function public.list_emergency_access(p_limit int default 30)
returns table (viewer_name text, viewer_avatar_url text, event_title text, viewed_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := private.require_uid();
begin
  return query
  select v.display_name, v.avatar_url, e.title, l.created_at
    from emergency_access_log l
    join profiles v on v.id = l.viewer_id
    join events e   on e.id = l.event_id
   where l.subject_id = v_uid
   order by l.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;

revoke all on function public.set_emergency_info(jsonb, text, text, text, text, text, text) from public, anon;
revoke all on function public.delete_emergency_info() from public, anon;
revoke all on function public.list_emergency_available(uuid) from public, anon;
revoke all on function public.get_emergency_info(uuid, uuid) from public, anon;
revoke all on function public.list_emergency_access(int) from public, anon;
grant execute on function public.set_emergency_info(jsonb, text, text, text, text, text, text) to authenticated;
grant execute on function public.delete_emergency_info() to authenticated;
grant execute on function public.list_emergency_available(uuid) to authenticated;
grant execute on function public.get_emergency_info(uuid, uuid) to authenticated;
grant execute on function public.list_emergency_access(int) to authenticated;

-- ---------- Excluir a conta apaga os dados de emergência ----------
create function private.drop_emergency_on_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from emergency_info where user_id = new.id;
  delete from emergency_access_log where subject_id = new.id;
  return null;
end $$;
create trigger trg_profile_deleted_emergency
  after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.drop_emergency_on_delete();

-- ---------- claim_push_batch: o aviso de emergência vale até 2 h depois do fim ----------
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
  -- do evento encerrar (o de emergência vale até 2 h depois do fim)
  -- do evento encerrar
  update push_deliveries d set state = 'skipped', last_error = 'expired'
    from events e
   where e.id = d.event_id and d.state = 'queued'
     and (   (d.kind in ('readiness','event_invite') and (e.status = 'cancelled' or now() >= e.starts_at))
          or (d.kind in ('late_departure','status_update') and e.status = 'cancelled')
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
