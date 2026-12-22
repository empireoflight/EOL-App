-- The Themes view: what people raised in their vision answers, grouped, with
-- how many raised each and their words (no names, no user ids). Built by the
-- generate-vision-themes Edge Function only once the vision's synthesis exists,
-- which is when teammates can already read each other's answers, so the
-- existing "Team members read team visions" policy is the right audience.

alter table public.visions add column themes jsonb;
