// Fires when a teammate asks for changes to a vision that is out for
// commitment (request_vision_changes RPC). The client invokes this right after
// that RPC succeeds, see useRequestVisionChanges in src/hooks/useVision.ts.
//
// Emails the team's facilitators. The email says that someone asked and links
// to the vision; it never says who or what. The request itself is readable only
// by facilitators and the requester (see the vision_change_requests policy),
// and an email is a copy that can be forwarded.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { sendEmail, envSubjectPrefix } from '../_shared/email/resend.ts'
import { renderEmail } from '../_shared/email/template.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// A request has to have been made this recently by the caller. Stops a
// teammate from triggering emails to the facilitators without having asked for
// anything.
const RECENT_MS = 10 * 60 * 1000

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const { visionId } = await req.json().catch(() => ({}))
  if (!visionId) return json({ error: 'visionId is required' }, 400)

  // The caller's own JWT: the "Team members read team visions" policy confirms
  // they're on this team, and the change request policy confirms the open
  // request is theirs.
  const authHeader = req.headers.get('Authorization') ?? ''
  const callerClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: userData } = await callerClient.auth.getUser()
  const callerId = userData.user?.id
  const { data: vision } = await callerClient.from('visions').select('id, team_id').eq('id', visionId).maybeSingle()
  if (!callerId || !vision) return json({ error: 'vision not found or not visible to this user' }, 403)

  const since = new Date(Date.now() - RECENT_MS).toISOString()
  const { data: recent } = await callerClient
    .from('vision_change_requests')
    .select('id')
    .eq('vision_id', visionId)
    .eq('user_id', callerId)
    .is('resolved_at', null)
    .gte('created_at', since)
    .limit(1)
  if (!recent?.length) return json({ error: 'no recent change request from this user' }, 403)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: team } = await db.from('teams').select('name').eq('id', vision.team_id).single()
  const { data: facilitators } = await db
    .from('team_members')
    .select('user_id, users(email, name, email_notifications_enabled)')
    .eq('team_id', vision.team_id)
    .eq('team_role', 'facilitator')

  const appBaseUrl = Deno.env.get('APP_BASE_URL') ?? 'http://localhost:5173'
  const ctaUrl = `${appBaseUrl}/teams/${vision.team_id}/vision`
  const teamName = team?.name ?? 'your team'

  type Facilitator = { user_id: string; users: { email: string; name: string; email_notifications_enabled: boolean } | null }
  const recipients = ((facilitators ?? []) as unknown as Facilitator[]).filter(
    (m): m is Facilitator & { users: NonNullable<Facilitator['users']> } =>
      m.user_id !== callerId && !!m.users?.email && m.users.email_notifications_enabled
  )

  const results = await Promise.allSettled(
    recipients.map((m) =>
      sendEmail({
        to: m.users.email,
        subject: `${envSubjectPrefix()}Someone asked for changes to ${teamName}'s vision`,
        html: renderEmail({
          appBaseUrl,
          preheader: `A teammate asked for changes to ${teamName}'s vision.`,
          heading: 'Someone asked for changes to the vision',
          bodyHtml: `<p style="margin:0;">A teammate asked for changes to ${teamName}'s vision while it's out for commitment. Open it to read what they asked, then edit the vision and send it out again.</p>`,
          ctaLabel: 'Read the request',
          ctaUrl,
        }),
      })
    )
  )
  const sent = results.filter((r) => r.status === 'fulfilled').length
  const failed = results.length - sent
  if (failed > 0) console.error(`vision change request email: ${failed} of ${results.length} sends failed`)

  return json({ ok: failed === 0, sent, attempted: recipients.length })
})
