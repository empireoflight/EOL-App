-- ============================================================
-- The Themes view lives on the vision row, so it is readable by exactly the
-- people who can read the vision: the team. It carries teammates' words, so
-- someone outside the team must get nothing.
--
-- Run via `supabase test db` (needs Docker).
-- ============================================================

begin;
select plan(2);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('a8a8a8a8-8888-8888-8888-888888888888', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vth-member@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('e8e8e8e8-8888-8888-8888-888888888888', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vth-out@test.eol', 'x', now(), now(), now(), '{}', '{}');

insert into public.users (id, email, name) values
  ('a8a8a8a8-8888-8888-8888-888888888888', 'vth-member@test.eol', 'Vth Member'),
  ('e8e8e8e8-8888-8888-8888-888888888888', 'vth-out@test.eol', 'Vth Out')
on conflict (id) do update set email = excluded.email, name = excluded.name;

insert into public.organizations (id, name) values ('0c0c0c0c-8888-8888-8888-888888888888', 'Vth Test Org');
insert into public.org_members (org_id, user_id, org_role) values
  ('0c0c0c0c-8888-8888-8888-888888888888', 'a8a8a8a8-8888-8888-8888-888888888888', 'member');

insert into public.teams (id, org_id, name) values ('0d0d0d0d-8888-8888-8888-888888888888', '0c0c0c0c-8888-8888-8888-888888888888', 'Vth Test Team');
insert into public.team_members (team_id, user_id, team_role) values
  ('0d0d0d0d-8888-8888-8888-888888888888', 'a8a8a8a8-8888-8888-8888-888888888888', 'member')
on conflict (team_id, user_id) do update set team_role = excluded.team_role;

insert into public.visions (id, team_id, status, created_by, themes) values
  ('c8c8c8c8-8888-8888-8888-888888888888', '0d0d0d0d-8888-8888-8888-888888888888', 'draft', 'a8a8a8a8-8888-8888-8888-888888888888', '{"sections": []}');

set local role authenticated;
set local request.jwt.claim.sub = 'a8a8a8a8-8888-8888-8888-888888888888';
select is(
  (select count(*)::int from public.visions where id = 'c8c8c8c8-8888-8888-8888-888888888888' and themes is not null),
  1,
  'A team member reads the themes'
);

set local request.jwt.claim.sub = 'e8e8e8e8-8888-8888-8888-888888888888';
select is(
  (select count(*)::int from public.visions where id = 'c8c8c8c8-8888-8888-8888-888888888888'),
  0,
  'Someone outside the team does not'
);

select * from finish();
rollback;
