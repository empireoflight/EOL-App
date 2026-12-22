// Worker for synthesis_jobs (spec §16/§7). Never invoked inline with a page
// request — the client inserts a `queued` job row, then calls this function,
// then polls the row (see useGuideGeneration). For vision, this is the
// only place tier-1 reflection content is read across users to produce the
// tier-4 layout/alignment guide. For friction, it only ever reads content
// that already cleared the simultaneous-reveal gate (tier-4 authored
// answers) to produce a discussion guide for the meeting.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { generateVisionLayout, generateVisionAlignmentGuide, generateFrictionDiscussionGuide } from '../_shared/ai/provider.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Backward-compat fallback only, for vision sessions created before
// VisionStartPage.tsx started always writing a resolved question list into
// framing.questions. Kept in sync with getVisionQuestions() in
// src/lib/visionQuestions.ts — edge functions can't import from src/, and
// this only ever runs for old sessions, so a duplicate here is simpler than
// a shared package for one fallback path.
function defaultVisionQuestions(horizon: string | null): { id: string; prompt: string; optional?: boolean }[] {
  return [
    { id: 'building', prompt: 'What are we building together?' },
    { id: 'who_for', prompt: "Who is it for, and what's different for them because it exists?" },
    { id: 'unique', prompt: 'What does it do that nothing else does?', optional: true },
    { id: 'hardest', prompt: "What's the hardest problem we haven't cracked yet?", optional: true },
    { id: 'proud', prompt: 'What would make you proud to put your name on this?' },
    { id: 'not_building', prompt: 'What are we deliberately not building, even if someone asks for it?', optional: true },
    {
      id: 'arrival_notice',
      prompt: horizon
        ? `${horizon} from now, you walk in on an ordinary Tuesday. What's the first thing you notice?`
        : "Imagine this vision has come true and you walk in on an ordinary Tuesday. What's the first thing you notice?",
    },
    { id: 'arrival_doing', prompt: 'What are people doing differently than they do today?' },
    {
      id: 'arrival_feel',
      prompt: horizon ? `What does it feel like to be on this team, ${horizon} from now?` : 'What does it feel like to be on this team, now that this has come true?',
    },
    { id: 'negative_space', prompt: "What's gone that's here today? (a meeting, a tension, a way of working, a feeling)" },
    { id: 'anchors', prompt: "What matters most about how we get there? What wouldn't you trade away even for a better outcome?" },
  ]
}

// The hosting platform kills a function that runs too long, and a killed
// function never records that it failed, which leaves the screen waiting
// forever. Giving up ourselves first means the failure is always written down.
const GENERATION_LIMIT_MS = 120_000

function withTimeLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('generation took too long')), GENERATION_LIMIT_MS)
  })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

// supabase-js reports a failed write in the result instead of throwing, so an
// unchecked write could leave nothing saved while the job reads "succeeded".
function mustSave({ error }: { error: { message: string } | null }) {
  if (error) throw new Error(`could not save: ${error.message}`)
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const { jobId } = await req.json()
  if (!jobId) {
    return new Response(JSON.stringify({ error: 'jobId is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }

  // Authorize with the caller's own JWT (RLS applies) before doing any
  // privileged work — confirms they can actually see this job/session.
  const authHeader = req.headers.get('Authorization') ?? ''
  const callerClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: authorizedJob, error: authError } = await callerClient
    .from('synthesis_jobs')
    .select('id, session_id')
    .eq('id', jobId)
    .maybeSingle()
  if (authError || !authorizedJob) {
    return new Response(JSON.stringify({ error: 'job not found or not visible to this user' }), {
      status: 403,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }

  // From here on, use service_role — this is the one place allowed to read
  // private_reflections across users and write team_signals-adjacent
  // tier-4 output (team_signals itself isn't touched here; see
  // aggregate-weekly-pulse for that).
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data: job } = await db.from('synthesis_jobs').select('*').eq('id', jobId).single()
  if (!job || job.status !== 'queued') {
    return new Response(JSON.stringify({ error: `job is not queued (status: ${job?.status})` }), {
      status: 409,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }

  await db
    .from('synthesis_jobs')
    .update({ status: 'running', attempts: job.attempts + 1 })
    .eq('id', jobId)

  try {
    const { data: session } = await db
      .from('convergence_sessions')
      .select('*')
      .eq('id', job.session_id)
      .single()
    if (!session) throw new Error('session not found')
    if (session.session_type !== 'vision' && session.session_type !== 'friction') {
      throw new Error(`synthesis for session_type "${session.session_type}" is not implemented yet`)
    }

    const { data: team } = await db.from('teams').select('name').eq('id', session.team_id).single()

    if (session.session_type === 'vision') {
      const { data: reflections } = await db
        .from('private_reflections')
        .select('content')
        .eq('session_id', session.id)
        .eq('kind', 'vision_answer')
      const participantAnswers = (reflections ?? []).map((r) => r.content as Record<string, string>)
      if (participantAnswers.length === 0) throw new Error('no submitted reflections to synthesize')

      // undefined = created before "no time horizon" existed (always had one,
      // 12 months by default); null/empty = the facilitator chose none.
      const framingHorizon = (session.framing as Record<string, unknown>)?.horizon as string | null | undefined
      const horizon = framingHorizon === undefined ? '12 months' : framingHorizon || null
      // Every session's framing carries its resolved question list since
      // VisionStartPage.tsx started writing it (default or facilitator-
      // edited, no distinction here). This fallback only ever applies to
      // sessions created before that shipped.
      const questions =
        ((session.framing as Record<string, unknown>)?.questions as { id: string; prompt: string }[] | undefined) ??
        defaultVisionQuestions(horizon)

      const { data: existingVision } = await db
        .from('visions')
        .select('id, status')
        .eq('session_id', session.id)
        .maybeSingle()

      // A committed vision is a deliberate, finished artifact — never
      // overwrite it just because a late reflection or a re-triggered job
      // came in. Revising a committed vision means starting a new session.
      if (existingVision?.status === 'committed') {
        throw new Error('this vision has already been committed. Start a new vision session to revise it')
      }

      // A refresh of an existing vision (framing.basedOnVisionId, set when a
      // facilitator starts a new version) builds on that vision instead of
      // starting from nothing. It has to belong to this team. It may be a draft
      // again by now (reopened for editing after the refresh began).
      const basedOnVisionId = (session.framing as Record<string, unknown>)?.basedOnVisionId as string | undefined
      let baseVision: { id: string; version: number; nodes: { kind: string; text: string }[] } | undefined
      if (basedOnVisionId) {
        const { data: base, error: baseError } = await db
          .from('visions')
          .select('id, team_id, version, layout')
          .eq('id', basedOnVisionId)
          .maybeSingle()
        if (baseError) throw new Error(`could not read the vision this new version builds on: ${baseError.message}`)
        if (!base || base.team_id !== session.team_id) {
          throw new Error('the vision this new version builds on could not be found')
        }
        const baseNodes = ((base.layout as { nodes?: { kind: string; text: string }[] } | null)?.nodes ?? []).map((n) => ({ kind: n.kind, text: n.text }))
        baseVision = { id: base.id, version: base.version, nodes: baseNodes }
      }
      const currentVision = baseVision && { version: baseVision.version, nodes: baseVision.nodes }

      const [layout, alignmentGuide] = await withTimeLimit(
        Promise.all([
          generateVisionLayout({ teamName: team?.name ?? 'This team', horizon, questions, participantAnswers, currentVision }),
          generateVisionAlignmentGuide({ teamName: team?.name ?? 'This team', questions, participantAnswers, currentVision }),
        ])
      )
      // Never replace a good canvas with an empty one.
      if (!layout.nodes.some((n) => n.kind === 'north_star')) throw new Error('generated layout has no north star')

      if (existingVision) {
        // Themes were built from the earlier answers and canvas, so they go.
        mustSave(await db.from('visions').update({ layout, alignment_guide: alignmentGuide, themes: null }).eq('id', existingVision.id))
      } else {
        mustSave(
          await db.from('visions').insert({
            team_id: session.team_id,
            session_id: session.id,
            layout,
            alignment_guide: alignmentGuide,
            created_by: session.initiator_id,
            ...(baseVision ? { version: baseVision.version + 1, previous_vision_id: baseVision.id } : {}),
          })
        )
      }
    } else {
      // friction — synthesis only ever runs on content that already
      // cleared the simultaneous-reveal gate (friction_session_responses'
      // own RLS enforces this for clients; here we re-check the same
      // invariant directly since this runs as service_role and isn't
      // subject to that policy).
      const { data: participantRows } = await db.from('session_participants').select('user_id, submitted_at').eq('session_id', session.id)
      const allSubmitted = (participantRows ?? []).length > 0 && (participantRows ?? []).every((p) => p.submitted_at)
      if (!allSubmitted) throw new Error('not everyone has submitted their point of view yet')

      const { data: responses } = await db
        .from('friction_session_responses')
        .select('needs, problem_summary, hopes, what_matters')
        .eq('session_id', session.id)
      if (!responses?.length) throw new Error('no submitted responses to synthesize')

      const topic = (session.framing as Record<string, unknown>)?.topic as string | undefined

      const discussionGuide = await withTimeLimit(
        generateFrictionDiscussionGuide({
          teamName: team?.name ?? 'This team',
          topic: topic ?? 'something the team wanted to talk through',
          // Each row has `needs` (current) or `problem_summary` (saved before it
          // was replaced); only the answers that exist go to the model.
          responses: responses.map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'string' && v.trim()))),
        })
      )

      mustSave(await db.from('convergence_sessions').update({ discussion_guide: discussionGuide }).eq('id', session.id))
    }

    mustSave(await db.from('convergence_sessions').update({ status: 'guide_ready' }).eq('id', session.id))

    const { data: participants } = await db
      .from('session_participants')
      .select('user_id')
      .eq('session_id', session.id)
    if (participants?.length) {
      await db.from('notifications').insert(
        participants.map((p) => ({
          user_id: p.user_id,
          team_id: session.team_id,
          kind: 'guide_ready',
          session_id: session.id,
          message:
            session.session_type === 'vision' ? "Your team's vision guide is ready." : "Your discussion guide is ready.",
        }))
      )
    }

    await db
      .from('synthesis_jobs')
      .update({ status: 'succeeded', completed_at: new Date().toISOString() })
      .eq('id', jobId)

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await db
      .from('synthesis_jobs')
      .update({ status: 'failed', error: message, completed_at: new Date().toISOString() })
      .eq('id', jobId)
    // Put the session back so the facilitator can retry (spec §16: surface a
    // clear error rather than failing silently; retry is a manual re-invoke).
    // If a guide already exists it is still good, so the session goes back to
    // `guide_ready` and the team keeps seeing it.
    const [{ data: vision }, { data: current }] = await Promise.all([
      db.from('visions').select('id').eq('session_id', job.session_id).limit(1).maybeSingle(),
      db.from('convergence_sessions').select('discussion_guide').eq('id', job.session_id).maybeSingle(),
    ])
    await db
      .from('convergence_sessions')
      .update({ status: vision || current?.discussion_guide ? 'guide_ready' : 'ready' })
      .eq('id', job.session_id)

    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }
})
