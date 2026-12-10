-- =====================================================================
-- Ponto · Migration 004 · Amigos e grupos
-- Requer 001 a 003.
--
-- Amizade (pedido e aceite, vale para os dois lados). Como achar alguém:
--   - sugestões: quem dividiu eventos comigo (list_friend_suggestions);
--   - link/código de amizade: quem abre o link de outra pessoa vira amigo
--     dela na hora (quem compartilhou o link já concordou). O dono troca
--     o código quando quiser (reset_friend_code);
--   - busca por e-mail exato e confirmado (find_user_by_email).
--
-- Grupo compartilhado: os membros veem o grupo e quem está nele.
--   owner  (um por grupo) renomeia, apaga, define admins, passa a posse;
--   admin  convida amigos, gera o link do grupo, remove membros;
--   member usa o grupo para convidar a um evento e pode sair.
--   Quem é convidado por um admin aceita ou recusa. Quem entra pelo link
--   do grupo já entra como membro. Máximo de 200 pessoas por grupo.
--
-- Convite de evento: o organizador escolhe um grupo e/ou amigos
--   (invite_to_event). As pessoas entram com rsvp 'invited', recebem push e
--   respondem com set_rsvp. O link de convite continua valendo.
--
-- Pushes sociais (pedido de amizade, convite de grupo) não têm evento:
-- push_deliveries.event_id passa a aceitar nulo.
--
-- Valores novos de enum só aparecem dentro de funções plpgsql: o Postgres
-- não deixa usar um valor criado por ADD VALUE na mesma transação.
-- =====================================================================

-- ---------- Tipos ----------
create type public.friendship_state    as enum ('pending','accepted');
create type public.group_member_status as enum ('invited','active');
alter type public.join_source add value if not exists 'invite';
alter type public.push_kind   add value if not exists 'event_invite';
alter type public.push_kind   add value if not exists 'friend_request';
alter type public.push_kind   add value if not exists 'group_invite';

-- =====================================================================
-- 1) AMIZADES
-- =====================================================================
-- Uma linha por par, nos dois sentidos (índice único em least/greatest).
-- Recusar, cancelar o pedido ou desfazer a amizade apaga a linha.
create table public.friendships (
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  state        public.friendship_state not null default 'pending',
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  primary key (requester_id, addressee_id),
  constraint friendships_not_self_chk check (requester_id <> addressee_id),
  constraint friendships_accepted_chk check ((state = 'accepted') = (accepted_at is not null))
);
create unique index friendships_pair_idx on public.friendships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_addressee_idx on public.friendships (addressee_id);

-- Código do link de amizade. Fica fora de profiles para não aparecer a quem
-- pode ler o perfil (quem tem o código vira amigo sem pedido).
create table public.friend_codes (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  code       text not null unique check (code ~ '^[0-9A-Za-z]{12}$'),
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 2) GRUPOS (tabelas da 001, agora em uso)
-- =====================================================================
alter table public.groups
  add constraint groups_name_chk check (char_length(btrim(name)) between 1 and 60) not valid;
create index if not exists groups_owner_idx on public.groups (owner_id);

alter table public.group_members
  add column if not exists status     public.group_member_status not null default 'active',
  add column if not exists invited_by uuid references public.profiles(id) on delete set null,
  add column if not exists invited_at timestamptz not null default now();
alter table public.group_members alter column status drop default;
-- joined_at: quando a pessoa passou a membro ativo (nulo enquanto convidada)
alter table public.group_members alter column joined_at drop not null;
alter table public.group_members alter column joined_at drop default;
alter table public.group_members
  add constraint group_members_joined_chk check ((status = 'active') = (joined_at is not null));
create unique index group_members_one_owner_idx on public.group_members (group_id) where role = 'owner';

-- Código do link do grupo. Separado para só owner e admin verem.
create table public.group_invite_codes (
  group_id   uuid primary key references public.groups(id) on delete cascade,
  code       text not null unique default public.gen_invite_code()
             check (code ~ '^[0-9A-Za-z]{22}$'),
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 3) PUSHES SEM EVENTO
-- =====================================================================
alter table public.push_deliveries alter column event_id drop not null;
alter table public.push_deliveries
  add column if not exists group_id uuid references public.groups(id) on delete cascade;
alter table public.push_deliveries
  drop constraint if exists push_deliveries_event_id_user_id_kind_dedupe_key_key;
-- nulls not distinct: com event_id nulo, o par (user_id, kind, dedupe_key)
-- continua impedindo push duplicado
alter table public.push_deliveries
  add constraint push_deliveries_dedupe_key
  unique nulls not distinct (event_id, user_id, kind, dedupe_key);

-- =====================================================================
-- 4) FUNÇÕES USADAS NAS POLICIES (public: a policy roda com o papel de
--    quem consulta, que precisa poder executá-las)
-- =====================================================================
create function public.is_group_member(p_group uuid, p_include_invited boolean default false)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members
                  where group_id = p_group and user_id = auth.uid()
                    and (status = 'active' or p_include_invited));
$$;

-- Perfil visível: o próprio, quem divide evento, amizade (inclusive pedido
-- pendente, para ver quem pediu) e quem divide grupo.
create function public.can_see_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user = auth.uid()
      or exists (select 1 from event_participants a join event_participants b using (event_id)
                  where a.user_id = auth.uid() and b.user_id = p_user)
      or exists (select 1 from friendships f
                  where (f.requester_id = auth.uid() and f.addressee_id = p_user)
                     or (f.addressee_id = auth.uid() and f.requester_id = p_user))
      or exists (select 1 from group_members a join group_members b using (group_id)
                  where a.user_id = auth.uid() and b.user_id = p_user);
$$;

-- =====================================================================
-- 5) FUNÇÕES INTERNAS
-- =====================================================================
create function private.are_friends(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from friendships
                  where least(requester_id, addressee_id) = least(p_a, p_b)
                    and greatest(requester_id, addressee_id) = greatest(p_a, p_b)
                    and state = 'accepted');
$$;

-- Torna os dois amigos (aceita o pedido pendente, se houver)
create function private.befriend(p_a uuid, p_b uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update friendships set state = 'accepted', accepted_at = now()
   where least(requester_id, addressee_id) = least(p_a, p_b)
     and greatest(requester_id, addressee_id) = greatest(p_a, p_b)
     and state = 'pending';
  if not found then
    insert into friendships (requester_id, addressee_id, state, accepted_at)
    values (p_a, p_b, 'accepted', now())
    on conflict do nothing;
  end if;
end $$;

-- Papel de membro ativo no grupo (nulo se não for membro ativo)
create function private.group_role(p_group uuid, p_user uuid) returns public.member_role
language sql stable security definer set search_path = public as $$
  select role from group_members
   where group_id = p_group and user_id = p_user and status = 'active';
$$;

-- Exige owner ou admin. Quem não é membro recebe ERR_GROUP_NOT_FOUND, para
-- não revelar que o grupo existe.
create function private.require_group_admin(p_group uuid, p_user uuid) returns public.member_role
language plpgsql stable security definer set search_path = public as $$
declare v_role public.member_role := private.group_role(p_group, p_user);
begin
  if v_role is null then raise exception 'ERR_GROUP_NOT_FOUND'; end if;
  if v_role = 'member' then raise exception 'ERR_NOT_GROUP_ADMIN'; end if;
  return v_role;
end $$;

create function private.validate_group_name(p_name text) returns text
language plpgsql immutable as $$
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 60 then
    raise exception 'ERR_INVALID_NAME';
  end if;
  return btrim(p_name);
end $$;

-- Convida amigos de p_inviter para o grupo (status 'invited') e enfileira
-- o push. Quem já está no grupo é ignorado. Devolve quantos foram convidados.
create function private.add_group_invites(p_group uuid, p_inviter uuid, p_users uuid[])
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_users uuid[];
  v_n     int;
begin
  select coalesce(array_agg(distinct u), '{}') into v_users
    from unnest(coalesce(p_users, '{}')) u
   where u is distinct from p_inviter;
  if cardinality(v_users) = 0 then return 0; end if;
  if cardinality(v_users) > 200 then raise exception 'ERR_TOO_MANY'; end if;

  if exists (select 1 from unnest(v_users) u
              where u is null
                 or not private.are_friends(p_inviter, u)
                 or not exists (select 1 from profiles p where p.id = u and p.deleted_at is null)) then
    raise exception 'ERR_NOT_FRIEND';
  end if;

  perform 1 from groups where id = p_group for update;    -- serializa a contagem
  if (select count(*) from group_members where group_id = p_group)
     + (select count(*) from unnest(v_users) u
         where not exists (select 1 from group_members m
                            where m.group_id = p_group and m.user_id = u)) > 200 then
    raise exception 'ERR_GROUP_FULL';
  end if;

  with ins as (
    insert into group_members (group_id, user_id, role, status, invited_by, invited_at, joined_at)
    select p_group, u, 'member', 'invited', p_inviter, now(), null from unnest(v_users) u
    on conflict do nothing
    returning user_id
  ), q as (
    insert into push_deliveries (user_id, kind, dedupe_key, subject_user_id, group_id)
    select user_id, 'group_invite', 'group:' || p_group, p_inviter, p_group from ins
    on conflict do nothing
  )
  select count(*) into v_n from ins;
  return v_n;
end $$;

-- Mesmas regras da 003, agora incluindo quem foi convidado e não respondeu
-- (cancelamento e mudança de horário).
create or replace function private.enqueue_push(
  p_event uuid, p_kind public.push_kind, p_dedupe text, p_exclude_user uuid
) returns void language sql security definer set search_path = public as $$
  insert into push_deliveries (event_id, user_id, kind, dedupe_key)
  select p.event_id, p.user_id, p_kind, p_dedupe
    from event_participants p join profiles pr on pr.id = p.user_id
   where p.event_id = p_event and p.rsvp in ('invited','confirmed','maybe')
     and pr.deleted_at is null and p.user_id is distinct from p_exclude_user
  on conflict do nothing;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- =====================================================================
-- 6) API DO APP: AMIGOS
-- =====================================================================
-- Envia pedido. Se a outra pessoa já tinha pedido, vira amizade na hora.
-- Devolve o estado resultante.
create function public.send_friend_request(p_user uuid) returns public.friendship_state
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.friendships;
begin
  if p_user is null or p_user = v_uid then raise exception 'ERR_INVALID_USER'; end if;
  if not exists (select 1 from profiles where id = p_user and deleted_at is null) then
    raise exception 'ERR_USER_NOT_FOUND';
  end if;

  select * into v_row from friendships
   where least(requester_id, addressee_id) = least(v_uid, p_user)
     and greatest(requester_id, addressee_id) = greatest(v_uid, p_user)
   for update;
  if found then
    if v_row.state = 'accepted' or v_row.requester_id = v_uid then return v_row.state; end if;
    perform private.befriend(v_uid, p_user);          -- pedido dele para mim
    return 'accepted';
  end if;

  if (select count(*) from friendships where requester_id = v_uid and state = 'pending') >= 50 then
    raise exception 'ERR_TOO_MANY_REQUESTS';
  end if;

  insert into friendships (requester_id, addressee_id) values (v_uid, p_user);
  insert into push_deliveries (user_id, kind, dedupe_key, subject_user_id)
  values (p_user, 'friend_request', 'friend:' || v_uid, v_uid)
  on conflict do nothing;                               -- um push por par, mesmo se pedir de novo
  return 'pending';
end $$;

-- Aceita ou recusa um pedido recebido. Recusar apaga o pedido.
create function public.respond_friend_request(p_user uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  perform 1 from friendships
   where requester_id = p_user and addressee_id = v_uid and state = 'pending'
   for update;
  if not found then raise exception 'ERR_REQUEST_NOT_FOUND'; end if;

  if p_accept then
    update friendships set state = 'accepted', accepted_at = now()
     where requester_id = p_user and addressee_id = v_uid;
  else
    delete from friendships where requester_id = p_user and addressee_id = v_uid;
  end if;
end $$;

-- Desfaz a amizade, cancela o pedido enviado ou recusa o recebido. Idempotente.
-- Não tira a pessoa de grupos nem de eventos.
create function public.remove_friend(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  delete from friendships
   where least(requester_id, addressee_id) = least(v_uid, p_user)
     and greatest(requester_id, addressee_id) = greatest(v_uid, p_user);
end $$;

-- Amigos e pedidos. state: 'friend', 'incoming' (recebido) ou 'outgoing' (enviado).
create function public.list_friends()
returns table (user_id uuid, display_name text, avatar_url text, state text, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := private.require_uid();
begin
  return query
  select pr.id, pr.display_name, pr.avatar_url,
         case when f.state = 'accepted' then 'friend'
              when f.addressee_id = v_uid then 'incoming'
              else 'outgoing' end,
         coalesce(f.accepted_at, f.created_at)
    from friendships f
    join profiles pr on pr.id = case when f.requester_id = v_uid then f.addressee_id else f.requester_id end
   where (f.requester_id = v_uid or f.addressee_id = v_uid) and pr.deleted_at is null
   order by 4, pr.display_name;
end $$;

-- Quem confirmou ou marcou "talvez" em eventos em que eu também estava,
-- sem amizade nem pedido entre nós. Os mais recentes primeiro.
create function public.list_friend_suggestions(p_limit int default 30)
returns table (user_id uuid, display_name text, avatar_url text, shared_events int, last_event_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := private.require_uid();
begin
  return query
  select pr.id, pr.display_name, pr.avatar_url, count(*)::int, max(e.starts_at)
    from event_participants me
    join event_participants o on o.event_id = me.event_id and o.user_id <> me.user_id
    join events e    on e.id  = me.event_id
    join profiles pr on pr.id = o.user_id
   where me.user_id = v_uid and e.status <> 'cancelled'
     and me.rsvp in ('confirmed','maybe') and o.rsvp in ('confirmed','maybe')
     and pr.deleted_at is null
     and not exists (select 1 from friendships f
                      where least(f.requester_id, f.addressee_id) = least(v_uid, pr.id)
                        and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, pr.id))
   group by pr.id, pr.display_name, pr.avatar_url
   order by max(e.starts_at) desc, count(*) desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;

-- Busca por e-mail exato e confirmado. Não acha a si mesmo nem conta excluída.
-- friendship: 'friend', 'incoming', 'outgoing' ou nulo.
create function public.find_user_by_email(p_email text)
returns table (user_id uuid, display_name text, avatar_url text, friendship text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_uid   uuid := private.require_uid();
  v_email text := lower(btrim(p_email));
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'ERR_INVALID_EMAIL';
  end if;
  return query
  select pr.id, pr.display_name, pr.avatar_url,
         case when f.state = 'accepted' then 'friend'
              when f.addressee_id = v_uid then 'incoming'
              when f.requester_id = v_uid then 'outgoing' end
    from auth.users u
    join profiles pr on pr.id = u.id
    left join friendships f
      on least(f.requester_id, f.addressee_id) = least(v_uid, pr.id)
     and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, pr.id)
   where u.email = v_email and u.email_confirmed_at is not null
     and pr.deleted_at is null and pr.id <> v_uid;
end $$;

-- Código do meu link de amizade (criado na primeira chamada)
create function public.get_my_friend_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_code text;
begin
  insert into friend_codes (user_id, code) values (v_uid, public.gen_invite_code(12))
  on conflict (user_id) do nothing;
  select code into v_code from friend_codes where user_id = v_uid;
  return v_code;
end $$;

-- Troca o código: links já enviados deixam de valer
create function public.reset_friend_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_code text := public.gen_invite_code(12);
begin
  insert into friend_codes (user_id, code) values (v_uid, v_code)
  on conflict (user_id) do update set code = excluded.code, created_at = now();
  return v_code;
end $$;

-- Tela do link de amizade (app e página web)
create function public.get_friend_invite(p_code text)
returns table (display_name text, avatar_url text, is_me boolean, is_friend boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := auth.uid();
begin
  return query
  select pr.display_name, pr.avatar_url, pr.id = v_uid,
         v_uid is not null and private.are_friends(v_uid, pr.id)
    from friend_codes c join profiles pr on pr.id = c.user_id
   where c.code = p_code and pr.deleted_at is null;
  if not found then raise exception 'ERR_FRIEND_CODE_NOT_FOUND'; end if;
end $$;

-- Abrir o link de amizade de alguém: vira amigo na hora. Devolve o id da pessoa.
create function public.add_friend_by_code(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_owner uuid;
begin
  select c.user_id into v_owner
    from friend_codes c join profiles pr on pr.id = c.user_id
   where c.code = p_code and pr.deleted_at is null;
  if v_owner is null then raise exception 'ERR_FRIEND_CODE_NOT_FOUND'; end if;
  if v_owner = v_uid then raise exception 'ERR_INVALID_USER'; end if;
  perform private.befriend(v_uid, v_owner);
  return v_owner;
end $$;

-- =====================================================================
-- 7) API DO APP: GRUPOS
-- =====================================================================
-- Cria o grupo com quem criou como owner. p_members: amigos a convidar.
create function public.create_group(p_name text, p_members uuid[] default '{}')
returns public.groups
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.groups;
begin
  insert into groups (owner_id, name) values (v_uid, private.validate_group_name(p_name))
  returning * into v_row;
  insert into group_members (group_id, user_id, role, status, joined_at)
  values (v_row.id, v_uid, 'owner', 'active', now());
  perform private.add_group_invites(v_row.id, v_uid, p_members);
  return v_row;
end $$;

create function public.rename_group(p_group uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  perform private.require_group_admin(p_group, v_uid);
  update groups set name = private.validate_group_name(p_name) where id = p_group;
end $$;

-- Só o owner. Os eventos do grupo continuam, sem grupo.
create function public.delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if private.require_group_admin(p_group, v_uid) <> 'owner' then
    raise exception 'ERR_NOT_GROUP_OWNER';
  end if;
  delete from groups where id = p_group;
end $$;

-- Owner ou admin convida amigos seus. Devolve quantos foram convidados.
create function public.invite_to_group(p_group uuid, p_users uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  perform private.require_group_admin(p_group, v_uid);
  return private.add_group_invites(p_group, v_uid, p_users);
end $$;

create function public.respond_group_invite(p_group uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  perform 1 from group_members
   where group_id = p_group and user_id = v_uid and status = 'invited'
   for update;
  if not found then raise exception 'ERR_GROUP_NOT_FOUND'; end if;

  if p_accept then
    update group_members set status = 'active', joined_at = now()
     where group_id = p_group and user_id = v_uid;
  else
    delete from group_members where group_id = p_group and user_id = v_uid;
  end if;
end $$;

-- Sair do grupo. O owner precisa passar a posse ou apagar o grupo. Idempotente.
create function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if private.group_role(p_group, v_uid) = 'owner' then
    raise exception 'ERR_OWNER_CANNOT_LEAVE';
  end if;
  delete from group_members where group_id = p_group and user_id = v_uid;
end $$;

-- Owner remove qualquer um; admin remove só membros comuns (ou convites).
create function public.remove_group_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := private.require_uid();
  v_role   public.member_role := private.require_group_admin(p_group, v_uid);
  v_target public.member_role;
begin
  if p_user = v_uid then raise exception 'ERR_INVALID_USER'; end if;   -- para sair: leave_group
  select role into v_target from group_members where group_id = p_group and user_id = p_user;
  if not found then return; end if;
  if v_target <> 'member' and v_role <> 'owner' then raise exception 'ERR_NOT_GROUP_ADMIN'; end if;
  delete from group_members where group_id = p_group and user_id = p_user;
end $$;

-- Só o owner. 'admin' ou 'member' muda o papel; 'owner' passa a posse
-- (o owner antigo vira admin). O alvo precisa ser membro ativo.
create function public.set_group_role(p_group uuid, p_user uuid, p_role public.member_role)
returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := private.require_uid();
begin
  if private.require_group_admin(p_group, v_uid) <> 'owner' then
    raise exception 'ERR_NOT_GROUP_OWNER';
  end if;
  if p_role is null then raise exception 'ERR_INVALID_ROLE'; end if;
  if p_user = v_uid or private.group_role(p_group, p_user) is null then
    raise exception 'ERR_INVALID_USER';
  end if;

  if p_role = 'owner' then
    update group_members set role = 'admin' where group_id = p_group and user_id = v_uid;
    update group_members set role = 'owner' where group_id = p_group and user_id = p_user;
    update groups set owner_id = p_user where id = p_group;
  else
    update group_members set role = p_role where group_id = p_group and user_id = p_user;
  end if;
end $$;

-- Código do link do grupo (owner e admin). Criado na primeira chamada.
create function public.get_group_invite_link(p_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_code text;
begin
  perform private.require_group_admin(p_group, v_uid);
  insert into group_invite_codes (group_id) values (p_group) on conflict (group_id) do nothing;
  select code into v_code from group_invite_codes where group_id = p_group;
  return v_code;
end $$;

-- Troca o código: links já enviados deixam de valer
create function public.reset_group_invite_link(p_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_code text := public.gen_invite_code();
begin
  perform private.require_group_admin(p_group, v_uid);
  insert into group_invite_codes (group_id, code) values (p_group, v_code)
  on conflict (group_id) do update set code = excluded.code, created_at = now();
  return v_code;
end $$;

-- Tela do link do grupo (app e página web). Não lista os membros.
create function public.get_group_invite(p_code text)
returns table (group_name text, owner_name text, owner_avatar_url text, member_count int, is_member boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := auth.uid();
begin
  return query
  select g.name, o.display_name, o.avatar_url,
         (select count(*)::int from group_members m where m.group_id = g.id and m.status = 'active'),
         exists (select 1 from group_members m
                  where m.group_id = g.id and m.user_id = v_uid and m.status = 'active')
    from group_invite_codes c
    join groups g   on g.id = c.group_id
    join profiles o on o.id = g.owner_id
   where c.code = p_code;
  if not found then raise exception 'ERR_GROUP_INVITE_NOT_FOUND'; end if;
end $$;

-- Entrar pelo link do grupo: já entra como membro (ou aceita o convite
-- pendente). Devolve o id do grupo.
create function public.join_group(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_group uuid;
begin
  select group_id into v_group from group_invite_codes where code = p_code;
  if v_group is null then raise exception 'ERR_GROUP_INVITE_NOT_FOUND'; end if;
  perform 1 from groups where id = v_group for update;   -- serializa a contagem

  update group_members set status = 'active', joined_at = now()
   where group_id = v_group and user_id = v_uid and status = 'invited';
  if not found
     and not exists (select 1 from group_members where group_id = v_group and user_id = v_uid) then
    if (select count(*) from group_members where group_id = v_group) >= 200 then
      raise exception 'ERR_GROUP_FULL';
    end if;
    insert into group_members (group_id, user_id, role, status, joined_at)
    values (v_group, v_uid, 'member', 'active', now());
  end if;
  return v_group;
end $$;

-- =====================================================================
-- 8) API DO APP: CONVIDAR PARA O EVENTO
-- =====================================================================
-- Organizador convida amigos (p_users) e/ou os membros ativos de um grupo
-- de que participa (p_group). Membros do grupo também podem vir em p_users.
-- Quem já participa (por convite, link ou recusa) é ignorado. O primeiro
-- grupo usado fica gravado em events.group_id. Devolve quantos foram convidados.
create function public.invite_to_event(p_event uuid, p_users uuid[] default '{}', p_group uuid default null)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := private.require_uid();
  v_evt   public.events;
  v_users uuid[];
  v_n     int;
begin
  select * into v_evt from events where id = p_event for update;
  if not found or v_evt.organizer_id <> v_uid then raise exception 'ERR_NOT_ORGANIZER'; end if;
  if v_evt.status = 'cancelled' then raise exception 'ERR_EVENT_CANCELLED'; end if;
  if now() >= v_evt.starts_at then raise exception 'ERR_EVENT_PAST'; end if;
  if p_group is not null and private.group_role(p_group, v_uid) is null then
    raise exception 'ERR_GROUP_NOT_FOUND';
  end if;

  select coalesce(array_agg(distinct u), '{}') into v_users
    from unnest(coalesce(p_users, '{}')) u
   where u is distinct from v_uid;
  if cardinality(v_users) > 200 then raise exception 'ERR_TOO_MANY'; end if;
  if exists (select 1 from unnest(v_users) u
              where u is null
                 or not (   private.are_friends(v_uid, u)
                         or (p_group is not null and private.group_role(p_group, u) is not null))) then
    raise exception 'ERR_NOT_FRIEND';
  end if;

  if p_group is not null then
    select coalesce(array_agg(distinct u), '{}') into v_users
      from (select unnest(v_users) u
            union
            select m.user_id from group_members m
             where m.group_id = p_group and m.status = 'active' and m.user_id <> v_uid) s;
    if v_evt.group_id is null then
      update events set group_id = p_group where id = p_event;
    end if;
  end if;

  with ins as (
    insert into event_participants (event_id, user_id, rsvp, joined_via)
    select p_event, u, 'invited', 'invite'
      from unnest(v_users) u join profiles pr on pr.id = u and pr.deleted_at is null
    on conflict do nothing
    returning user_id
  ), l as (
    insert into event_status_log (event_id, user_id, kind, from_rsvp, to_rsvp, source)
    select p_event, user_id, 'rsvp', null, 'invited', 'system' from ins
  ), q as (
    insert into push_deliveries (event_id, user_id, kind, dedupe_key, subject_user_id)
    select p_event, user_id, 'event_invite', 'invite', v_uid from ins
    on conflict do nothing
  )
  select count(*) into v_n from ins;
  return v_n;
end $$;

-- =====================================================================
-- 9) WORKER: pushes sem evento e convites
-- =====================================================================
-- O tipo de retorno muda (group_id e group_name): precisa recriar.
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
         array(select t.token from device_tokens t
                where t.user_id = u.user_id and t.active order by t.last_seen desc),
         (select s.display_name from profiles s where s.id = u.subject_user_id),
         u.group_id, g.name
    from u
    join profiles pr     on pr.id = u.user_id
    left join events e   on e.id  = u.event_id
    left join groups g   on g.id  = u.group_id;
end $$;

-- =====================================================================
-- 10) EXCLUSÃO DE CONTA: também amigos e grupos
-- =====================================================================
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_row  record;
  v_next uuid;
begin
  for v_row in select id from events
                where organizer_id = v_uid and status = 'scheduled' and starts_at > now() loop
    perform private.cancel_event(v_row.id, v_uid);
  end loop;

  for v_row in select p.event_id from event_participants p join events e on e.id = p.event_id
                where p.user_id = v_uid and e.organizer_id <> v_uid
                  and e.status = 'scheduled' and e.starts_at > now()
                  and p.rsvp in ('invited','confirmed','maybe') loop
    perform private.apply_rsvp(v_row.event_id, v_uid, 'declined', 'system');
  end loop;

  -- Grupos que a pessoa é dona: passam para o admin mais antigo, senão para
  -- o membro mais antigo. Sem ninguém, o grupo é apagado.
  for v_row in select id from groups where owner_id = v_uid loop
    select m.user_id into v_next from group_members m
     where m.group_id = v_row.id and m.user_id <> v_uid and m.status = 'active'
     order by (m.role = 'admin') desc, m.joined_at
     limit 1;
    if v_next is null then
      delete from groups where id = v_row.id;
    else
      delete from group_members where group_id = v_row.id and user_id = v_uid;
      update group_members set role = 'owner' where group_id = v_row.id and user_id = v_next;
      update groups set owner_id = v_next where id = v_row.id;
    end if;
  end loop;
  delete from group_members where user_id = v_uid;
  delete from friendships where v_uid in (requester_id, addressee_id);
  delete from friend_codes where user_id = v_uid;

  update push_deliveries set state = 'skipped', last_error = 'account_deleted'
   where (user_id = v_uid or subject_user_id = v_uid) and state = 'queued';
  delete from device_tokens where user_id = v_uid;
  delete from external_connections where user_id = v_uid;   -- tokens vão em cascata

  update profiles
     set display_name = 'Participante removido', avatar_url = null, deleted_at = now()
   where id = v_uid;
end $$;

-- =====================================================================
-- 11) RLS E PERMISSÕES
-- =====================================================================
alter table public.friendships        enable row level security;
alter table public.friend_codes       enable row level security;   -- sem policies: só pelas funções
alter table public.group_invite_codes enable row level security;   -- sem policies: só pelas funções

create policy friendships_select on public.friendships for select
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (public.can_see_profile(id));

-- Grupo: membros ativos e convidados veem o grupo. A lista de membros só
-- aparece para membros ativos (o convidado vê a própria linha).
drop policy if exists groups_select on public.groups;
drop policy if exists groups_insert on public.groups;
drop policy if exists groups_update on public.groups;
drop policy if exists gm_select     on public.group_members;
create policy groups_select on public.groups for select
  using (public.is_group_member(id, true));
create policy gm_select on public.group_members for select
  using (user_id = auth.uid() or public.is_group_member(group_id));

-- Escrita só pelas funções
revoke insert, update, delete, truncate on
  public.friendships, public.friend_codes, public.group_invite_codes,
  public.groups, public.group_members
from anon, authenticated;
revoke select on public.friend_codes, public.group_invite_codes from anon, authenticated;

revoke all on function
  public.is_group_member(uuid, boolean),
  public.can_see_profile(uuid),
  public.send_friend_request(uuid),
  public.respond_friend_request(uuid, boolean),
  public.remove_friend(uuid),
  public.list_friends(),
  public.list_friend_suggestions(int),
  public.find_user_by_email(text),
  public.get_my_friend_code(),
  public.reset_friend_code(),
  public.get_friend_invite(text),
  public.add_friend_by_code(text),
  public.create_group(text, uuid[]),
  public.rename_group(uuid, text),
  public.delete_group(uuid),
  public.invite_to_group(uuid, uuid[]),
  public.respond_group_invite(uuid, boolean),
  public.leave_group(uuid),
  public.remove_group_member(uuid, uuid),
  public.set_group_role(uuid, uuid, public.member_role),
  public.get_group_invite_link(uuid),
  public.reset_group_invite_link(uuid),
  public.get_group_invite(text),
  public.join_group(text),
  public.invite_to_event(uuid, uuid[], uuid),
  public.claim_push_batch(int)
from public, anon, authenticated;

-- Usadas nas policies: quem consulta precisa executar (sem login, dão falso)
grant execute on function
  public.is_group_member(uuid, boolean),
  public.can_see_profile(uuid)
to anon, authenticated;

grant execute on function
  public.get_friend_invite(text),
  public.get_group_invite(text)
to anon, authenticated;

grant execute on function
  public.send_friend_request(uuid),
  public.respond_friend_request(uuid, boolean),
  public.remove_friend(uuid),
  public.list_friends(),
  public.list_friend_suggestions(int),
  public.find_user_by_email(text),
  public.get_my_friend_code(),
  public.reset_friend_code(),
  public.add_friend_by_code(text),
  public.create_group(text, uuid[]),
  public.rename_group(uuid, text),
  public.delete_group(uuid),
  public.invite_to_group(uuid, uuid[]),
  public.respond_group_invite(uuid, boolean),
  public.leave_group(uuid),
  public.remove_group_member(uuid, uuid),
  public.set_group_role(uuid, uuid, public.member_role),
  public.get_group_invite_link(uuid),
  public.reset_group_invite_link(uuid),
  public.join_group(text),
  public.invite_to_event(uuid, uuid[], uuid)
to authenticated;

grant execute on function public.claim_push_batch(int) to service_role;
