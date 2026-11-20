// Failure alerts for the scheduled (cron-triggered) functions. Nobody is
// watching those runs, so a failure used to be invisible until someone noticed
// the emails hadn't arrived. Two pieces:
//
//   - sendOpsAlert: emails whoever is listed in the ALERT_EMAIL secret
//     (comma-separated for more than one person) when a run errors or some
//     sends fail.
//   - recordHeartbeat: each run writes a row to cron_heartbeats when it
//     finishes. A separate pg_cron watchdog (see the cron_heartbeats
//     migration) raises an alert through the send-ops-alert function when a
//     job has no successful row, which also covers the cases the function can't
//     report on itself: cron never firing, a 401, a missing deploy.
//
// Alerts never include recipient addresses or anything a person wrote: error
// text is passed through redactEmails, and callers pass counts and our own
// error messages only. Nothing here ever throws, so an alerting problem can't
// break the job it's watching. Runs ONLY in Edge Functions (Deno).

import { sendEmail, envSubjectPrefix } from './email/resend.ts'
import { buildAlertEmail, redactEmails, type AlertInput } from './alertText.ts'

export type { AlertInput }

export async function sendOpsAlert(input: AlertInput): Promise<boolean> {
  const recipients = (Deno.env.get('ALERT_EMAIL') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (recipients.length === 0) {
    console.error(`ALERT_EMAIL is not set, so this alert was not sent: ${input.job}: ${redactEmails(input.summary)}`)
    return false
  }

  const { subject, html } = buildAlertEmail(input, envSubjectPrefix())
  let delivered = false
  for (const to of recipients) {
    try {
      await sendEmail({ to, subject, html })
      delivered = true
    } catch (err) {
      console.error(`could not send the ops alert email (${err instanceof Error ? redactEmails(err.message) : 'unknown error'})`)
    }
  }
  return delivered
}

// The slice of the Supabase client this needs, so this file doesn't depend on
// the client package.
type HeartbeatDb = {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>
  }
}

// `ok` means the run got to the end without a fatal error. Partial send
// failures are alerted separately and still count as a completed run.
export async function recordHeartbeat(db: HeartbeatDb, job: string, ok: boolean, detail: string): Promise<void> {
  try {
    const { error } = await db.from('cron_heartbeats').insert({ job, ok, detail: redactEmails(detail).slice(0, 500) })
    if (error) console.error(`could not record a heartbeat for ${job}: ${error.message}`)
  } catch (err) {
    console.error(`could not record a heartbeat for ${job}: ${err instanceof Error ? err.message : String(err)}`)
  }
}
