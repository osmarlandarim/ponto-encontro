-- 019 · Foto do perfil e do grupo
--
-- Bucket "fotos", público para leitura: a foto aparece no convite, que abre
-- sem login. O nome do arquivo é sorteado, e não dá para listar os de outros.
--   pessoas/<id da pessoa>/<sorteado>.jpg   só a própria pessoa grava e apaga
--   grupos/<id do grupo>/<sorteado>.jpg     só dono e admin gravam e apagam
-- O app reduz para 512 x 512 em JPEG antes de enviar (bem menos de 1 MB).
-- profiles.avatar_url já existia (001); groups.photo_path guarda só o caminho.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 1048576, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

alter table public.groups add column photo_path text;

-- Quem mexe em um arquivo do bucket. Compara texto com texto: um caminho que
-- não traz um uuid dá falso, e não erro.
create function public.can_edit_photo(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and p_name ~ '^(pessoas|grupos)/[0-9a-f-]{36}/[0-9A-Za-z-]{8,64}\.jpg$'
     and case split_part(p_name, '/', 1)
           when 'pessoas' then split_part(p_name, '/', 2) = auth.uid()::text
           else exists (
             select 1 from group_members m
              where m.group_id::text = split_part(p_name, '/', 2)
                and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner','admin'))
         end;
$$;

-- O select é exigido para apagar; a leitura da foto é pela URL pública.
create policy fotos_select on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.can_edit_photo(name));
create policy fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.can_edit_photo(name));
create policy fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.can_edit_photo(name));

-- Troca a foto do grupo (dono e admin). Nulo remove.
create function public.set_group_photo(p_group uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform private.require_group_admin(p_group, auth.uid());
  if p_path is not null
     and (p_path not like 'grupos/' || p_group::text || '/%' or not can_edit_photo(p_path)) then
    raise exception 'ERR_INVALID_INPUT';
  end if;
  update groups set photo_path = p_path where id = p_group;
end $$;

-- O convite do grupo mostra a foto (coluna nova no fim; recria porque o
-- retorno mudou).
drop function public.get_group_invite(text);
create function public.get_group_invite(p_code text)
returns table (group_name text, owner_name text, owner_avatar_url text, member_count int, is_member boolean, group_photo_path text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_uid uuid := auth.uid();
begin
  return query
  select g.name, o.display_name, o.avatar_url,
         (select count(*)::int from group_members m where m.group_id = g.id and m.status = 'active'),
         exists (select 1 from group_members m
                  where m.group_id = g.id and m.user_id = v_uid and m.status = 'active'),
         g.photo_path
    from group_invite_codes c
    join groups g   on g.id = c.group_id
    join profiles o on o.id = g.owner_id
   where c.code = p_code;
  if not found then raise exception 'ERR_GROUP_INVITE_NOT_FOUND'; end if;
end $$;

revoke all on function public.can_edit_photo(text), public.set_group_photo(uuid, text), public.get_group_invite(text)
  from public, anon, authenticated;
grant execute on function public.can_edit_photo(text), public.set_group_photo(uuid, text) to authenticated;
grant execute on function public.get_group_invite(text) to anon, authenticated;
