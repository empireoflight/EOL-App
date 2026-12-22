// Builds the Themes view for one vision. Separate from process-synthesis-job on
// purpose: it writes only `visions.themes`, so a team can get themes for a
// canvas they have already edited by hand, and a failure here never costs them
// a canvas. Called by the client after a generation and from the Themes tab
// (useBuildVisionThemes in src/hooks/useVision.ts).
//
// Never log what people wrote: ids and error messages of our own only.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { generateVisionThemes } from '../_shared/ai/provider.ts'
import type { VisionThemes } from '../_shared/ai/visionThemes.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })
}

// Give up before the platform kills the function, so the caller hears about it.
const LIMIT_MS = 135_000

function withTimeLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('building themes took too long')), LIMIT_MS)
  })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const { visionId } = await req.json().catch(() => ({}))
  if (!visionId) return json({ error: 'visionId is required' }, 400)

  // The caller's own JWT: the "Team members read team visions" policy confirms
  // they're on this team.
  const callerClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: userData } = await callerClient.auth.getUser()
  const callerId = userData.user?.id
  const { data: visible } = await callerClient.from('visions').select('id').eq('id', visionId).maybeSingle()
  if (!callerId || !visible) return json({ error: 'vision not found or not visible to this user' }, 403)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  try {
    const { data: vision, error: visionError } = await db
      .from('visions')
      .select('id, team_id, session_id, created_by, layout, alignment_guide, themes, previous_vision_id')
      .eq('id', visionId)
      .single()
    if (visionError) throw new Error(`could not read the vision: ${visionError.message}`)

    const { data: membership } = await db
      .from('team_members')
      .select('team_role')
      .eq('team_id', vision.team_id)
      .eq('user_id', callerId)
      .maybeSingle()
    if (membership?.team_role !== 'facilitator' && vision.created_by !== callerId) {
      return json({ error: 'only a facilitator can build themes' }, 403)
    }
    // No synthesis means teammates can't read each other's answers yet.
    if (!vision.alignment_guide || !vision.session_id) return json({ error: 'generate the canvas first' }, 409)

    const { data: session } = await db.from('convergence_sessions').select('team_id, framing').eq('id', vision.session_id).single()
    if (!session || session.team_id !== vision.team_id) throw new Error('session not found')

    const { data: team } = await db.from('teams').select('name, team_type').eq('id', vision.team_id).single()
    const { data: reflections } = await db
      .from('private_reflections')
      .select('content')
      .eq('session_id', vision.session_id)
      .eq('kind', 'vision_answer')
    const participantAnswers = (reflections ?? []).map((r) => r.content as Record<string, string>)
    if (participantAnswers.length === 0) return json({ error: 'there are no answers to group' }, 409)

    let previous = vision.themes as VisionThemes | null
    if (!previous && vision.previous_vision_id) {
      const { data: earlier } = await db.from('visions').select('themes').eq('id', vision.previous_vision_id).maybeSingle()
      previous = (earlier?.themes as VisionThemes | null) ?? null
    }

    const nodes = (vision.layout as { nodes?: { text: string }[] } | null)?.nodes ?? []
    const themes = await withTimeLimit(
      generateVisionThemes({
        teamName: team?.name ?? 'This team',
        // Without a saved question list the ids stand in, which still read as
        // words ("building", "who_for").
        questions: (session.framing as { questions?: { id: string; prompt: string }[] } | null)?.questions ?? [],
        participantAnswers,
        customOnly: team?.team_type === 'individual_cohort',
        canvasTexts: nodes.map((n) => n.text),
        previous,
      })
    )

    const { error: saveError } = await db.from('visions').update({ themes }).eq('id', visionId)
    if (saveError) throw new Error(`could not save: ${saveError.message}`)
    return json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown error'
    // A JSON parse error can quote the reply, so it isn't written out.
    console.error(`generate-vision-themes ${visionId}: ${message.startsWith('AI response was not valid JSON') ? 'invalid JSON' : message}`)
    return json({ error: 'building themes failed' }, 500)
  }
})
