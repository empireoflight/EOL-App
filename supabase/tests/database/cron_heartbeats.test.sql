-- cron_heartbeats is an operational log for the scheduled email jobs: only the
-- service role writes and reads it, no app user can, and both watchdog cron
-- jobs are registered.
begin;
select plan(5);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values ('a1a1a1a1-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hb-a@test.eol', 'x', now(), now(), now(), '{}', '{}');

-- A heartbeat as the service role would write it (here, as the table owner).
insert into public.cron_heartbeats (job, ok, detail) values ('friday-vibe-check-reminder', true, 'sent 22, failed 0');

select is(
  (select count(*)::int from cron.job where jobname in ('friday-vibe-check-watchdog', 'due-date-reminder-watchdog')),
  2,
  'Both watchdog cron jobs are scheduled'
);

select ok(
  (select command from cron.job where jobname = 'friday-vibe-check-watchdog') like '%send-ops-alert%'
    and (select command from cron.job where jobname = 'friday-vibe-check-watchdog') like '%cron_heartbeats%',
  'The Friday watchdog checks heartbeats and calls send-ops-alert'
);

set local role authenticated;
set local request.jwt.claim.sub = 'a1a1a1a1-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select is(
  (select count(*)::int from public.cron_heartbeats),
  0,
  'A signed-in user cannot read heartbeats'
);

select throws_ok(
  $$ insert into public.cron_heartbeats (job, ok) values ('friday-vibe-check-reminder', true) $$,
  '42501',
  null,
  'A signed-in user cannot write a heartbeat (so cannot silence the watchdog)'
);

reset role;
set local role anon;

select is(
  (select count(*)::int from public.cron_heartbeats),
  0,
  'An anonymous caller cannot read heartbeats'
);

select * from finish();
rollback;
