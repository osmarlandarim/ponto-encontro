-- =====================================================================
-- Ponto · Migration 010 · O dono também pode sair do grupo
-- Requer 004.
--
-- Antes o dono recebia ERR_OWNER_CANNOT_LEAVE e precisava passar a posse
-- antes de sair. Agora a posse passa sozinha, com a mesma regra da
-- exclusão de conta: para o admin mais antigo, senão para o membro mais
-- antigo. Se não sobra ninguém ativo, o grupo é apagado (os eventos
-- continuam, sem grupo). Devolve 'left', 'handed_over' ou 'deleted'.
-- =====================================================================

drop function public.leave_group(uuid);

create function public.leave_group(p_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := private.require_uid();
  v_next uuid;
begin
  -- Trava o grupo: duas saídas ao mesmo tempo não deixam o grupo sem dono
  perform 1 from groups where id = p_group for update;
  if not found then return 'left'; end if;   -- idempotente

  if private.group_role(p_group, v_uid) is distinct from 'owner' then
    delete from group_members where group_id = p_group and user_id = v_uid;
    return 'left';
  end if;

  select m.user_id into v_next from group_members m
   where m.group_id = p_group and m.user_id <> v_uid and m.status = 'active'
   order by (m.role = 'admin') desc, m.joined_at
   limit 1;

  if v_next is null then
    delete from groups where id = p_group;
    return 'deleted';
  end if;

  delete from group_members where group_id = p_group and user_id = v_uid;
  update group_members set role = 'owner' where group_id = p_group and user_id = v_next;
  update groups set owner_id = v_next where id = p_group;
  return 'handed_over';
end $$;

revoke all on function public.leave_group(uuid) from public, anon;
grant execute on function public.leave_group(uuid) to authenticated;
