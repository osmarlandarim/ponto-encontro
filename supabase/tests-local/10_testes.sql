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
select pg_temp.ok((select count(*)=3 and count(subject_name)=1 from claim_push_batch(100) where array_length(tokens,1)=1), 'claim_push_batch com tokens e nome');
select complete_push(id, '[{"token":"t","ticket_id":"x"}]') from push_deliveries where state='sending';
select pg_temp.ok((select bool_and(state='sent') from push_deliveries), 'pushes enviados');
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
select pg_temp.ok((select ends_at = starts_at + interval '8 hours' from events where title='Rota do Barigui'), 'ends_at = início + 8h');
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
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e4'), '{"duration_minutes":360}')$$, 'ERR_INVALID_DURATION');
select update_event((select v::uuid from ctx where k='e4'), '{"duration_minutes":600}');
select pg_temp.ok((select ends_at = starts_at + interval '10 hours' from events where title='Rota do Barigui'), 'organizador estendeu para 10h');
select finish_event((select v::uuid from ctx where k='e4'));
select finish_event((select v::uuid from ctx where k='e4'));   -- idempotente
select pg_temp.ok((select status='finished' and finished_at is not null from events where title='Rota do Barigui'), 'evento encerrado pelo organizador');
select pg_temp.expect_err($$select cancel_event((select v::uuid from ctx where k='e4'))$$, 'ERR_EVENT_ENDED');
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e4'), '{"duration_minutes":700}')$$, 'ERR_EVENT_ENDED');
select pg_temp.expect_err($$select set_readiness((select v::uuid from ctx where k='e4'),'on_the_way')$$, 'ERR_WINDOW_CLOSED');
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

-- ===== Encerramento manual (garantia de 24h) =====
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
insert into ctx select 'e5', (create_event('Pedal sem hora', now()+interval '1 day', p_duration_minutes=>120, p_end_mode=>'manual')).id;
select pg_temp.ok((select end_mode='manual' and ends_at = starts_at + interval '24 hours' from events where title='Pedal sem hora'), 'manual: encerra sozinho em 24h');
select pg_temp.ok((select end_mode='auto' and ends_at = starts_at + interval '10 hours' from events where title='Rota do Barigui'), 'padrão continua automático');
reset role;
update events set starts_at = now() - interval '3 hours' where title='Pedal sem hora';
select pg_temp.ok((select not private.event_ended(e) from events e where title='Pedal sem hora'), 'manual: 3h depois (duração 2h) ainda aberto');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
set role authenticated;
select pg_temp.expect_err($$select update_event((select v::uuid from ctx where k='e5'), '{"end_mode":"auto"}')$$, 'ERR_INVALID_DURATION');
select update_event((select v::uuid from ctx where k='e5'), '{"end_mode":"auto","duration_minutes":300}');
select pg_temp.ok((select end_mode='auto' and ends_at = starts_at + interval '5 hours' from events where title='Pedal sem hora'), 'trocou para automático com 5h');
select update_event((select v::uuid from ctx where k='e5'), '{"end_mode":"manual"}');
select pg_temp.ok((select ends_at = starts_at + interval '24 hours' from events where title='Pedal sem hora'), 'voltou para manual');
select pg_temp.ok((select end_mode='manual' and duration_minutes=300 from get_invite((select invite_code from events where title='Pedal sem hora'))), 'convite mostra o modo');
reset role;
update events set starts_at = now() - interval '25 hours' where title='Pedal sem hora';
select pg_temp.ok((select private.event_ended(e) from events e where title='Pedal sem hora'), 'manual sem encerrar: fecha em 24h');

-- ===== Concorrência / backoff =====
update event_jobs set state='pending', run_at=now()-interval '1 min', attempts=0 where event_id=(select v::uuid from ctx where k='e2');
set role service_role;
select count(*) from claim_due_jobs(1);
select finish_job(event_id, kind, 'boom') from event_jobs where state='running';
select pg_temp.ok((select count(*)=1 from event_jobs where last_error='boom' and state='pending' and run_at > now()+interval '1 min'), 'backoff após erro');
reset role;

\echo TODOS OS TESTES PASSARAM
