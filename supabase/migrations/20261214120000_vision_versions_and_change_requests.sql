-- Vision versions, and asking for changes while a vision is out for commitment.
--
--   1. Versions. A vision used to be one row per team that could only go
--      forward. A refresh is now a new row: `version` counts them (existing
--      rows are version 1) and `previous_vision_id` links to the one it builds
--      on. The app decides which row is "current" (latest committed), so
--      nothing here changes how older rows behave.
--   2. Change requests. A teammate who isn't ready to commit can say what they
--      want changed. Only the team's facilitators and the person who wrote it
--      can read it; everyone else can only learn that requests exist (a count).
--      Resending the vision for approval marks the open requests resolved.

alter table public.visions
  add column version int not null default 1,
  add column previous_vision_id uuid references public.visions(id) on delete set null;

create table public.vision_change_requests (
  id          uuid primary key default uuid_generate_v4(),
  vision_id   uuid not null references public.visions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  message     text not null check (char_length(btrim(message)) between 1 and 2000),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);

create index vision_change_requests_vision_id_idx on public.vision_change_requests(vision_id, created_at);

alter table public.vision_change_requests enable row level security;

-- Read only: writes go through request_vision_changes() and
-- send_vision_for_approval() below, so there is no insert/update policy.
create policy "Facilitators and the requester read change requests" on public.vision_change_requests
  for select using (
    auth.uid() = user_id
    or exists (
      select 1 from public.visions v
      where v.id = vision_id and public.is_team_facilitator(v.team_id)
    )
  );

comment on table public.vision_change_requests is
  'What a teammate asked to change in a vision that is out for commitment. '
  'HARD RULE: readable only by the vision''s team facilitators and by the '
  'person who wrote the request. Never add a policy for other teammates or '
  'org admins: people hold back when they know the whole team will see who '
  'asked for what. Other members learn only that requests exist, through '
  'vision_open_change_request_count().';

create or replace function public.request_vision_changes(p_vision_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_team_id uuid;
  v_status text;
  v_message text := btrim(coalesce(p_message, ''));
begin
  select team_id, status into v_team_id, v_status from public.visions where id = p_vision_id;

  if v_team_id is null then
    raise exception 'Vision not found';
  end if;
  if not public.is_team_member(v_team_id) then
    raise exception 'Not a team member';
  end if;
  if v_status <> 'pending_commitment' then
    raise exception 'Vision is not awaiting commitment';
  end if;
  if v_message = '' then
    raise exception 'Please say what you would like changed';
  end if;
  if char_length(v_message) > 2000 then
    raise exception 'Please keep it under 2000 characters';
  end if;

  insert into public.vision_change_requests (vision_id, user_id, message)
  values (p_vision_id, auth.uid(), v_message);

  -- Generic text on purpose: no name, nothing the person wrote.
  insert into public.notifications (user_id, team_id, kind, message)
  select tm.user_id, v_team_id, 'vision_changes_requested', 'A teammate asked for changes to the vision.'
  from public.team_members tm
  where tm.team_id = v_team_id and tm.team_role = 'facilitator' and tm.user_id <> auth.uid();
end;
$$;

-- How many requests are still open, for any member of the team. No names and
-- no text, so everyone can see that changes were asked for.
create or replace function public.vision_open_change_request_count(p_vision_id uuid)
returns int
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_team_id uuid;
begin
  select team_id into v_team_id from public.visions where id = p_vision_id;
  if v_team_id is null or not public.is_team_member(v_team_id) then
    return 0;
  end if;
  return (select count(*)::int from public.vision_change_requests where vision_id = p_vision_id and resolved_at is null);
end;
$$;

-- Same as before, plus: resending counts as handling the open requests.
create or replace function public.send_vision_for_approval(p_vision_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_team_id uuid;
  v_status text;
  v_created_by uuid;
begin
  select team_id, status, created_by into v_team_id, v_status, v_created_by
  from public.visions where id = p_vision_id;

  if v_team_id is null then
    raise exception 'Vision not found';
  end if;
  if not (public.is_team_facilitator(v_team_id) or v_created_by = auth.uid()) then
    raise exception 'Only a facilitator can send this vision for approval';
  end if;
  if v_status <> 'draft' then
    raise exception 'Vision is not in draft';
  end if;

  delete from public.vision_commitments where vision_id = p_vision_id;
  update public.vision_change_requests set resolved_at = now() where vision_id = p_vision_id and resolved_at is null;
  update public.visions set status = 'pending_commitment' where id = p_vision_id;

  insert into public.notifications (user_id, team_id, kind, message)
  select tm.user_id, v_team_id, 'vision_pending_commitment', 'A vision is ready for your review and commitment.'
  from public.team_members tm
  where tm.team_id = v_team_id;
end;
$$;
