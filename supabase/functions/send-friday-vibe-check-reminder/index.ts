// Scheduled Friday-morning nudge to complete the weekly vibe check —
// triggered by pg_cron via pg_net (migration 20260818060000), not by any
// client action. No caller JWT exists for a cron-triggered request, so the
// shared CRON_SECRET header is the only gate here; this is the one
// function in this codebase that fans out to potentially every team
// member across every team, so an unauthenticated version of it would be
// a real spam-abuse surface.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { sendEmailBatch, envSubjectPrefix, type SendEmailInput } from '../_shared/email/resend.ts'
import { renderEmail } from '../_shared/email/template.ts'
import { recordHeartbeat, sendOpsAlert } from '../_shared/alerts.ts'

const JOB = 'friday-vibe-check-reminder'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}

// Mirrors src/lib/week.ts's getWeekStart() — edge functions can't import
// from src/, so this stays in sync by hand. Monday-anchored, UTC.
function getWeekStart(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setUTCDate(d.getUTCDate() + diff)
  return d.toISOString().slice(0, 10)
}

const makeDb = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

async function run(db: ReturnType<typeof makeDb>): Promise<Response> {
  const appBaseUrl = Deno.env.get('APP_BASE_URL') ?? 'http://localhost:5173'
  const weekOf = getWeekStart()

  // Teams a facilitator has switched reminders off for (Team settings) are
  // left out entirely. If this query itself fails (e.g. the column's migration
  // hasn't been applied to this project yet), fail loudly rather than looking
  // like "no teams to remind" and silently sending nothing.
  const { data: teams, error: teamsError } = await db.from('teams').select('id, name').eq('reminders_enabled', true)
  if (teamsError) {
    console.error(`vibe check reminder couldn't load teams: ${teamsError.message}`)
    await recordHeartbeat(db, JOB, false, `couldn't load teams: ${teamsError.message}`)
    await sendOpsAlert({ job: JOB, summary: "couldn't load the teams, so no reminders were sent", details: teamsError.message })
    return new Response(JSON.stringify({ error: 'could not load teams' }), {
      status: 500,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }
  if (!teams?.length) {
    await recordHeartbeat(db, JOB, true, 'no teams have reminders switched on')
    return new Response(JSON.stringify({ ok: true, sent: 0 }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }

  // Collected across every team and sent in one pass at the end: a person on
  // many teams gets one email per team, and sending those one request at a
  // time tripped Resend's rate limit and silently dropped some of them.
  const outbox: SendEmailInput[] = []
  for (const team of teams) {
    // A team that hasn't sent a vision for commitment yet doesn't have
    // anything for the pulse to actually measure against — the vibe check
    // exists to notice how the team's doing relative to what it committed
    // to, so nudging before that commitment even happened is premature.
    // `neq('status', 'draft')` covers both pending_commitment and
    // committed, and stays true even if a committed vision is later
    // revised back to draft — the team already reached commitment once.
    const { data: sentVisions } = await db.from('visions').select('id').eq('team_id', team.id).neq('status', 'draft').limit(1)
    if (!sentVisions?.length) continue

    const { data: members } = await db
      .from('team_members')
      .select('user_id, users(email, name, email_notifications_enabled)')
      .eq('team_id', team.id)
    if (!members?.length) continue

    const { data: alreadySubmitted } = await db
      .from('pulse_vibe_scores')
      .select('user_id')
      .eq('team_id', team.id)
      .eq('week_of', weekOf)
    const submittedIds = new Set((alreadySubmitted ?? []).map((r) => r.user_id))

    const pending = members.filter(
      (m): m is typeof m & { users: { email: string; name: string; email_notifications_enabled: boolean } } =>
        !!m.users?.email && !submittedIds.has(m.user_id) && m.users.email_notifications_enabled
    )

    const ctaUrl = `${appBaseUrl}/teams/${team.id}/pulse`
    for (const m of pending) {
      outbox.push({
        to: m.users.email,
        subject: `${envSubjectPrefix()}Quick vibe check for ${team.name}`,
        html: renderEmail({
          appBaseUrl,
          preheader: `A minute or two to say how this week went on ${team.name}.`,
          heading: 'How was your week?',
          bodyHtml: `<p style="margin:0;">Take a minute to share how this week went on <strong style="color:#271d17;">${team.name}</strong>: what gave you energy, what drained it, and how you're doing overall.</p>`,
          ctaLabel: 'Do the vibe check',
          ctaUrl,
        }),
      })
    }
  }

  const { sent, failed } = await sendEmailBatch(outbox)
  for (const f of failed) console.error(`vibe check email to ${f.to} failed: ${f.error}`)
  if (failed.length > 0) {
    await sendOpsAlert({
      job: JOB,
      summary: `${failed.length} of ${sent + failed.length} reminder emails failed to send`,
      details: [...new Set(failed.map((f) => f.error))].slice(0, 5).join('\n'),
    })
  }
  await recordHeartbeat(db, JOB, true, `sent ${sent}, failed ${failed.length}, week of ${weekOf}`)

  return new Response(JSON.stringify({ ok: true, sent, failed: failed.length, weekOf }), {
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const cronSecret = Deno.env.get('CRON_SECRET')
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }

  const db = makeDb()
  try {
    return await run(db)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`vibe check reminder crashed: ${message}`)
    await recordHeartbeat(db, JOB, false, `crashed: ${message}`)
    await sendOpsAlert({ job: JOB, summary: 'crashed, so reminders may not have been sent', details: message })
    return new Response(JSON.stringify({ error: 'reminder run failed' }), {
      status: 500,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  }
})
