-- ============================================================
-- Promoting a team member to facilitator, and removing one, go straight through
-- the "Facilitators and org admins manage team membership" policy on
-- team_members (the Team settings page updates team_role directly, no
-- function). This pins the rules that feature relies on: a facilitator can
-- promote a member and remove a facilitator; a plain member can't promote
-- themselves or anyone else, or remove a facilitator; an outsider can't.
--
-- Row-level security doesn't raise an error for an update it refuses, it just
-- changes zero rows, so each refusal is checked by reading the role back.
--
-- Run via `supabase test db` (needs Docker).
-- ============================================================

begin;
select plan(7);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('a6a6a6a6-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'promo-member@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('b6b6b6b6-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'promo-other@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('f7f7f7f7-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'promo-fac@test.eol', 'x', now(), now(), now(), '{}', '{}'),
  ('e8e8e8e8-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'promo-out@test.eol', 'x', now(), now(), now(), '{}', '{}');

insert into public.users (id, email, name) values
  ('a6a6a6a6-6666-6666-6666-666666666666', 'promo-member@test.eol', 'Promo Member'),
  ('b6b6b6b6-6666-6666-6666-666666666666', 'promo-other@test.eol', 'Promo Other'),
  ('f7f7f7f7-6666-6666-6666-666666666666', 'promo-fac@test.eol', 'Promo Fac'),
  ('e8e8e8e8-6666-6666-6666-666666666666', 'promo-out@test.eol', 'Promo Out')
on conflict (id) do update set email = excluded.email, name = excluded.name;

insert into public.organizations (id, name) values ('0c0c0c0c-6666-6666-6666-666666666666', 'Promo Test Org');
insert into public.org_members (org_id, user_id, org_role) values
  ('0c0c0c0c-6666-6666-6666-666666666666', 'a6a6a6a6-6666-6666-6666-666666666666', 'member'),
  ('0c0c0c0c-6666-6666-6666-666666666666', 'b6b6b6b6-6666-6666-6666-666666666666', 'member'),
  ('0c0c0c0c-6666-6666-6666-666666666666', 'f7f7f7f7-6666-6666-6666-666666666666', 'member');

insert into public.teams (id, org_id, name) values ('0d0d0d0d-6666-6666-6666-666666666666', '0c0c0c0c-6666-6666-6666-666666666666', 'Promo Test Team');
insert into public.team_members (team_id, user_id, team_role) values
  ('0d0d0d0d-6666-6666-6666-666666666666', 'a6a6a6a6-6666-6666-6666-666666666666', 'member'),
  ('0d0d0d0d-6666-6666-6666-666666666666', 'b6b6b6b6-6666-6666-6666-666666666666', 'member'),
  ('0d0d0d0d-6666-6666-6666-666666666666', 'f7f7f7f7-6666-6666-6666-666666666666', 'facilitator')
on conflict (team_id, user_id) do update set team_role = excluded.team_role;

-- A plain member can't promote themselves.
set local role authenticated;
set local request.jwt.claim.sub = 'a6a6a6a6-6666-6666-6666-666666666666';

update public.team_members set team_role = 'facilitator'
  where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'a6a6a6a6-6666-6666-6666-666666666666';

reset role;
select is(
  (select team_role from public.team_members where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'a6a6a6a6-6666-6666-6666-666666666666'),
  'member',
  'A plain member cannot promote themselves'
);

-- ...or a teammate.
set local role authenticated;
set local request.jwt.claim.sub = 'a6a6a6a6-6666-6666-6666-666666666666';

update public.team_members set team_role = 'facilitator'
  where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666';

reset role;
select is(
  (select team_role from public.team_members where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666'),
  'member',
  'A plain member cannot promote a teammate'
);

-- Someone outside the team can't promote anyone on it.
set local role authenticated;
set local request.jwt.claim.sub = 'e8e8e8e8-6666-6666-6666-666666666666';

update public.team_members set team_role = 'facilitator'
  where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666';

reset role;
select is(
  (select team_role from public.team_members where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666'),
  'member',
  'An outsider cannot promote anyone on the team'
);

-- The facilitator can, and only the person they chose changes.
set local role authenticated;
set local request.jwt.claim.sub = 'f7f7f7f7-6666-6666-6666-666666666666';

select lives_ok(
  $$ update public.team_members set team_role = 'facilitator'
       where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666' $$,
  'A facilitator can promote a member'
);

reset role;
select results_eq(
  $$ select user_id::text, team_role from public.team_members
       where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id in ('a6a6a6a6-6666-6666-6666-666666666666', 'b6b6b6b6-6666-6666-6666-666666666666')
       order by user_id $$,
  $$ values ('a6a6a6a6-6666-6666-6666-666666666666', 'member'), ('b6b6b6b6-6666-6666-6666-666666666666', 'facilitator') $$,
  'Only the chosen person was promoted'
);

-- A plain member can't remove a facilitator.
set local role authenticated;
set local request.jwt.claim.sub = 'a6a6a6a6-6666-6666-6666-666666666666';

update public.team_members set team_role = 'member'
  where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666';

reset role;
select is(
  (select team_role from public.team_members where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666'),
  'facilitator',
  'A plain member cannot remove a facilitator'
);

-- A facilitator can.
set local role authenticated;
set local request.jwt.claim.sub = 'f7f7f7f7-6666-6666-6666-666666666666';

update public.team_members set team_role = 'member'
  where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666';

reset role;
select is(
  (select team_role from public.team_members where team_id = '0d0d0d0d-6666-6666-6666-666666666666' and user_id = 'b6b6b6b6-6666-6666-6666-666666666666'),
  'member',
  'A facilitator can remove another facilitator'
);

select * from finish();
rollback;
