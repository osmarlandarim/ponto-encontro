\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Usuários
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.com','{"full_name":"Ana"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.com','{}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.com','{}');

create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated, anon, service_role;

-- helper: espera erro com mensagem
create function pg_temp.expect_err(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm like p_msg then raise notice 'OK erro %', sqlerrm; return; end if;
    raise exception 'esperava % e veio %', p_msg, sqlerrm;
  end;
  raise exception 'esperava erro % e não houve', p_msg;
end $$;
create function pg_temp.ok(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FALHOU: %', p_msg; end if; raise notice 'OK %', p_msg; end $$;

-- ===== A cria evento (alerta e timeout já vencidos) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.expect_err($$insert into events (organizer_id,title,starts_at) values (auth.uid(),'x',now()+interval '1 day')$$, '%permission denied%');
select pg_temp.expect_err($$select create_event('Pedal', now()+interval '5 min')$$, 'ERR_INVALID_TIME');
select pg_temp.expect_err($$select create_event('Pedal', now()+interval '1 day', p_alert_lead_minutes=>10, p_response_timeout_minutes=>20)$$, 'ERR_INVALID_WINDOW');
select pg_temp.expect_err($$select create_event('', now()+interval '1 day')$$, 'ERR_INVALID_TITLE');
select pg_temp.expect_err($$select create_event('P', now()+interval '1 day', p_latitude=>1)$$, 'ERR_INVALID_LOCATION');
insert into ctx select 'e1', (create_event('Pedal domingo', now()+interval '20 min', 'Praça', -23.5, -46.6, 30, 5)).id;
insert into ctx select 'code', invite_code from events where id = (select v::uuid from ctx where k='e1');
select pg_temp.ok((select invite_code ~ '^[0-9A-Za-z]{22}$' from events limit 1), 'invite base62');
select pg_temp.ok((select rsvp='confirmed' and readiness is null and joined_via='organizer' from event_participants), 'organizador confirmado, readiness null');
select pg_temp.expect_err($$update events set title='x'$$, '%permission denied%');
select register_push_token('ExponentPushToken[aaaaaaaaaa]','android');
reset role;

-- ===== C (sem relação) não vê nada; anon vê o convite =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from events), 'C não vê evento');
select pg_temp.ok((select count(*)=0 from event_participants), 'C não vê participantes');
select pg_temp.ok((select count(*)=0 from event_status_log), 'C não vê histórico');
select pg_temp.expect_err($$select * from event_jobs$$, '%permission denied%');
select pg_temp.expect_err($$select * from device_tokens$$, '%permission denied%');
reset role;
select set_config('request.jwt.claim.sub','',false);
set role anon;
select pg_temp.ok((select event_id is null and organizer_name='Ana' and not is_cancelled from get_invite((select v from ctx where k='code'))), 'anon vê convite sem event_id');
select pg_temp.expect_err($$select * from get_invite('nao-existe')$$, 'ERR_INVITE_NOT_FOUND');
select pg_temp.expect_err($$select join_event((select v from ctx where k='code'))$$, '%permission denied%');
select pg_temp.expect_err($$select apply_timeout(gen_random_uuid())$$, '%permission denied%');
reset role;

-- ===== B entra pelo link depois do alerta (R-08) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
set role authenticated;
select pg_temp.expect_err($$select run_alert((select v::uuid from ctx where k='e1'))$$, '%permission denied%');
select join_event((select v from ctx where k='code'), 'maybe');
select pg_temp.ok((select readiness is null from event_participants where user_id=auth.uid()), 'maybe sem readiness');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e1'),'preparing')$$, 'ERR_NOT_CONFIRMED');
select set_rsvp((select v::uuid from ctx where k='e1'), 'confirmed');
select pg_temp.ok((select readiness='pending' from event_participants where user_id=auth.uid()), 'R-08: B pending');
select pg_temp.ok((select count(*)=2 from event_participants), 'B vê os 2 participantes');
select pg_temp.ok((select count(*)=2 from profiles), 'B vê perfil de A');
select pg_temp.expect_err($$update profiles set deleted_at=now() where id=auth.uid()$$, '%permission denied%');
update profiles set display_name='Bia' where id=auth.uid();
select pg_temp.expect_err($$update profiles set timezone='Lua/Base' where id=auth.uid()$$, 'ERR_INVALID_TIMEZONE');
select register_push_token('ExponentPushToken[bbbbbbbbbb]','ios');
reset role;

-- ===== Worker =====
set role service_role;
select pg_temp.ok((select count(*)=2 from claim_due_jobs(50)), 'claim pega alerta e timeout');
select pg_temp.ok((select count(*)=0 from claim_due_jobs(50)), 'claim não pega de novo');
select pg_temp.ok((select run_alert((select v::uuid from ctx where k='e1'))=1), 'run_alert: só A (B já pending)');
select pg_temp.ok((select run_alert((select v::uuid from ctx where k='e1'))=0), 'run_alert idempotente');
select finish_job((select v::uuid from ctx where k='e1'),'alert');
select pg_temp.ok((select count(*)=2 from push_deliveries where kind='readiness'), '2 pushes de prontidão, sem duplicar');
reset role;

-- B responde antes do timeout rodar
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
set role authenticated;
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e1'),'finished')$$, 'ERR_INVALID_TRANSITION');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e1'),'no_response')$$, 'ERR_INVALID_TRANSITION');
select set_readiness((select v::uuid from ctx where k='e1'),'on_the_way');
select set_readiness((select v::uuid from ctx where k='e1'),'preparing');   -- P4: voltar
select set_readiness((select v::uuid from ctx where k='e1'),'arrived');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e1'),'finished', 600)$$, 'ERR_INVALID_DISTANCE');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e1'),'arrived', 10)$$, 'ERR_INVALID_DISTANCE');
select set_readiness((select v::uuid from ctx where k='e1'),'finished', 42.37);
select pg_temp.ok((select distance_km=42.4 and finished_at is not null from event_participants where user_id=auth.uid()), 'finished com 42.4 km');
select set_readiness((select v::uuid from ctx where k='e1'),'arrived');
select pg_temp.ok((select distance_km is null and finished_at is null from event_participants where user_id=auth.uid()), 'sair de finished limpa km');
reset role;

set role service_role;
select pg_temp.ok((select apply_timeout((select v::uuid from ctx where k='e1'))=1), 'timeout marca só A');
select pg_temp.ok((select apply_timeout((select v::uuid from ctx where k='e1'))=0), 'timeout idempotente');
select finish_job((select v::uuid from ctx where k='e1'),'timeout');
select pg_temp.ok((select bool_and(state='done') from event_jobs), 'jobs done');
select pg_temp.ok((select count(*)=1 from push_deliveries where kind='late_departure' and user_id='00000000-0000-0000-0000-00000000000a' and subject_user_id='00000000-0000-0000-0000-00000000000b'), 'R-18: B confirmou tarde e saiu -> A avisado');
-- prontidão de A e B, "saiu atrasado" de B para A e o aviso de grupo "B chegou" (o "A caminho" e o "Me preparando" ficaram velhos)
select pg_temp.ok((select count(*)=4 and count(subject_name)=2 and count(*) filter (where platforms = '{ios}')=1 and count(*) filter (where platforms = '{android}')=3
                     and count(*) filter (where kind='status_update' and subject_status='arrived' and counts->>'arrived'='1')=1
                   from claim_push_batch(100) where array_length(tokens,1)=1 and array_length(platforms,1)=1), 'claim_push_batch com tokens, plataformas, nome e aviso do grupo');
select complete_push(id, '[{"token":"t","ticket_id":"x"}]') from push_deliveries where state='sending';
select pg_temp.ok((select bool_and(state='sent') from push_deliveries where kind <> 'status_update'), 'pushes enviados');
select pg_temp.ok((select count(*)=2 and bool_and(state='skipped' and last_error='superseded') from push_deliveries where kind='status_update' and state <> 'sent'), 'avisos velhos do grupo descartados');
select pg_temp.expect_err($$update event_status_log set source='user'$$, 'ERR_IMMUTABLE');
reset role;

-- ===== A muda horário e depois cancela =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.ok((select readiness='no_response' from event_participants where user_id=auth.uid()), 'A está no_response');
select set_readiness((select v::uuid from ctx where k='e1'),'on_the_way');   -- R-ST4
select set_readiness((select v::uuid from ctx where k='e1'),'preparing');
select set_readiness((select v::uuid from ctx where k='e1'),'on_the_way');   -- de novo: sem duplicar
reset role;
select pg_temp.ok((select count(*)=1 and bool_and(user_id='00000000-0000-0000-0000-00000000000b' and subject_user_id='00000000-0000-0000-0000-00000000000a') from push_deliveries where kind='late_departure' and subject_user_id='00000000-0000-0000-0000-00000000000a'), 'R-18: B avisado que A saiu atrasado, uma vez');
set role authenticated;
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e1'), '{"foo":1}')$$, 'ERR_INVALID_FIELD');
select update_event((select v::uuid from ctx where k='e1'), jsonb_build_object('starts_at', now()+interval '2 hours', 'latitude', null, 'longitude', null));
select pg_temp.ok((select latitude is null from events), 'null explícito limpa local');
reset role;
select pg_temp.ok((select bool_and(state='pending' and run_at > now()) from event_jobs), 'R-05: jobs reagendados');
select pg_temp.ok((select count(*)=1 from push_deliveries where kind='event_rescheduled'), 'push de novo horário só para B');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
set role authenticated;
select pg_temp.expect_err($$select cancel_event((select v::uuid from ctx where k='e1'))$$, 'ERR_NOT_ORGANIZER');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select cancel_event((select v::uuid from ctx where k='e1'));
select cancel_event((select v::uuid from ctx where k='e1'));   -- idempotente
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e1'), '{"title":"y"}')$$, 'ERR_EVENT_CANCELLED');
reset role;
select pg_temp.ok((select bool_and(state='cancelled') from event_jobs), 'R-12: jobs cancelados');
select pg_temp.ok((select count(*)=1 from push_deliveries where kind='event_cancelled'), 'push de cancelamento');
select pg_temp.ok((select state='skipped' from push_deliveries where kind='event_rescheduled'), 'push de horário descartado');

-- ===== B exclui a conta =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into ctx select 'e2', (create_event('Outro', now()+interval '1 day')).id;
insert into ctx select 'code2', invite_code from events where title='Outro';
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
set role authenticated;
select join_event((select v from ctx where k='code2'));
insert into ctx select 'e3', (create_event('Do B', now()+interval '1 day')).id;
select delete_my_account();
select pg_temp.expect_err($$select set_rsvp((select v::uuid from ctx where k='e2'),'confirmed')$$, 'ERR_ACCOUNT_DELETED');
reset role;
delete from auth.users where id='00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select display_name='Participante removido' and avatar_url is null from profiles where id='00000000-0000-0000-0000-00000000000b'), 'perfil anonimizado sobrevive');
select pg_temp.ok((select rsvp='declined' from event_participants where user_id='00000000-0000-0000-0000-00000000000b' and event_id=(select v::uuid from ctx where k='e2')), 'B recusou eventos futuros');
select pg_temp.ok((select status='cancelled' from events where id=(select v::uuid from ctx where k='e3')), 'evento do B cancelado');
select pg_temp.ok((select count(*)=0 from device_tokens where user_id='00000000-0000-0000-0000-00000000000b'), 'tokens do B apagados');
select pg_temp.ok((select count(*)>0 from event_status_log where user_id='00000000-0000-0000-0000-00000000000b'), 'histórico mantido');

-- ===== Duração, encerramento e "Saí atrasado" =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.expect_err($$select create_event('X', now()+interval '1 day', p_duration_minutes=>20)$$, 'ERR_INVALID_DURATION');
insert into ctx select 'e4', (create_event('Rota do Barigui', now()+interval '1 day', p_duration_minutes=>480)).id;
insert into ctx select 'code4', invite_code from events where title='Rota do Barigui';
select pg_temp.ok((select expected_end_at = starts_at + interval '8 hours' and ends_at = starts_at + interval '14 hours' from events where title='Rota do Barigui'), 'previsto = início + 8h; prazo máximo 6h depois');
select pg_temp.expect_err($$select finish_event((select v::uuid from ctx where k='e4'))$$, 'ERR_EVENT_NOT_STARTED');
select pg_temp.expect_err($$select depart_late((select v::uuid from ctx where k='e4'))$$, 'ERR_TOO_EARLY');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select join_event((select v from ctx where k='code4'), 'declined');
reset role;
-- simula: o pedal começou há 7h (alerta e timeout já passaram)
update events set starts_at = now() - interval '7 hours' where title='Rota do Barigui';
update event_participants set readiness='no_response' where user_id='00000000-0000-0000-0000-00000000000a' and event_id=(select v::uuid from ctx where k='e4');
select pg_temp.ok((select not private.event_ended(e) from events e where title='Rota do Barigui'), 'com 8h de duração, 7h depois ainda não encerrou');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select finish_event((select v::uuid from ctx where k='e4'))$$, 'ERR_NOT_ORGANIZER');
select depart_late((select v::uuid from ctx where k='e4'));
select depart_late((select v::uuid from ctx where k='e4'));   -- de novo: sem duplicar
select pg_temp.ok((select rsvp='confirmed' and readiness='on_the_way' from event_participants where user_id=auth.uid()), 'recusado virou confirmado e a caminho');
reset role;
select pg_temp.ok((select count(*)=1 from push_deliveries where kind='late_departure' and subject_user_id='00000000-0000-0000-0000-00000000000c' and user_id='00000000-0000-0000-0000-00000000000a'), 'A avisado que C saiu, uma vez');
select pg_temp.ok((select count(*)=0 from push_deliveries where kind='readiness' and user_id='00000000-0000-0000-0000-00000000000c'), 'C não recebe push de prontidão');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e4'), '{"title":"Y"}')$$, 'ERR_EVENT_PAST');
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e4'), '{"duration_minutes":30}')$$, 'ERR_INVALID_DURATION');
select update_event((select v::uuid from ctx where k='e4'), '{"duration_minutes":600}');
select pg_temp.ok((select expected_end_at = starts_at + interval '10 hours' from events where title='Rota do Barigui'), 'organizador estendeu para 10h');
select finish_event((select v::uuid from ctx where k='e4'));
select finish_event((select v::uuid from ctx where k='e4'));   -- idempotente
select pg_temp.ok((select status='finished' and finished_at is not null from events where title='Rota do Barigui'), 'evento encerrado pelo organizador');
select pg_temp.expect_err($$select cancel_event((select v::uuid from ctx where k='e4'))$$, 'ERR_EVENT_ENDED');
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e4'), '{"duration_minutes":700}')$$, 'ERR_EVENT_ENDED');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e4'),'preparing')$$, 'ERR_WINDOW_CLOSED');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select depart_late((select v::uuid from ctx where k='e4'))$$, 'ERR_WINDOW_CLOSED');
select pg_temp.ok((select is_ended from get_invite((select v from ctx where k='code4'))), 'convite mostra encerrado');
reset role;
set role service_role;
select count(*) from claim_push_batch(100);
reset role;
select pg_temp.ok((select state='skipped' from push_deliveries where kind='late_departure' and subject_user_id='00000000-0000-0000-0000-00000000000c'), 'aviso descartado depois do encerramento');

-- ===== end_mode: aceito dos apps antigos, sem efeito (021) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into ctx select 'e5', (create_event('Pedal sem hora', now()+interval '1 day', p_duration_minutes=>120, p_end_mode=>'manual')).id;
select pg_temp.ok((select ends_at = starts_at + interval '8 hours' from events where title='Pedal sem hora'), 'manual: mesmo prazo máximo');
select update_event((select v::uuid from ctx where k='e5'), '{"end_mode":"auto","duration_minutes":300}');
select pg_temp.ok((select duration_minutes=300 from get_invite((select invite_code from events where title='Pedal sem hora'))), 'convite mostra a duração');
reset role;
update events set starts_at = now() - interval '12 hours' where title='Pedal sem hora';
select pg_temp.ok((select private.event_ended(e) from events e where title='Pedal sem hora'), '6h depois do previsto: encerrado');

-- ===== Concorrência / backoff =====
update event_jobs set state='pending', run_at=now()-interval '1 min', attempts=0 where event_id=(select v::uuid from ctx where k='e2');
set role service_role;
select count(*) from claim_due_jobs(1);
select finish_job(event_id, kind, 'boom') from event_jobs where state='running';
select pg_temp.ok((select count(*)=1 from event_jobs where last_error='boom' and state='pending' and run_at > now()+interval '1 min'), 'backoff após erro');
reset role;

-- =====================================================================
-- 004: amigos, grupos e convite de evento
-- A = Ana, C = c, D = Duda (nova), E = e-mail não confirmado. B já foi excluído.
-- =====================================================================
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000d','d@x.com','{"full_name":"Duda"}');
insert into auth.users (id, email, email_confirmed_at) values
 ('00000000-0000-0000-0000-00000000000e','e@x.com', null);

-- ===== Pedido de amizade por e-mail =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.ok((select count(*)=1 and bool_and(display_name='Duda' and friendship is null) from find_user_by_email(' D@X.com ')), 'busca por e-mail acha D');
select pg_temp.ok((select count(*)=0 from find_user_by_email('e@x.com')), 'e-mail não confirmado não aparece');
select pg_temp.ok((select count(*)=0 from find_user_by_email('a@x.com')), 'busca não acha a si mesmo');
select pg_temp.expect_err($$select * from find_user_by_email('xx')$$, 'ERR_INVALID_EMAIL');
select pg_temp.ok((select count(*)=0 from profiles where id='00000000-0000-0000-0000-00000000000d'), 'sem relação, A não vê o perfil de D');
select pg_temp.expect_err($$select send_friend_request(auth.uid())$$, 'ERR_INVALID_USER');
select pg_temp.expect_err($$select send_friend_request('00000000-0000-0000-0000-00000000000b')$$, 'ERR_USER_NOT_FOUND');
select pg_temp.ok((select send_friend_request('00000000-0000-0000-0000-00000000000d')='pending'), 'pedido enviado');
select pg_temp.ok((select send_friend_request('00000000-0000-0000-0000-00000000000d')='pending'), 'pedido repetido não duplica');
select pg_temp.ok((select count(*)=1 from profiles where id='00000000-0000-0000-0000-00000000000d'), 'com pedido, A vê o perfil de D');
select pg_temp.ok((select state='outgoing' from list_friends() where user_id='00000000-0000-0000-0000-00000000000d'), 'A vê pedido enviado');
select pg_temp.expect_err($$select respond_friend_request('00000000-0000-0000-0000-00000000000d', true)$$, 'ERR_REQUEST_NOT_FOUND');
select pg_temp.expect_err($$insert into friendships (requester_id, addressee_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000c')$$, '%permission denied%');
reset role;
select pg_temp.ok((select count(*)=1 from push_deliveries where kind='friend_request' and event_id is null and user_id='00000000-0000-0000-0000-00000000000d' and subject_user_id='00000000-0000-0000-0000-00000000000a'), 'um push de pedido para D');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from friendships), 'C não vê amizades dos outros');
select pg_temp.ok((select count(*)=1 from list_friend_suggestions() where user_id='00000000-0000-0000-0000-00000000000a'), 'sugestão: C dividiu evento com A');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select state='incoming' and display_name='Ana' from list_friends() where user_id='00000000-0000-0000-0000-00000000000a'), 'D vê pedido recebido de A');
select respond_friend_request('00000000-0000-0000-0000-00000000000a', true);
select pg_temp.ok((select state='friend' from list_friends() where user_id='00000000-0000-0000-0000-00000000000a'), 'D aceitou: amigos');
reset role;

-- ===== Link de amizade =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into ctx select 'fcode', get_my_friend_code();
select pg_temp.ok((select get_my_friend_code() = v and v ~ '^[0-9A-Za-z]{12}$' from ctx where k='fcode'), 'código de amizade estável, 12 caracteres');
select pg_temp.expect_err($$select add_friend_by_code((select v from ctx where k='fcode'))$$, 'ERR_INVALID_USER');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select * from friend_codes$$, '%permission denied%');
select pg_temp.ok((select display_name='Ana' and not is_friend and not is_me from get_friend_invite((select v from ctx where k='fcode'))), 'C vê o link de A');
select add_friend_by_code((select v from ctx where k='fcode'));
select pg_temp.ok((select state='friend' from list_friends() where user_id='00000000-0000-0000-0000-00000000000a'), 'link: C e A amigos sem pedido');
select pg_temp.ok((select count(*)=0 from list_friend_suggestions()), 'amigo sai das sugestões');
select pg_temp.expect_err($$select add_friend_by_code('naoexiste123')$$, 'ERR_FRIEND_CODE_NOT_FOUND');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select reset_friend_code();
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role anon;
select pg_temp.expect_err($$select * from get_friend_invite((select v from ctx where k='fcode'))$$, 'ERR_FRIEND_CODE_NOT_FOUND');
reset role;

-- ===== Grupos =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.expect_err($$select create_group('   ')$$, 'ERR_INVALID_NAME');
select pg_temp.expect_err($$select create_group('Pedal', array['00000000-0000-0000-0000-00000000000e'::uuid])$$, 'ERR_NOT_FRIEND');
select pg_temp.expect_err($$insert into groups (owner_id, name) values (auth.uid(), 'x')$$, '%permission denied%');
insert into ctx select 'g1', (create_group('Pedal de sábado', array['00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000d']::uuid[])).id;
select pg_temp.ok((select count(*)=3 and count(*) filter (where status='invited')=2 from group_members where group_id=(select v::uuid from ctx where k='g1')), 'grupo com A e 2 convidados');
reset role;
select pg_temp.ok((select count(*)=2 from push_deliveries where kind='group_invite' and group_id=(select v::uuid from ctx where k='g1')), '2 pushes de convite de grupo');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select count(*)=1 from groups), 'D convidado vê o grupo');
select pg_temp.ok((select count(*)=1 from group_members), 'D convidado só vê a própria linha');
select respond_group_invite((select v::uuid from ctx where k='g1'), true);
select pg_temp.ok((select count(*)=3 from group_members), 'D ativo vê todos os membros');
select pg_temp.expect_err($$select invite_to_group((select v::uuid from ctx where k='g1'), array['00000000-0000-0000-0000-00000000000a'::uuid])$$, 'ERR_NOT_GROUP_ADMIN');
select pg_temp.expect_err($$select rename_group((select v::uuid from ctx where k='g1'), 'x')$$, 'ERR_NOT_GROUP_ADMIN');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select respond_group_invite((select v::uuid from ctx where k='g1'), false);
select pg_temp.ok((select count(*)=0 from groups), 'C recusou e não vê mais o grupo');
select pg_temp.expect_err($$select respond_group_invite((select v::uuid from ctx where k='g1'), true)$$, 'ERR_GROUP_NOT_FOUND');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select set_group_role((select v::uuid from ctx where k='g1'), '00000000-0000-0000-0000-00000000000d', 'admin');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select invite_to_group((select v::uuid from ctx where k='g1'), array['00000000-0000-0000-0000-00000000000a'::uuid])=0), 'quem já é membro não é convidado de novo');
select pg_temp.expect_err($$select set_group_role((select v::uuid from ctx where k='g1'), '00000000-0000-0000-0000-00000000000a', 'member')$$, 'ERR_NOT_GROUP_OWNER');
insert into ctx select 'gcode', get_group_invite_link((select v::uuid from ctx where k='g1'));
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.ok((select group_name='Pedal de sábado' and member_count=2 and not is_member from get_group_invite((select v from ctx where k='gcode'))), 'C vê o link do grupo');
select pg_temp.expect_err($$select get_group_invite_link((select v::uuid from ctx where k='g1'))$$, 'ERR_GROUP_NOT_FOUND');
select join_group((select v from ctx where k='gcode'));
select pg_temp.ok((select status='active' and role='member' from group_members where user_id=auth.uid()), 'C entrou pelo link');
select pg_temp.ok((select count(*)=1 from profiles where id='00000000-0000-0000-0000-00000000000d'), 'C vê o perfil de D (mesmo grupo)');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.expect_err($$select remove_group_member((select v::uuid from ctx where k='g1'), '00000000-0000-0000-0000-00000000000a')$$, 'ERR_NOT_GROUP_ADMIN');
select remove_group_member((select v::uuid from ctx where k='g1'), '00000000-0000-0000-0000-00000000000c');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select join_group((select v from ctx where k='gcode'));   -- volta pelo link
reset role;

-- ===== Convite de evento por grupo e por amigos =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into ctx select 'e6', (create_event('Pedal do grupo', now()+interval '1 day')).id;
select pg_temp.expect_err($$select invite_to_event((select v::uuid from ctx where k='e6'), array['00000000-0000-0000-0000-00000000000e'::uuid])$$, 'ERR_NOT_FRIEND');
select pg_temp.ok((select invite_to_event((select v::uuid from ctx where k='e6'), p_group=>(select v::uuid from ctx where k='g1'))=2), 'grupo convida C e D');
select pg_temp.ok((select invite_to_event((select v::uuid from ctx where k='e6'), array['00000000-0000-0000-0000-00000000000d'::uuid])=0), 'convidar de novo não duplica');
select pg_temp.ok((select group_id=(select v::uuid from ctx where k='g1') from events where title='Pedal do grupo'), 'evento ligado ao grupo');
reset role;
select pg_temp.ok((select count(*)=2 from event_participants where event_id=(select v::uuid from ctx where k='e6') and rsvp='invited' and joined_via='invite'), 'C e D convidados');
select pg_temp.ok((select count(*)=2 from push_deliveries where kind='event_invite' and event_id=(select v::uuid from ctx where k='e6')), '2 pushes de convite');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select invite_to_event((select v::uuid from ctx where k='e6'), array['00000000-0000-0000-0000-00000000000a'::uuid])$$, 'ERR_NOT_ORGANIZER');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select my_rsvp='invited' from get_invite((select invite_code from events where title='Pedal do grupo'))), 'D vê o convite pendente');
select set_rsvp((select v::uuid from ctx where k='e6'), 'confirmed');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select update_event((select v::uuid from ctx where k='e6'), jsonb_build_object('starts_at', now()+interval '2 days'));
reset role;
select pg_temp.ok((select count(*)=2 from push_deliveries where kind='event_rescheduled' and event_id=(select v::uuid from ctx where k='e6')), 'mudança de horário avisa convidado e confirmado');

-- Worker: pushes já respondidos são descartados
set role service_role;
select count(*) from claim_push_batch(100);
reset role;
select pg_temp.ok((select state='skipped' and last_error='answered' from push_deliveries where kind='event_invite' and user_id='00000000-0000-0000-0000-00000000000d'), 'convite respondido não é enviado');
select pg_temp.ok((select state='skipped' and last_error='answered' from push_deliveries where kind='friend_request' and user_id='00000000-0000-0000-0000-00000000000d'), 'pedido aceito não é enviado');
select pg_temp.ok((select bool_and(state='skipped' and last_error='answered') from push_deliveries where kind='group_invite'), 'convites de grupo respondidos não são enviados');

-- ===== Avisos do grupo (SPEC 9.1.2) =====
update events set starts_at = now()+interval '20 min' where id=(select v::uuid from ctx where k='e6');  -- janela do alerta aberta
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select set_rsvp((select v::uuid from ctx where k='e6'), 'maybe');
select register_push_token('ExponentPushToken[cccccccccc]','android');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select register_push_token('ExponentPushToken[dddddddddd]','android');
select set_readiness((select v::uuid from ctx where k='e6'), 'preparing');
reset role;
select pg_temp.ok((select count(*)=2 and bool_and(subject_user_id='00000000-0000-0000-0000-00000000000d' and subject_status='preparing')
                     and bool_or(user_id='00000000-0000-0000-0000-00000000000a') and bool_or(user_id='00000000-0000-0000-0000-00000000000c')
                     from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update'), 'D se preparando: avisa A (confirmado) e C (talvez)');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select set_event_muted((select v::uuid from ctx where k='e1'), true)$$, 'ERR_NOT_PARTICIPANT');
select set_event_muted((select v::uuid from ctx where k='e6'), true);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select set_readiness((select v::uuid from ctx where k='e6'), 'on_the_way');
select set_readiness((select v::uuid from ctx where k='e6'), 'preparing');   -- voltou: não repete o aviso
reset role;
select pg_temp.ok((select count(*)=1 and bool_and(user_id='00000000-0000-0000-0000-00000000000a') from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update' and subject_status='on_the_way'), 'C silenciou o evento: A ganha o aviso, C não');
select pg_temp.ok((select count(*)=3 from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update'), 'mesmo status não repete o aviso');

set role service_role;
create temp table avisos as select * from claim_push_batch(100) where kind='status_update';
reset role;
select pg_temp.ok((select count(*)=1 and bool_and(user_id='00000000-0000-0000-0000-00000000000a' and subject_status='preparing'
                     and subject_name is not null and counts->>'preparing'='1') from avisos), 'envia só o aviso atual para A, com o resumo');
select pg_temp.ok((select state='skipped' and last_error='superseded' from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update' and subject_status='on_the_way'), 'aviso desatualizado descartado');
select pg_temp.ok((select state='skipped' and last_error='muted' from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update' and user_id='00000000-0000-0000-0000-00000000000c'), 'evento silenciado: aviso descartado');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
update profiles set notify_group_updates = false where id = auth.uid();
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.expect_err($$update event_participants set muted = true$$, '%permission denied%');
select set_readiness((select v::uuid from ctx where k='e6'), 'arrived');
reset role;
select pg_temp.ok((select count(*)=0 from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update' and subject_status='arrived'), 'A desligou os avisos no perfil e C silenciou: ninguém avisado');

-- ===== Chegada e fim automáticos (015) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'arrived', null, true)), 'automático: já no ponto, nada muda');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e6'), 'preparing', null, true)$$, 'ERR_INVALID_TRANSITION');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e6'), 'finished', 10, true)$$, 'ERR_INVALID_TRANSITION');
select pg_temp.ok((select set_readiness((select v::uuid from ctx where k='e6'), 'finished', null, true)), 'automático: no ponto → finalizou');
select pg_temp.ok((select readiness='finished' and readiness_source='geofence' and distance_km is null and finished_at is not null
                     from event_participants where event_id=(select v::uuid from ctx where k='e6') and user_id=auth.uid()), 'origem geofence, sem km');
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'arrived', null, true)), 'automático não volta de finalizou para no ponto');
select set_readiness((select v::uuid from ctx where k='e6'), 'finished', 31.4);
select pg_temp.ok((select readiness_source='user' and distance_km=31.4 from event_participants
                     where event_id=(select v::uuid from ctx where k='e6') and user_id=auth.uid()), 'a pessoa corrige o km depois');
select set_readiness((select v::uuid from ctx where k='e6'), 'cannot_go');
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'arrived', null, true)), 'automático não passa por cima de "Não vou"');
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'finished', null, true)), 'nem finaliza quem desistiu');
select set_readiness((select v::uuid from ctx where k='e6'), 'on_the_way');
reset role;
update profiles set notify_group_updates = true where id = '00000000-0000-0000-0000-00000000000a';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select set_readiness((select v::uuid from ctx where k='e6'), 'arrived', null, true)), 'automático: a caminho → no ponto');
reset role;
update profiles set notify_group_updates = false where id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select count(*)=1 from event_status_log where event_id=(select v::uuid from ctx where k='e6') and user_id='00000000-0000-0000-0000-00000000000d'
                     and to_status='arrived' and source='geofence'), 'histórico registra a origem automática');
select pg_temp.ok((select count(*)=1 from push_deliveries where event_id=(select v::uuid from ctx where k='e6') and kind='status_update'
                     and subject_status='arrived' and subject_user_id='00000000-0000-0000-0000-00000000000d'), 'chegada automática gera o aviso do grupo (na fila)');

-- ===== Saída automática (018) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select set_readiness((select v::uuid from ctx where k='e6'), 'cannot_go');
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'on_the_way', null, true)), 'saída automática não passa por cima de "Não vou"');
select set_readiness((select v::uuid from ctx where k='e6'), 'arrived');
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'on_the_way', null, true)), 'saída automática não tira de "No ponto"');
select set_readiness((select v::uuid from ctx where k='e6'), 'preparing');
select pg_temp.ok((select set_readiness((select v::uuid from ctx where k='e6'), 'on_the_way', null, true)), 'saída automática: me preparando → a caminho');
select pg_temp.ok((select readiness='on_the_way' and readiness_source='geofence' from event_participants
                     where event_id=(select v::uuid from ctx where k='e6') and user_id=auth.uid()), 'saída com origem geofence');
select pg_temp.ok((select not set_readiness((select v::uuid from ctx where k='e6'), 'on_the_way', null, true)), 'repetir a saída automática não muda nada');
select set_readiness((select v::uuid from ctx where k='e6'), 'preparing');
select pg_temp.ok((select readiness='preparing' and readiness_source='user' from event_participants
                     where event_id=(select v::uuid from ctx where k='e6') and user_id=auth.uid()), '"Ainda não saí" volta para me preparando');
reset role;

-- ===== Versões do app (016) =====
insert into app_releases (platform, version_code, version_name, url, required) values
  ('android', 5, '0.1.0', 'https://exemplo.com/5.apk', true),
  ('android', 7, '0.1.0', 'https://exemplo.com/7.apk', false),
  ('android', 6, '0.1.0', 'https://exemplo.com/6.apk', false);
set role anon;
select pg_temp.ok((select version_code=7 and not required from latest_app_release('android', 5)), 'mais nova, sem obrigatória acima da instalada');
select pg_temp.ok((select version_code=7 and required from latest_app_release('android', 4)), 'obrigatória no meio do caminho: obriga');
select pg_temp.ok((select count(*)=0 from latest_app_release('android', 7)), 'já na mais nova: nada');
select pg_temp.expect_err($$insert into app_releases (platform, version_code, version_name, url) values ('android', 9, 'x', 'https://x')$$, '%permission denied%');
reset role;

select pg_temp.ok((select public and file_size_limit=52428800 from storage.buckets where id='apk'), 'bucket apk público, até 50 MB');

-- ===== Fotos (019) =====
select pg_temp.ok((select public and file_size_limit=1048576 from storage.buckets where id='fotos'), 'bucket fotos público, até 1 MB');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into storage.objects (bucket_id, name) values ('fotos', 'pessoas/00000000-0000-0000-0000-00000000000a/foto0001.jpg');
select pg_temp.ok((select count(*)=1 from storage.objects), 'A grava a própria foto');
insert into storage.objects (bucket_id, name) select 'fotos', 'grupos/' || v || '/grupo001.jpg' from ctx where k='g1';
select set_group_photo((select v from ctx where k='g1')::uuid, 'grupos/' || (select v from ctx where k='g1') || '/grupo001.jpg');
select pg_temp.ok((select photo_path like 'grupos/%/grupo001.jpg' from groups where id=(select v from ctx where k='g1')::uuid), 'dono troca a foto do grupo');
select pg_temp.expect_err($$select set_group_photo((select v from ctx where k='g1')::uuid, 'pessoas/00000000-0000-0000-0000-00000000000a/foto0001.jpg')$$, 'ERR_INVALID_INPUT');
select pg_temp.expect_err($$select set_group_photo((select v from ctx where k='g1')::uuid, 'https://exemplo.com/x.jpg')$$, 'ERR_INVALID_INPUT');
select pg_temp.expect_err($$insert into storage.objects (bucket_id, name) values ('fotos', 'pessoas/00000000-0000-0000-0000-00000000000a/../b/foto0001.jpg')$$, '%row-level security%');
select pg_temp.expect_err($$insert into storage.objects (bucket_id, name) values ('apk', 'pessoas/00000000-0000-0000-0000-00000000000a/foto0001.jpg')$$, '%row-level security%');
insert into ctx select 'link_foto', get_group_invite_link((select v from ctx where k='g1')::uuid);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from storage.objects), 'C não enxerga os arquivos de A nem os do grupo');
delete from storage.objects;
select pg_temp.expect_err($$insert into storage.objects (bucket_id, name) values ('fotos', 'pessoas/00000000-0000-0000-0000-00000000000a/foto0002.jpg')$$, '%row-level security%');
select pg_temp.expect_err($$insert into storage.objects (bucket_id, name) select 'fotos', 'grupos/' || v || '/grupo002.jpg' from ctx where k='g1'$$, '%row-level security%');
select pg_temp.expect_err($$select set_group_photo((select v from ctx where k='g1')::uuid, null)$$, 'ERR_NOT_GROUP_ADMIN');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
set role authenticated;
select pg_temp.expect_err($$select set_group_photo((select v from ctx where k='g1')::uuid, null)$$, 'ERR_GROUP_NOT_FOUND');
reset role;
select pg_temp.ok((select count(*)=2 from storage.objects), 'C não apagou a foto de ninguém');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select set_group_photo((select v from ctx where k='g1')::uuid, null);
delete from storage.objects where name like 'grupos/%';
select pg_temp.ok((select photo_path is null from groups where id=(select v from ctx where k='g1')::uuid), 'admin remove a foto do grupo');
reset role;
select pg_temp.ok((select count(*)=1 from storage.objects), 'admin apaga só o arquivo do grupo');
select set_config('request.jwt.claim.sub','',false);
set role anon;
select pg_temp.ok((select group_photo_path is null and member_count > 0 from get_group_invite((select v from ctx where k='link_foto'))), 'convite do grupo abre sem login');
select pg_temp.expect_err($$insert into storage.objects (bucket_id, name) values ('fotos', 'pessoas/00000000-0000-0000-0000-00000000000a/foto0003.jpg')$$, '%');
reset role;

-- ===== Tirar evento da minha lista (011) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select set_event_hidden((select v::uuid from ctx where k='e6'));
select pg_temp.ok((select hidden from event_participants where event_id=(select v::uuid from ctx where k='e6') and user_id=auth.uid()), 'D escondeu o evento');
select pg_temp.ok((select count(*)=1 from events where id=(select v::uuid from ctx where k='e6')), 'continua lendo o evento pelo link do painel');
select pg_temp.expect_err($$update event_participants set hidden = false$$, '%permission denied%');
select set_event_hidden((select v::uuid from ctx where k='e6'), false);
reset role;
select pg_temp.ok((select count(*)=0 from event_participants where hidden), 'voltou para a lista; só D foi afetado');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e',false);
set role authenticated;
select pg_temp.expect_err($$select set_event_hidden((select v::uuid from ctx where k='e6'))$$, 'ERR_NOT_PARTICIPANT');
reset role;

-- ===== Dados de emergência (012) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
insert into ctx select 'e7', (create_event('Trilha', now()+interval '20 min', p_alert_lead_minutes=>30, p_response_timeout_minutes=>5)).id;
insert into ctx select 'code7', invite_code from events where id=(select v::uuid from ctx where k='e7');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select join_event((select v from ctx where k='code7'));
select pg_temp.expect_err($$select set_emergency_info('[{"name":"a","phone":"11999990000"},{"name":"b","phone":"11999990000"},{"name":"c","phone":"11999990000"},{"name":"d","phone":"11999990000"}]')$$, 'ERR_INVALID_CONTACTS');
select pg_temp.expect_err($$select set_emergency_info('[{"name":"Mãe","phone":"abc"}]')$$, 'ERR_INVALID_CONTACTS');
select pg_temp.expect_err($$select set_emergency_info('[]', p_blood_type=>'Z+')$$, 'ERR_INVALID_INPUT');
select pg_temp.expect_err($$insert into emergency_info (user_id) values (auth.uid())$$, '%permission denied%');
select set_emergency_info('[{"name":" Mãe ","phone":"+55 (11) 99999-0000","relation":"mãe"}]', p_blood_type=>'O-', p_allergies=>'Dipirona');
select pg_temp.ok((select contacts->0->>'name'='Mãe' and blood_type='O-' and share_with='confirmed' from emergency_info), 'C salvou os dados');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e',false);
set role authenticated;
select join_event((select v from ctx where k='code7'), 'maybe');
select pg_temp.ok((select count(*)=0 from emergency_info), 'ninguém lê a tabela de outra pessoa');
select pg_temp.ok((select count(*)=0 from list_emergency_available((select v::uuid from ctx where k='e7'))), 'E (talvez) não vê ninguém');
select pg_temp.expect_err($$select * from get_emergency_info((select v::uuid from ctx where k='e7'), '00000000-0000-0000-0000-00000000000c')$$, 'ERR_EMERGENCY_UNAVAILABLE');
select set_rsvp((select v::uuid from ctx where k='e7'), 'confirmed');
select pg_temp.ok((select count(*)=1 from list_emergency_available((select v::uuid from ctx where k='e7')) where user_id='00000000-0000-0000-0000-00000000000c'), 'E confirmou: vê C');
select pg_temp.ok((select blood_type='O-' and allergies='Dipirona' from get_emergency_info((select v::uuid from ctx where k='e7'), '00000000-0000-0000-0000-00000000000c')), 'E abre os dados de C');
select pg_temp.expect_err($$select * from get_emergency_info((select v::uuid from ctx where k='e7'), '00000000-0000-0000-0000-00000000000d')$$, 'ERR_EMERGENCY_UNAVAILABLE');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select count(*) from get_emergency_info((select v::uuid from ctx where k='e7'), '00000000-0000-0000-0000-00000000000c');
select count(*) from get_emergency_info((select v::uuid from ctx where k='e7'), '00000000-0000-0000-0000-00000000000c');
reset role;
select pg_temp.ok((select count(*)=3 from emergency_access_log where subject_id='00000000-0000-0000-0000-00000000000c'), 'cada abertura fica registrada');
select pg_temp.ok((select count(*)=2 from push_deliveries where kind='emergency_view' and user_id='00000000-0000-0000-0000-00000000000c'), 'um aviso por quem abriu');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.ok((select count(*)=3 and bool_and(event_title='Trilha') from list_emergency_access()), 'C vê quem abriu');
select pg_temp.ok((select count(*)=0 from emergency_access_log where subject_id<>auth.uid()), 'registro só do dono');
select set_emergency_info('[{"name":"Mãe","phone":"11999990000"}]', p_share_with=>'organizer');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from list_emergency_available((select v::uuid from ctx where k='e7'))), 'só organizador: E não vê mais');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select count(*)=1 from list_emergency_available((select v::uuid from ctx where k='e7'))), 'só organizador: D (organizador) vê');
reset role;

-- Janela: fecha antes do alerta e 2 h depois do fim
update events set starts_at = now()+interval '3 hours' where id=(select v::uuid from ctx where k='e7');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from list_emergency_available((select v::uuid from ctx where k='e7'))), 'antes do alerta: fechado');
reset role;
update events set starts_at = now()-interval '13 hours' where id=(select v::uuid from ctx where k='e7');   -- terminou há 1 h
set role authenticated;
select pg_temp.ok((select count(*)=1 from list_emergency_available((select v::uuid from ctx where k='e7'))), '1 h depois do fim: aberto');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select register_push_token('ExponentPushToken[cccccccccc]','android');
reset role;
set role service_role;
create temp table emerg as select * from claim_push_batch(100) where kind='emergency_view';
reset role;
select pg_temp.ok((select count(*)=2 and bool_and(subject_name is not null and event_title='Trilha') from emerg), 'aviso de emergência sai depois do fim do evento');
update events set starts_at = now()-interval '15 hours' where id=(select v::uuid from ctx where k='e7');   -- terminou há 3 h
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from list_emergency_available((select v::uuid from ctx where k='e7'))), '3 h depois do fim: fechado');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select set_emergency_info('[]', p_share_with=>'nobody');
select pg_temp.ok((select count(*)=0 from emergency_info), 'tudo vazio: dados apagados');
select set_emergency_info('[{"name":"Mãe","phone":"11999990000"}]');
select delete_emergency_info();
select pg_temp.ok((select count(*)=0 from emergency_info) and (select count(*)=0 from list_emergency_access()), 'apagar remove dados e registro');
reset role;

-- ===== Votações (013) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
insert into ctx select 'e8', (create_event('Pedal da serra', now()+interval '2 days')).id;
insert into ctx select 'code8', invite_code from events where id=(select v::uuid from ctx where k='e8');
select pg_temp.expect_err($$select create_poll((select v::uuid from ctx where k='e8'), 'route', 'Rota', '[{"label":"Serra"}]')$$, 'ERR_INVALID_OPTIONS');
select pg_temp.expect_err($$select create_poll((select v::uuid from ctx where k='e8'), 'route', 'Rota', '[{"label":"Serra"},{"label":"Lago","url":"ftp://x"}]')$$, 'ERR_INVALID_OPTIONS');
select pg_temp.expect_err($$select create_poll((select v::uuid from ctx where k='e8'), 'route', 'Rota', '[{"label":"A"},{"label":"B"}]', false, now()+interval '47 hours')$$, 'ERR_INVALID_DEADLINE');
insert into ctx select 'p1', create_poll((select v::uuid from ctx where k='e8'), 'route', 'Rota',
  '[{"label":"Serra","url":"https://strava.com/routes/1","distance_km":62,"elevation_m":900},{"label":"Lago","distance_km":45}]', true);
select pg_temp.ok((select closes_at = (select starts_at from events where id=(select v::uuid from ctx where k='e8')) - interval '4 hours' from polls where id=(select v::uuid from ctx where k='p1')), 'prazo padrão: 4 h antes do início');
select pg_temp.ok((select count(*)=2 from poll_options where poll_id=(select v::uuid from ctx where k='p1')), 'duas opções');
select pg_temp.expect_err($$insert into polls (event_id, kind, title, closes_at) values ((select v::uuid from ctx where k='e8'),'route','x',now())$$, '%permission denied%');
reset role;
-- C entra convidado pelo link como "talvez"; E fica fora
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select join_event((select v from ctx where k='code8'), 'maybe');
select vote_poll((select v::uuid from ctx where k='p1'), (select id from poll_options where label='Serra'));
select vote_poll((select v::uuid from ctx where k='p1'), (select id from poll_options where label='Lago'));   -- troca o voto
select pg_temp.ok((select count(*)=1 and bool_and(option_id=(select id from poll_options where label='Lago')) from poll_votes), 'C trocou o voto: um só');
select pg_temp.expect_err($$select promote_suggestion(gen_random_uuid())$$, 'ERR_INVALID_INPUT');
select vote_poll((select v::uuid from ctx where k='p1'), p_text=>'Volta do lago, 45 km');
select pg_temp.ok((select count(*)=1 from poll_suggestions) and (select suggestion_id is not null from poll_votes where user_id=auth.uid()), 'C sugeriu outra rota');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from polls), 'quem não está no evento não vê a votação');
select pg_temp.expect_err($$select vote_poll((select v::uuid from ctx where k='p1'), p_text=>'x')$$, 'ERR_POLL_NOT_FOUND');
select join_event((select v from ctx where k='code8'), 'declined');
select pg_temp.expect_err($$select vote_poll((select v::uuid from ctx where k='p1'), p_text=>'x')$$, 'ERR_CANNOT_VOTE');
select set_rsvp((select v::uuid from ctx where k='e8'), 'confirmed');
select vote_poll((select v::uuid from ctx where k='p1'), p_text=>'  VOLTA DO LAGO, 45 KM ');   -- mesma sugestão: apoia
select pg_temp.ok((select count(*)=1 from poll_suggestions) and (select count(*)=2 from poll_votes where suggestion_id is not null), 'texto igual apoia a sugestão existente');
select pg_temp.expect_err($$select decide_poll((select v::uuid from ctx where k='p1'))$$, 'ERR_NOT_ORGANIZER');
reset role;
-- D (organizador) promove a sugestão: os votos vão junto
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
insert into ctx select 'o3', promote_suggestion((select id from poll_suggestions));
select pg_temp.ok((select count(*)=3 from poll_options where poll_id=(select v::uuid from ctx where k='p1'))
                  and (select count(*)=2 from poll_votes where option_id=(select v::uuid from ctx where k='o3'))
                  and (select count(*)=0 from poll_suggestions), 'sugestão virou opção com os 2 votos');
reset role;
-- Convite enviado com votação aberta leva os títulos (014)
update event_participants set rsvp = 'invited' where event_id=(select v::uuid from ctx where k='e8') and user_id='00000000-0000-0000-0000-00000000000c';
insert into push_deliveries (event_id, user_id, kind, dedupe_key)
values ((select v::uuid from ctx where k='e8'), '00000000-0000-0000-0000-00000000000c', 'event_invite', 'teste-014');
set role service_role;
create temp table convite_votacao as select * from claim_push_batch(100) where kind='event_invite';
reset role;
select pg_temp.ok((select count(*)=1 and bool_and(payload->'polls' = '["Rota"]'::jsonb) from convite_votacao), 'convite leva a votação aberta');
update event_participants set rsvp = 'maybe' where event_id=(select v::uuid from ctx where k='e8') and user_id='00000000-0000-0000-0000-00000000000c';

-- "Outra" desligada
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
insert into ctx select 'p2', create_poll((select v::uuid from ctx where k='e8'), 'stop', 'Café', '[{"label":"Padaria"},{"label":"Posto"}]', false, now()+interval '1 hour');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select vote_poll((select v::uuid from ctx where k='p2'), p_text=>'Bar')$$, 'ERR_OTHER_DISABLED');
reset role;
select pg_temp.ok((select count(*)=2 from push_deliveries where kind='poll_opened' and (payload->>'poll_id')::uuid=(select v::uuid from ctx where k='p2')), 'nova votação avisa C e E');

-- Prazo: lembrete e fechamento pela contagem
update polls set created_at = now()-interval '3 hours', closes_at = now()+interval '30 minutes' where id=(select v::uuid from ctx where k='p2');
set role service_role;
select run_poll_tasks();
reset role;
select pg_temp.ok((select count(*)=3 from push_deliveries where kind='poll_reminder'), 'lembrete para C, D e E, que não votaram');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select vote_poll((select v::uuid from ctx where k='p2'), (select id from poll_options where label='Posto'));
reset role;
update polls set closes_at = now()-interval '1 minute' where id in ((select v::uuid from ctx where k='p1'), (select v::uuid from ctx where k='p2'));
set role service_role;
select run_poll_tasks();
create temp table pushes_votacao as select * from claim_push_batch(100) where kind::text like 'poll%';
reset role;
select pg_temp.ok((select status='closed' and winner_option_id=(select v::uuid from ctx where k='o3') and decided_by is null from polls where id=(select v::uuid from ctx where k='p1')), 'rota: vence a sugestão promovida (2 votos)');
select pg_temp.ok((select winner_option_id=(select id from poll_options where label='Posto') from polls where id=(select v::uuid from ctx where k='p2')), 'café: Posto');
select pg_temp.ok((select count(*)>=2 and bool_and(payload->>'label' is not null) from push_deliveries where kind='poll_result'), 'resultado vai para todos com a opção');
select pg_temp.ok((select state='skipped' from push_deliveries where kind='poll_reminder' and user_id='00000000-0000-0000-0000-00000000000c'), 'lembrete de quem já votou não sai');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.expect_err($$select vote_poll((select v::uuid from ctx where k='p1'), (select id from poll_options where label='Serra'))$$, 'ERR_POLL_CLOSED');
reset role;

-- Empate: avisa quem decide, que escolhe (palavra final)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
insert into ctx select 'p3', create_poll((select v::uuid from ctx where k='e8'), 'meeting_point', 'Ponto de encontro', '[{"label":"Praça"},{"label":"Posto"}]');
reset role;
update polls set closes_at = now()-interval '1 minute' where id=(select v::uuid from ctx where k='p3');
set role service_role;
select run_poll_tasks();
reset role;
select pg_temp.ok((select status='closed' and winner_option_id is null from polls where id=(select v::uuid from ctx where k='p3'))
                  and (select count(*)=1 from push_deliveries where kind='poll_tie' and user_id='00000000-0000-0000-0000-00000000000d'), 'sem votos: fecha sem vencedora e avisa o organizador');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select decide_poll((select v::uuid from ctx where k='p3'), (select id from poll_options where label='Praça' and poll_id=(select v::uuid from ctx where k='p3')));
select pg_temp.ok((select winner_option_id is not null and decided_by=auth.uid() from polls where id=(select v::uuid from ctx where k='p3')), 'organizador escolheu');
select pg_temp.expect_err($$select create_poll((select v::uuid from ctx where k='e8'), 'other', 'Mais uma', '[{"label":"A"},{"label":"B"}]')$$, 'ERR_TOO_MANY');
reset role;

-- Novo horário puxa o prazo; quem desiste perde o voto
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select delete_poll((select v::uuid from ctx where k='p3'));
insert into ctx select 'p4', create_poll((select v::uuid from ctx where k='e8'), 'route', 'Rota B', '[{"label":"A"},{"label":"B"}]');
reset role;
update events set starts_at = now()+interval '1 day' where id=(select v::uuid from ctx where k='e8');
select pg_temp.ok((select closes_at <= now()+interval '20 hours' from polls where id=(select v::uuid from ctx where k='p4')), 'evento antecipado: prazo também');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e',false);
set role authenticated;
select vote_poll((select v::uuid from ctx where k='p4'), (select id from poll_options where label='A' and poll_id=(select v::uuid from ctx where k='p4')));
select set_rsvp((select v::uuid from ctx where k='e8'), 'declined');
select pg_temp.ok((select count(*)=0 from poll_votes where poll_id=(select v::uuid from ctx where k='p4')), 'quem desistiu perde o voto');
reset role;

-- Dono ou admin do grupo também decide
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select pg_temp.ok((select not can_decide_polls((select v::uuid from ctx where k='e8'))), 'C (sem papel) não decide');
select pg_temp.ok((select not can_decide_polls((select v::uuid from ctx where k='e6'))), 'C, membro comum do grupo, não decide');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select can_decide_polls((select v::uuid from ctx where k='e6'))), 'D, admin do grupo do evento, decide');
reset role;

-- ===== Lista do que levar e obrigatórios (migration 020) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
insert into ctx select 'e10', (create_event('Pedal da lista', now()+interval '2 hours')).id;
insert into ctx select 'code10', invite_code from events where id=(select v::uuid from ctx where k='e10');
select set_required_items((select v::uuid from ctx where k='e10'), array[' Capacete ','luz  traseira','','capacete']);
select pg_temp.ok((select array_agg(label order by position)=array['Capacete','luz traseira'] from event_required_items where event_id=(select v::uuid from ctx where k='e10')), 'obrigatórios limpos e sem repetir');
select pg_temp.expect_err($$select set_required_items((select v::uuid from ctx where k='e10'), array[repeat('x',61)])$$, 'ERR_INVALID_ITEM');
select pg_temp.expect_err($$select set_required_items((select v::uuid from ctx where k='e10'), (select array_agg('i'||g) from generate_series(1,21) g))$$, 'ERR_TOO_MANY_ITEMS');
select pg_temp.expect_err($$insert into event_required_items (event_id,label,position) values ((select v::uuid from ctx where k='e10'),'x',1)$$, '%permission denied%');
reset role;

-- E não participa: vê os obrigatórios só pelo convite, e não mexe em nada
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000e',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from event_required_items where event_id=(select v::uuid from ctx where k='e10')), 'de fora não lê os obrigatórios');
select pg_temp.ok((select required_items=array['Capacete','luz traseira'] from get_invite((select v from ctx where k='code10'))), 'convite mostra os obrigatórios');
select pg_temp.expect_err($$select add_packing_items((select v::uuid from ctx where k='e10'), array['x'])$$, 'ERR_NOT_PARTICIPANT');
select pg_temp.expect_err($$select set_required_items((select v::uuid from ctx where k='e10'), array['x'])$$, 'ERR_NOT_ORGANIZER');
reset role;
insert into ctx select 'r1', id::text from event_required_items where label='Capacete' and event_id=(select v::uuid from ctx where k='e10');
set role authenticated;
select pg_temp.ok((select not set_packing_checked((select v::uuid from ctx where k='r1'), true)), 'de fora não marca obrigatório');
reset role;
set role anon;
select pg_temp.ok((select cardinality(required_items)=2 from get_invite((select v from ctx where k='code10'))), 'convite sem login também mostra');
select pg_temp.expect_err($$select count(*) from event_packing_items$$, '%permission denied%');
reset role;

-- C confirma e monta a lista
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
set role authenticated;
select join_event((select v from ctx where k='code10'));
select pg_temp.ok((select add_packing_items((select v::uuid from ctx where k='e10'), array['GPS','Sapatilha','CAPACETE','gps'])=2), 'entram só os novos');
select pg_temp.ok((select add_packing_items((select v::uuid from ctx where k='e10'), array['gps','Bomba'])=1), 'repetido é ignorado');
select pg_temp.ok((select set_packing_checked((select id from event_packing_items where label='GPS'), true)), 'marca item pessoal');
select pg_temp.ok((select set_packing_checked((select v::uuid from ctx where k='r1'), true) and set_packing_checked((select v::uuid from ctx where k='r1'), true)), 'marca obrigatório, e repetir não dá erro');
select pg_temp.ok((select not set_packing_checked(gen_random_uuid(), true)), 'item que não existe: false');
select remove_packing_items((select array_agg(id) from event_packing_items where label='Bomba'));
select pg_temp.ok((select count(*)=2 from event_packing_items), 'item tirado');
select pg_temp.expect_err($$select set_required_items((select v::uuid from ctx where k='e10'), '{}')$$, 'ERR_NOT_ORGANIZER');
insert into ctx select 'it1', id::text from event_packing_items where label='GPS';
insert into ctx select 'tpl', save_packing_template(null, 'Estrada', array['Capacete','Óculos'])::text;
select save_packing_template((select v::uuid from ctx where k='tpl'), 'Estrada 2', array['Capacete']);
select pg_temp.ok((select name='Estrada 2' and items=array['Capacete'] from packing_templates), 'lista modelo alterada');
select pg_temp.expect_err($$select save_packing_template(null, ' ', '{}')$$, 'ERR_INVALID_LIST_NAME');
reset role;

-- D não vê a lista nem as marcações de C, e não mexe nelas
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select count(*)=0 from event_packing_items) and (select count(*)=0 from event_required_checks) and (select count(*)=0 from packing_templates), 'lista dos outros é privada');
select pg_temp.ok((select not set_packing_checked((select v::uuid from ctx where k='it1'), false)), 'não marca item de outro');
select remove_packing_items(array[(select v::uuid from ctx where k='it1')]);
select pg_temp.expect_err($$select save_packing_template((select v::uuid from ctx where k='tpl'), 'x', '{}')$$, 'ERR_LIST_NOT_FOUND');
select delete_packing_template((select v::uuid from ctx where k='tpl'));
-- Item novo que C já tinha, e marcado: vira obrigatório com a marcação; capacete segue marcado
select set_required_items((select v::uuid from ctx where k='e10'), array['Capacete','gps','Colete']);
reset role;
select pg_temp.ok((select count(*)=1 from packing_templates where id=(select v::uuid from ctx where k='tpl')), 'lista de C continua');
select pg_temp.ok((select array_agg(r.label order by r.position)=array['Capacete','gps'] from event_required_checks k join event_required_items r on r.id=k.item_id where k.user_id='00000000-0000-0000-0000-00000000000c'), 'marcações mantidas');
select pg_temp.ok((select count(*)=1 from event_packing_items where label='Sapatilha') and (select count(*)=0 from event_packing_items where label='GPS'), 'item pessoal virou obrigatório');
select pg_temp.ok((select array_agg(user_id::text)=array['00000000-0000-0000-0000-00000000000c'] from push_deliveries where kind='required_added' and event_id=(select v::uuid from ctx where k='e10')), 'só quem já confirmou é avisado');

-- Textos calculados na hora do envio
insert into device_tokens (user_id, token, platform) values ('00000000-0000-0000-0000-00000000000c','ExponentPushToken[lista00000]','android') on conflict do nothing;
insert into push_deliveries (event_id, user_id, kind, dedupe_key) values ((select v::uuid from ctx where k='e10'), '00000000-0000-0000-0000-00000000000c', 'readiness', 'alert');
update push_deliveries set state='skipped' where state='queued' and event_id is distinct from (select v::uuid from ctx where k='e10');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select set_required_items((select v::uuid from ctx where k='e10'), array['Capacete','Colete']);
reset role;
set role service_role;
create temp table envio020 as select * from claim_push_batch(100);
select pg_temp.ok((select payload='{"items":["Colete"]}'::jsonb from envio020 where kind='required_added'), 'aviso leva só o que ainda é obrigatório');
select pg_temp.ok((select payload='{"list_done":1,"list_total":3,"missing":["Colete"]}'::jsonb from envio020 where kind='readiness'), 'prontidão leva o andamento da lista');
reset role;

-- Depois do início não muda mais; a marcação continua valendo
update events set starts_at = now()-interval '1 minute' where id=(select v::uuid from ctx where k='e10');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.expect_err($$select set_required_items((select v::uuid from ctx where k='e10'), '{}')$$, 'ERR_EVENT_PAST');
reset role;
-- Evento apagado leva tudo
delete from event_required_items where event_id=(select v::uuid from ctx where k='e10') and label='Capacete';
select pg_temp.ok((select count(*)=0 from event_required_checks where item_id=(select v::uuid from ctx where k='r1')), 'sem o item, sem a marcação');

-- A conta de A, apagada no fim deste arquivo, tem lista e marcação
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select save_packing_template(null, 'Da Ana', array['x']);
insert into ctx select 'e11', (create_event('Pedal da Ana', now()+interval '2 days')).id;
select set_required_items((select v::uuid from ctx where k='e11'), array['Capacete']);
select set_packing_checked((select id from event_required_items where event_id=(select v::uuid from ctx where k='e11')), true);
select add_packing_items((select v::uuid from ctx where k='e11'), array['GPS']);
select pg_temp.ok((select count(*)=1 from event_required_checks) and (select count(*)=1 from event_packing_items), 'A tem lista');
reset role;

-- ===== Fim do evento (021) =====
-- A organiza com Edu (ee) e D; todos na rua. A previsão é 2 h depois do início.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000ee','e@x.com','{"full_name":"Edu"}');
create function pg_temp.ev(p_k text) returns uuid language sql as $$ select v::uuid from ctx where k=p_k $$;
grant execute on function pg_temp.ev(text) to authenticated;
create function pg_temp.novo(p_k text) returns void language plpgsql as $$
declare v uuid;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
  v := (create_event('Fim '||p_k, now()+interval '1 day', p_duration_minutes=>120)).id;
  insert into ctx values (p_k, v);
  insert into event_participants (event_id,user_id,rsvp) values (v,'00000000-0000-0000-0000-00000000000d','confirmed'),(v,'00000000-0000-0000-0000-0000000000ee','confirmed');
  update events set starts_at = now() - interval '1 hour' where id = v;
  update event_participants set readiness='arrived', readiness_source='user', readiness_updated_at=now()-interval '50 minutes' where event_id=v;
end $$;
update events set status='finished', finished_at=now() where status='scheduled' and starts_at<=now();   -- só os daqui
delete from push_deliveries;
insert into device_tokens (user_id, token, platform) values ('00000000-0000-0000-0000-0000000000ee','ExponentPushToken[eeeeeeeeee]','android');
select pg_temp.novo('f1');

-- previsão: pergunta uma vez a quem está na rua; estender pergunta de novo
select run_event_closing();
select pg_temp.ok((select count(*)=0 from push_deliveries where kind='finish_check'), 'antes do previsto: não pergunta');
update events set starts_at = now() - interval '130 minutes' where id=pg_temp.ev('f1');
select run_event_closing(); select run_event_closing();
select pg_temp.ok((select count(*)=3 from push_deliveries where kind='finish_check') and (select status='scheduled' from events where id=pg_temp.ev('f1')), 'no previsto: pergunta uma vez e continua aberto');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok(set_readiness(pg_temp.ev('f1'),'finished'), 'D finaliza depois do previsto');
reset role;
set role service_role;
create temp table perguntas as select * from claim_push_batch(100) where kind='finish_check';
reset role;
select pg_temp.ok((select count(*)=0 from perguntas where user_id='00000000-0000-0000-0000-00000000000d') and (select count(*)=1 from perguntas where user_id='00000000-0000-0000-0000-0000000000ee'), 'quem já finalizou não recebe a pergunta');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select update_event(pg_temp.ev('f1'), '{"duration_minutes":180}');
reset role;
update events set starts_at = now() - interval '185 minutes' where id=pg_temp.ev('f1');
select run_event_closing();
select pg_temp.ok((select count(*)=5 from push_deliveries where kind='finish_check'), 'estendeu: pergunta de novo, menos a D');

-- "Parei no caminho"
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select pg_temp.expect_err($$select stop_participation(pg_temp.ev('f1'), repeat('x',141))$$, 'ERR_INVALID_INPUT');
select stop_participation(pg_temp.ev('f1'), '  pneu furou ');
select stop_participation(pg_temp.ev('f1'), 'pneu furou, estou de carona');
select pg_temp.ok((select stopped_at is not null and stop_note='pneu furou, estou de carona' and readiness='arrived' from event_participants where event_id=pg_temp.ev('f1') and user_id=auth.uid()), 'parou, com o recado trocado');
select pg_temp.ok(not set_readiness(pg_temp.ev('f1'),'finished',null,true), 'a localização não troca "Parei" por "Finalizei"');
reset role;
select pg_temp.ok((select count(*)=2 and bool_and(payload->>'note'='pneu furou') from push_deliveries where kind='participant_stopped'), 'os outros dois avisados, uma vez');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select pg_temp.ok(set_readiness(pg_temp.ev('f1'),'arrived'), 'voltou atrás: mesmo status desfaz o "Parei"');
select pg_temp.ok((select stopped_at is null and stop_note is null from event_participants where event_id=pg_temp.ev('f1') and user_id=auth.uid()), 'sem marca nem recado');
reset role;
set role service_role;
create temp table paradas as select * from claim_push_batch(100) where kind='participant_stopped';
reset role;
select pg_temp.ok((select count(*)=0 from paradas), 'voltou atrás antes do envio: aviso descartado');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select stop_participation(pg_temp.ev('f1'));
select pg_temp.expect_err($$select run_event_closing()$$, '%permission denied%');
reset role;

-- todos finalizaram ou pararam: encerra 30 min depois
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select set_readiness(pg_temp.ev('f1'),'finished', 12);
select pg_temp.expect_err($$select stop_participation(pg_temp.ev('f1'))$$, 'ERR_INVALID_TRANSITION');
reset role;
select run_event_closing();
select pg_temp.ok((select status='scheduled' from events where id=pg_temp.ev('f1')), 'folga de 30 min: ainda aberto');
update event_participants set readiness_updated_at=now()-interval '31 minutes', stopped_at=stopped_at-interval '31 minutes' where event_id=pg_temp.ev('f1');
select run_event_closing();
select pg_temp.ok((select status='finished' and finished_at is not null and finished_by is null from events where id=pg_temp.ev('f1')), 'todos terminaram: encerrou sozinho');

-- ninguém respondeu ou só "Não vou": não encerra antes do prazo máximo
select pg_temp.novo('f2');
update event_participants set readiness='cannot_go' where event_id=pg_temp.ev('f2');
update event_participants set readiness='no_response' where event_id=pg_temp.ev('f2') and user_id='00000000-0000-0000-0000-00000000000d';
select run_event_closing();
select pg_temp.ok((select status='scheduled' from events where id=pg_temp.ev('f2')), 'sem nenhum "Finalizei": espera');
-- quem não respondeu não segura; quem está se preparando segura
update event_participants set readiness='finished' where event_id=pg_temp.ev('f2') and user_id='00000000-0000-0000-0000-00000000000a';
update event_participants set readiness='preparing' where event_id=pg_temp.ev('f2') and user_id='00000000-0000-0000-0000-0000000000ee';
select run_event_closing();
select pg_temp.ok((select status='scheduled' from events where id=pg_temp.ev('f2')), '"Me preparando" segura o encerramento');
update event_participants set readiness='cannot_go' where event_id=pg_temp.ev('f2') and user_id='00000000-0000-0000-0000-0000000000ee';
select run_event_closing();
select pg_temp.ok((select status='finished' from events where id=pg_temp.ev('f2')), 'quem não respondeu não segura');

-- prazo máximo, e a volta que chega depois
select pg_temp.novo('f3');
update events set starts_at = now() - interval '9 hours' where id=pg_temp.ev('f3');
update event_participants set readiness='preparing' where event_id=pg_temp.ev('f3') and user_id='00000000-0000-0000-0000-0000000000ee';
select run_event_closing();
select pg_temp.ok((select status='finished' and finished_at=ends_at and finished_at = starts_at + interval '8 hours' from events where id=pg_temp.ev('f3')), 'prazo máximo: encerrado na hora certa');
select pg_temp.ok((select count(*)=3 from event_participants where event_id=pg_temp.ev('f3') and private.still_out(event_participants)), 'ninguém vira "Finalizei"');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select pg_temp.expect_err($$select set_readiness(pg_temp.ev('f3'),'cannot_go')$$, 'ERR_WINDOW_CLOSED');
select pg_temp.ok(set_readiness(pg_temp.ev('f3'),'on_the_way'), 'fila sem internet: a caminho');
select pg_temp.ok(set_readiness(pg_temp.ev('f3'),'arrived',null,true), 'fila sem internet: no ponto');
select pg_temp.ok(set_readiness(pg_temp.ev('f3'),'finished',null,true), 'fila sem internet: finalizou');
select pg_temp.expect_err($$select set_readiness(pg_temp.ev('f3'),'arrived')$$, 'ERR_WINDOW_CLOSED');
select pg_temp.ok(set_readiness(pg_temp.ev('f3'),'finished',20), 'corrige o km depois de encerrado');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select stop_participation(pg_temp.ev('f3'), 'cãibra');
select pg_temp.ok((select stopped_at is not null from event_participants where event_id=pg_temp.ev('f3') and user_id=auth.uid()), 'parou: aceito depois de encerrado');
reset role;
update events set starts_at = starts_at - interval '24 hours', finished_at = finished_at - interval '24 hours' where id=pg_temp.ev('f3');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.expect_err($$select set_readiness(pg_temp.ev('f3'),'finished')$$, 'ERR_WINDOW_CLOSED');
select pg_temp.expect_err($$select stop_participation(pg_temp.ev('f3'))$$, 'ERR_WINDOW_CLOSED');
reset role;

-- encerrar com gente na rua; quem esqueceu de marcar; admin do grupo
select pg_temp.novo('f4');
update event_participants set readiness='preparing' where event_id=pg_temp.ev('f4') and user_id='00000000-0000-0000-0000-00000000000d';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.expect_err($$select finish_event(pg_temp.ev('f4'))$$, 'ERR_NOT_ORGANIZER');
select pg_temp.ok(not set_readiness(pg_temp.ev('f4'),'finished',null,true), 'automático não finaliza quem só se preparava');
reset role;
insert into groups (id, name, owner_id) values ('00000000-0000-0000-0000-0000000000f4','Grupo fim','00000000-0000-0000-0000-00000000000a');
insert into group_members (group_id,user_id,role,status,joined_at) values ('00000000-0000-0000-0000-0000000000f4','00000000-0000-0000-0000-00000000000a','owner','active',now()),('00000000-0000-0000-0000-0000000000f4','00000000-0000-0000-0000-00000000000d','admin','active',now()),('00000000-0000-0000-0000-0000000000f4','00000000-0000-0000-0000-0000000000ee','member','active',now());
update events set group_id='00000000-0000-0000-0000-0000000000f4' where id=pg_temp.ev('f4');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select pg_temp.expect_err($$select finish_event(pg_temp.ev('f4'))$$, 'ERR_NOT_ORGANIZER');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select finish_event(pg_temp.ev('f4'), array['00000000-0000-0000-0000-0000000000ee','00000000-0000-0000-0000-00000000000b']::uuid[]);
select pg_temp.ok((select status='finished' and finished_by=auth.uid() from events where id=pg_temp.ev('f4')), 'admin do grupo encerra');
select pg_temp.ok((select readiness='finished' and confirmed_by=auth.uid() and readiness_source='system' from event_participants where event_id=pg_temp.ev('f4') and user_id='00000000-0000-0000-0000-0000000000ee'), 'E confirmado por quem encerrou');
select pg_temp.ok((select readiness='arrived' from event_participants where event_id=pg_temp.ev('f4') and user_id='00000000-0000-0000-0000-00000000000a'), 'A fica sem confirmação, não "Finalizei"');
select pg_temp.ok(set_readiness(pg_temp.ev('f4'),'finished'), 'esqueceu de sair do "Me preparando": finaliza direto');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select pg_temp.ok(set_readiness(pg_temp.ev('f4'),'finished'), 'a própria pessoa confirma por cima');
select pg_temp.ok((select confirmed_by is null from event_participants where event_id=pg_temp.ev('f4') and user_id=auth.uid()), 'passa a valer a marcação dela');
reset role;

delete from groups where id='00000000-0000-0000-0000-0000000000f4';

-- ===== Saída do grupo do ponto (022, R-26) =====
-- A (organizador), D e E chegaram; C está a caminho
create function pg_temp.saida(p_k text) returns void language plpgsql as $$
begin
  perform pg_temp.novo(p_k);
  update event_participants set arrived_at = now() - interval '50 minutes' where event_id = pg_temp.ev(p_k);
  insert into event_participants (event_id, user_id, rsvp, readiness, readiness_source)
  values (pg_temp.ev(p_k), '00000000-0000-0000-0000-00000000000c', 'confirmed', 'on_the_way', 'user');
end $$;
create function pg_temp.como(p_user text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p_user, false); end $$;
grant execute on function pg_temp.como(text) to authenticated;

-- regra da metade: 1 de 3 não basta, 2 de 3 sim
select pg_temp.saida('s1');
set role authenticated;
select pg_temp.como('0c');
select pg_temp.ok(not mark_left_point(pg_temp.ev('s1')), 'C não chegou: não registra saída');
select pg_temp.como('0d');
select pg_temp.ok(mark_left_point(pg_temp.ev('s1')), 'D saiu do ponto');
select pg_temp.ok(not mark_left_point(pg_temp.ev('s1')), 'D saiu de novo: uma vez só');
select pg_temp.ok((select group_departed_at is null from events where id=pg_temp.ev('s1')), '1 de 3: grupo ainda não saiu');
select pg_temp.como('ee');
select pg_temp.ok(mark_left_point(pg_temp.ev('s1')), 'E saiu do ponto');
select pg_temp.ok((select group_departed_at is not null and group_departed_by is null from events where id=pg_temp.ev('s1')), '2 de 3: grupo saiu pela metade');
select pg_temp.como('0a');
select pg_temp.ok(not mark_left_point(pg_temp.ev('s1')), 'depois da saída do grupo não registra mais');
select pg_temp.ok((select left_point_at is null from event_participants where event_id=pg_temp.ev('s1') and user_id=auth.uid()), 'A sem left_point_at');
reset role;
select pg_temp.ok((select count(*)=1 and bool_and(user_id='00000000-0000-0000-0000-00000000000c' and subject_user_id is null and payload ? 'departed_at')
                     from push_deliveries where event_id=pg_temp.ev('s1') and kind='group_departed'), 'aviso só para C, quem não chegou');
-- C chega depois: recebe "saiu há X min" e o aviso anterior é descartado no envio
set role authenticated;
select pg_temp.como('0c');
select set_readiness(pg_temp.ev('s1'), 'arrived');
reset role;
select pg_temp.ok((select count(*)=1 from push_deliveries where event_id=pg_temp.ev('s1') and kind='group_departed_late'
                     and user_id='00000000-0000-0000-0000-00000000000c' and payload->>'departed_at' is not null), 'C chegou depois: group_departed_late');
set role service_role;
select count(*) from claim_push_batch(100);
reset role;
select pg_temp.ok((select state='skipped' and last_error='answered' from push_deliveries where event_id=pg_temp.ev('s1') and kind='group_departed'), 'group_departed de quem já chegou é descartado');

-- líder sai: grupo sai na hora, com o nome dele
select pg_temp.saida('s2');
set role authenticated;
select pg_temp.como('0a');
select pg_temp.ok(mark_left_point(pg_temp.ev('s2')), 'organizador saiu do ponto');
reset role;
select pg_temp.ok((select group_departed_by='00000000-0000-0000-0000-00000000000a' from events where id=pg_temp.ev('s2')), 'grupo saiu com o organizador');
select pg_temp.ok((select count(*)=1 and bool_and(subject_user_id='00000000-0000-0000-0000-00000000000a') from push_deliveries
                     where event_id=pg_temp.ev('s2') and kind='group_departed'), 'aviso cita o organizador');

-- botão "Grupo saiu": admin do grupo sim, membro não, antes do alerta não
select pg_temp.saida('s3');
insert into groups (id, name, owner_id) values ('00000000-0000-0000-0000-0000000000f5','Grupo saída','00000000-0000-0000-0000-00000000000a');
insert into group_members (group_id,user_id,role,status,joined_at) values ('00000000-0000-0000-0000-0000000000f5','00000000-0000-0000-0000-00000000000a','owner','active',now()),('00000000-0000-0000-0000-0000000000f5','00000000-0000-0000-0000-00000000000d','admin','active',now()),('00000000-0000-0000-0000-0000000000f5','00000000-0000-0000-0000-0000000000ee','member','active',now());
update events set group_id='00000000-0000-0000-0000-0000000000f5' where id=pg_temp.ev('s3');
set role authenticated;
select pg_temp.como('ee');
select pg_temp.expect_err($$select mark_group_departed(pg_temp.ev('s3'))$$, 'ERR_NOT_ORGANIZER');
select pg_temp.como('0d');
select mark_group_departed(pg_temp.ev('s3'));
select mark_group_departed(pg_temp.ev('s3'));   -- de novo: não faz nada
reset role;
select pg_temp.ok((select group_departed_by='00000000-0000-0000-0000-00000000000d' from events where id=pg_temp.ev('s3')), 'admin do grupo marcou a saída');
select pg_temp.ok((select count(*)=1 from push_deliveries where event_id=pg_temp.ev('s3') and kind='group_departed'), 'um aviso só, mesmo tocando duas vezes');
delete from groups where id='00000000-0000-0000-0000-0000000000f5';

select pg_temp.saida('s4');
update events set starts_at = now() + interval '2 hours' where id=pg_temp.ev('s4');
set role authenticated;
select pg_temp.como('0a');
select pg_temp.expect_err($$select mark_group_departed(pg_temp.ev('s4'))$$, 'ERR_TOO_EARLY');
select cancel_event(pg_temp.ev('s4'));
select pg_temp.expect_err($$select mark_left_point(pg_temp.ev('s4'))$$, 'ERR_EVENT_CANCELLED');
reset role;
select pg_temp.ok((select count(*)=0 from push_deliveries where event_id=pg_temp.ev('s4') and kind::text like 'group_departed%'), 'evento cancelado: nenhum aviso de saída');

-- ===== Sair do grupo e desfazer amizade =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into ctx select 'g9', (create_group('Saída', array['00000000-0000-0000-0000-00000000000d']::uuid[])).id;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select respond_group_invite((select v::uuid from ctx where k='g9'), true);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.ok((select leave_group((select v::uuid from ctx where k='g9'))='handed_over'), 'dono sai: posse passa adiante');
select pg_temp.ok((select leave_group((select v::uuid from ctx where k='g9'))='left'), 'sair de novo não dá erro');
reset role;
select pg_temp.ok((select owner_id='00000000-0000-0000-0000-00000000000d' from groups where id=(select v::uuid from ctx where k='g9'))
                  and (select count(*)=1 from group_members where group_id=(select v::uuid from ctx where k='g9') and role='owner' and user_id='00000000-0000-0000-0000-00000000000d'), 'D virou dono, A saiu');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select leave_group((select v::uuid from ctx where k='g9'))='deleted'), 'último a sair apaga o grupo');
reset role;
select pg_temp.ok((select count(*)=0 from groups where id=(select v::uuid from ctx where k='g9')), 'grupo apagado');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.ok((select count(*)=1 from list_friends() where user_id='00000000-0000-0000-0000-00000000000a' and state='friend'), 'D e A são amigos');
select remove_friend('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*)=0 from list_friends() where user_id='00000000-0000-0000-0000-00000000000a'), 'amizade desfeita');
select pg_temp.ok((select count(*)=1 from group_members where group_id=(select v::uuid from ctx where k='g1') and user_id=auth.uid()), 'continua no grupo em comum');
reset role;

-- ===== Exclusão de conta: posse do grupo passa adiante =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select set_emergency_info('[{"name":"Pai","phone":"11988887777"}]');
select pg_temp.ok((select count(*)=1 from emergency_info), 'A tem dados de emergência');
select delete_my_account();
reset role;
select pg_temp.ok((select owner_id='00000000-0000-0000-0000-00000000000d' from groups where id=(select v::uuid from ctx where k='g1')), 'grupo passou para o admin D');
select pg_temp.ok((select count(*)=1 from group_members where role='owner' and user_id='00000000-0000-0000-0000-00000000000d'), 'D é owner');
select pg_temp.ok((select count(*)=0 from group_members where user_id='00000000-0000-0000-0000-00000000000a'), 'A saiu do grupo');
select pg_temp.ok((select count(*)=0 from friendships where '00000000-0000-0000-0000-00000000000a' in (requester_id, addressee_id)), 'amizades de A apagadas');
select pg_temp.ok((select count(*)=0 from emergency_info where user_id='00000000-0000-0000-0000-00000000000a'), 'excluir a conta apaga os dados de emergência');
select pg_temp.ok((select count(*)=0 from packing_templates where user_id='00000000-0000-0000-0000-00000000000a') and (select count(*)=0 from event_packing_items where user_id='00000000-0000-0000-0000-00000000000a') and (select count(*)=0 from event_required_checks where user_id='00000000-0000-0000-0000-00000000000a'), 'excluir a conta apaga as listas');
select pg_temp.ok((select status='cancelled' from events where title='Pedal do grupo'), 'evento futuro de A cancelado');

-- ===== Previsão do tempo (023, P21): o cache é só do servidor =====
insert into forecast_cache (lat, lon, payload) values (-25.45, -49.25, '{"hourly":{"time":[]}}');
select pg_temp.ok((select count(*)=1 from forecast_cache), 'forecast_cache guarda por ponto da grade');
select pg_temp.expect_err($$insert into forecast_cache (lat, lon, payload) values (91, 0, '{}')$$, '%check constraint%');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000d',false);
set role authenticated;
select pg_temp.expect_err($$select * from forecast_cache$$, '%permission denied%');
select pg_temp.expect_err($$insert into forecast_cache (lat, lon, payload) values (0, 0, '{}')$$, '%permission denied%');
reset role;
set role anon;
select pg_temp.expect_err($$select * from forecast_cache$$, '%permission denied%');
reset role;

\echo TODOS OS TESTES PASSARAM
