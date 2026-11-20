// The wording and redaction for ops alert emails (see alerts.ts). Kept free of
// Deno APIs so it can be unit tested from the frontend test suite, the same way
// voice.ts is.

export type AlertInput = { job: string; summary: string; details?: string }

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const MAX_DETAILS_CHARS = 4000

export function redactEmails(text: string): string {
  return text.replace(EMAIL_PATTERN, '[email]')
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Pure, so the wording and redaction can be tested without sending anything.
export function buildAlertEmail(input: AlertInput, subjectPrefix: string): { subject: string; html: string } {
  const summary = redactEmails(input.summary)
  const details = input.details ? redactEmails(input.details).slice(0, MAX_DETAILS_CHARS) : ''
  const subject = `${subjectPrefix}[Alert] ${input.job}: ${summary}`
  const html =
    `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#271d17;">` +
    `<p style="margin:0 0 8px 0;"><strong>${escapeHtml(input.job)}</strong>: ${escapeHtml(summary)}</p>` +
    (details ? `<pre style="margin:0 0 8px 0;white-space:pre-wrap;font-size:12.5px;">${escapeHtml(details)}</pre>` : '') +
    `<p style="margin:0;color:#6b5d52;">Check the function's logs in the Supabase dashboard (Edge Functions, then the function name, then Logs).</p>` +
    `</div>`
  return { subject, html }
}
