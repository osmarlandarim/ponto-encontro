-- Dados no formato da 001/002, para conferir a conversão feita pela 003.
set search_path = public, extensions;
insert into auth.users (id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.com'),('00000000-0000-0000-0000-00000000000b','b@x.com');
insert into events (organizer_id,title,starts_at) values ('00000000-0000-0000-0000-00000000000a','Antigo',now()+interval '1 day');
insert into events (organizer_id,title,starts_at,status) values ('00000000-0000-0000-0000-00000000000a','Cancelado',now()+interval '2 day','cancelled');
insert into events (organizer_id,title,starts_at,status) values ('00000000-0000-0000-0000-00000000000a','Rolando',now()-interval '1 hour','in_progress');
insert into event_participants (event_id,user_id,rsvp) select id,'00000000-0000-0000-0000-00000000000b','confirmed' from events;
update event_jobs set executed_at=now() where event_id=(select id from events where title='Rolando');
update event_participants set distance_km=700, readiness='finished' where event_id=(select id from events where title='Rolando') and user_id='00000000-0000-0000-0000-00000000000b';
insert into event_status_log (event_id,user_id,from_status,to_status,source) select event_id,user_id,'pending','preparing','user' from event_participants limit 1;
insert into events (organizer_id,title,starts_at,status) values ('00000000-0000-0000-0000-00000000000a','Terminado',now()-interval '1 day','finished');
