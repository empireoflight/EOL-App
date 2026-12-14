-- ============================================================
-- Asking for changes to a vision that is out for commitment.
--
-- Who can write: any team member, only while the vision is pending commitment,
-- only with a message. Who can read what was asked: the team's facilitators and
-- the person who asked, nobody else. Everyone on the team can learn that
-- requests are open (a count), without names or text. Resending the vision for
-- approval resolves the open requests. Visions start at version 1.
--
-- Run via `supabase test db` (needs Docker).
-- ============================================================

begin;
select plan(15);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('a7a7a7a7-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vcr-asker@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('b7b7b7b7-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vcr-other@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('f8f8f8f8-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vcr-fac@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('e9e9e9e9-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vcr-out@test.eol', 'x', now(), now(), now(), '{}', '{}');

insert into public.users (id, email, name) values
  ('a7a7a7a7-7777-7777-7777-777777777777', 'vcr-asker@test.eol', 'Vcr Asker'),
  ('b7b7b7b7-7777-7777-7777-777777777777', 'vcr-other@test.eol', 'Vcr Other'),
  ('f8f8f8f8-7777-7777-7777-777777777777', 'vcr-fac@test.eol', 'Vcr Fac'),
  ('e9e9e9e9-7777-7777-7777-777777777777', 'vcr-out@test.eol', 'Vcr Out')
on conflict (id) do update set email = excluded.email, name = excluded.name;

insert into public.organizations (id, name) values ('0c0c0c0c-7777-7777-7777-777777777777', 'Vcr Test Org');
insert into public.org_members (org_id, user_id, org_role) values
  ('0c0c0c0c-7777-7777-7777-777777777777', 'a7a7a7a7-7777-7777-7777-777777777777', 'member'),
  ('0c0c0c0c-7777-7777-7777-777777777777', 'b7b7b7b7-7777-7777-7777-777777777777', 'member'),
  ('0c0c0c0c-7777-7777-7777-777777777777', 'f8f8f8f8-7777-7777-7777-777777777777', 'member');

insert into public.teams (id, org_id, name) values ('0d0d0d0d-7777-7777-7777-777777777777', '0c0c0c0c-7777-7777-7777-777777777777', 'Vcr Test Team');
insert into public.team_members (team_id, user_id, team_role) values
  ('0d0d0d0d-7777-7777-7777-777777777777', 'a7a7a7a7-7777-7777-7777-777777777777', 'member'),
  ('0d0d0d0d-7777-7777-7777-777777777777', 'b7b7b7b7-7777-7777-7777-777777777777', 'member'),
  ('0d0d0d0d-7777-7777-7777-777777777777', 'f8f8f8f8-7777-7777-7777-777777777777', 'facilitator')
on conflict (team_id, user_id) do update set team_role = excluded.team_role;

-- One vision still being drafted, one already sent for commitment.
insert into public.visions (id, team_id, status, created_by) values
  ('c1c1c1c1-7777-7777-7777-777777777777', '0d0d0d0d-7777-7777-7777-777777777777', 'draft', 'f8f8f8f8-7777-7777-7777-777777777777'),
  ('c2c2c2c2-7777-7777-7777-777777777777', '0d0d0d0d-7777-7777-7777-777777777777', 'pending_commitment', 'f8f8f8f8-7777-7777-7777-777777777777');

select is(
  (select version from public.visions where id = 'c2c2c2c2-7777-7777-7777-777777777777'),
  1,
  'A vision starts at version 1'
);

-- ---- writing ----
set local role authenticated;
set local request.jwt.claim.sub = 'e9e9e9e9-7777-7777-7777-777777777777';

select throws_ok(
  $$ select public.request_vision_changes('c2c2c2c2-7777-7777-7777-777777777777', 'Please change the north star') $$,
  'Not a team member',
  'Someone outside the team cannot ask for changes'
);

set local request.jwt.claim.sub = 'a7a7a7a7-7777-7777-7777-777777777777';

select throws_ok(
  $$ select public.request_vision_changes('c1c1c1c1-7777-7777-7777-777777777777', 'Please change the north star') $$,
  'Vision is not awaiting commitment',
  'Changes can only be requested while the vision is out for commitment'
);

select throws_ok(
  $$ select public.request_vision_changes('c2c2c2c2-7777-7777-7777-777777777777', '   ') $$,
  'Please say what you would like changed',
  'A blank request is refused'
);

select lives_ok(
  $$ select public.request_vision_changes('c2c2c2c2-7777-7777-7777-777777777777', 'The second pillar feels like two ideas.') $$,
  'A team member can ask for changes'
);

-- ---- reading ----
select is(
  (select count(*)::int from public.vision_change_requests where vision_id = 'c2c2c2c2-7777-7777-7777-777777777777'),
  1,
  'The person who asked can read their own request'
);

set local request.jwt.claim.sub = 'b7b7b7b7-7777-7777-7777-777777777777';

select is(
  (select count(*)::int from public.vision_change_requests where vision_id = 'c2c2c2c2-7777-7777-7777-777777777777'),
  0,
  'Another member cannot read what was asked'
);

select is(
  public.vision_open_change_request_count('c2c2c2c2-7777-7777-7777-777777777777'),
  1,
  'Another member can still see that a request is open'
);

set local request.jwt.claim.sub = 'e9e9e9e9-7777-7777-7777-777777777777';

select is(
  (select count(*)::int from public.vision_change_requests where vision_id = 'c2c2c2c2-7777-7777-7777-777777777777'),
  0,
  'An outsider cannot read the request'
);

select is(
  public.vision_open_change_request_count('c2c2c2c2-7777-7777-7777-777777777777'),
  0,
  'An outsider gets no count either'
);

set local request.jwt.claim.sub = 'f8f8f8f8-7777-7777-7777-777777777777';

select is(
  (select count(*)::int from public.vision_change_requests where vision_id = 'c2c2c2c2-7777-7777-7777-777777777777'),
  1,
  'A facilitator can read the request'
);

reset role;

select is(
  (select count(*)::int from public.notifications where user_id = 'f8f8f8f8-7777-7777-7777-777777777777' and kind = 'vision_changes_requested'),
  1,
  'The facilitator was notified'
);

select is(
  (select count(*)::int from public.notifications where kind = 'vision_changes_requested' and message like '%Asker%'),
  0,
  'The notification does not name the person who asked'
);

-- ---- resolving ----
-- The facilitator reopens it for editing (the app calls revise_vision), then
-- resends it for approval.
set local role authenticated;
set local request.jwt.claim.sub = 'f8f8f8f8-7777-7777-7777-777777777777';

select public.revise_vision('c2c2c2c2-7777-7777-7777-777777777777');

select is(
  public.vision_open_change_request_count('c2c2c2c2-7777-7777-7777-777777777777'),
  1,
  'The request stays open while the facilitator edits'
);

select public.send_vision_for_approval('c2c2c2c2-7777-7777-7777-777777777777');

select is(
  public.vision_open_change_request_count('c2c2c2c2-7777-7777-7777-777777777777'),
  0,
  'Resending for approval resolves the open requests'
);

select * from finish();
rollback;
