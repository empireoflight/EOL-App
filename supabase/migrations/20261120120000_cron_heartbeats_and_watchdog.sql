-- Failure alerts for the scheduled email jobs.
--
-- The Friday vibe check and the due-date reminder run from pg_cron with nobody
-- watching, so when one failed (the Friday run returned a 500 for a missing
-- column) nothing said so until a person noticed the emails hadn't arrived.
--
--   1. cron_heartbeats: each job writes a row when it finishes (see
--      supabase/functions/_shared/alerts.ts). The function also emails
--      ALERT_EMAIL itself when it errors or some sends fail.
--   2. Two watchdog cron jobs, 90 minutes after each job is due: if there is
--      no successful heartbeat in the last two hours, call send-ops-alert. This
--      covers what a function can't report about itself: cron not firing, a
--      401 from a secret mismatch, a function that isn't deployed.
--
-- The watchdog reuses the same Vault secrets as the jobs it watches
-- (edge_base_url, cron_secret).

create table public.cron_heartbeats (
  id      uuid primary key default uuid_generate_v4(),
  job     text not null,
  ran_at  timestamptz not null default now(),
  ok      boolean not null,
  detail  text
);

create index cron_heartbeats_job_ran_at_idx on public.cron_heartbeats(job, ran_at desc);

-- No policies: only the service role (the scheduled functions) can read or
-- write. Nothing here is about a person: job names, counts, and error text with
-- email addresses stripped.
alter table public.cron_heartbeats enable row level security;

comment on table public.cron_heartbeats is
  'Operational log of scheduled-job runs (one row per finish), written by the '
  'cron-triggered edge functions with the service role. Read by the watchdog '
  'cron jobs to detect a job that did not complete. No user data. RLS on with '
  'no policies, so no client role can read or write it.';

-- Friday vibe check: due 13:00 UTC Fridays, checked at 14:30.
select cron.schedule(
  'friday-vibe-check-watchdog',
  '30 14 * * 5',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'edge_base_url') || '/send-ops-alert',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object(
      'job', 'friday-vibe-check-reminder',
      'summary', 'did not complete this morning, so reminders may not have gone out',
      'details', 'No successful run was recorded in the two hours after it was due (13:00 UTC). Check the cron job and the function logs.'
    )
  )
  where not exists (
    select 1 from public.cron_heartbeats
    where job = 'friday-vibe-check-reminder' and ok and ran_at > now() - interval '2 hours'
  );
  $$
);

-- Due-date reminder: due 13:00 UTC daily, checked at 14:30.
select cron.schedule(
  'due-date-reminder-watchdog',
  '30 14 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'edge_base_url') || '/send-ops-alert',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object(
      'job', 'due-date-reminder',
      'summary', 'did not complete today, so reminders may not have gone out',
      'details', 'No successful run was recorded in the two hours after it was due (13:00 UTC). Check the cron job and the function logs.'
    )
  )
  where not exists (
    select 1 from public.cron_heartbeats
    where job = 'due-date-reminder' and ok and ran_at > now() - interval '2 hours'
  );
  $$
);
