// Sends an ops alert email on behalf of the pg_cron watchdog (see migration
// 20261120120000_cron_heartbeats_and_watchdog.sql), which can notice that a
// scheduled job never completed but can't send email itself. Same CRON_SECRET
// gate as the other cron-triggered functions: no caller JWT exists for a cron
// request, and an open endpoint that sends email would be an abuse surface.
// Recipients come from the ALERT_EMAIL secret, never from the request.

import { sendOpsAlert } from '../_shared/alerts.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json' } })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const cronSecret = Deno.env.get('CRON_SECRET')
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'unauthorized' }, 401)

  let body: { job?: unknown; summary?: unknown; details?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid request' }, 400)
  }
  if (typeof body.job !== 'string' || typeof body.summary !== 'string' || !body.job || !body.summary) {
    return json({ error: 'job and summary are required' }, 400)
  }

  const sent = await sendOpsAlert({
    job: body.job.slice(0, 100),
    summary: body.summary.slice(0, 300),
    details: typeof body.details === 'string' ? body.details : undefined,
  })
  return json({ ok: sent, sent }, sent ? 200 : 502)
})
