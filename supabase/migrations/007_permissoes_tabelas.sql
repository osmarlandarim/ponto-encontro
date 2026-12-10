-- =====================================================================
-- Ponto · Migration 007 · Permissões explícitas nas tabelas
-- Projetos novos do Supabase não dão mais SELECT/INSERT/... automático em
-- tabelas de public para anon, authenticated e service_role. Sem isto o
-- app recebe "permission denied for table ..." ao ler o painel.
--
-- Segue a SPEC 10.2:
--   authenticated: só leitura; a RLS decide quais linhas cada um vê.
--                  Escrita continua só pelas funções (security definer).
--                  UPDATE de profiles (nome, foto, fuso) já vem da 003.
--   anon:          nada nas tabelas (só a função get_invite e afins).
--   service_role:  tudo (Edge Functions: tokens de push e recibos).
-- =====================================================================

grant select on
  public.profiles,
  public.events,
  public.event_participants,
  public.event_status_log,
  public.friendships,
  public.groups,
  public.group_members
to authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
