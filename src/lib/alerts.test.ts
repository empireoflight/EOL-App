import { describe, expect, it } from 'vitest'
import { buildAlertEmail, redactEmails } from '../../supabase/functions/_shared/alertText'

describe('redactEmails', () => {
  it('strips email addresses from error text', () => {
    expect(redactEmails('Resend rejected jane.doe+test@example.co.uk: invalid address')).toBe('Resend rejected [email]: invalid address')
  })

  it('leaves text without addresses alone', () => {
    expect(redactEmails("column teams.reminders_enabled does not exist")).toBe('column teams.reminders_enabled does not exist')
  })
})

describe('buildAlertEmail', () => {
  it('puts the job and what happened in the subject, with the environment prefix', () => {
    const { subject } = buildAlertEmail({ job: 'friday-vibe-check-reminder', summary: "couldn't load the teams" }, '[Staging] ')
    expect(subject).toBe("[Staging] [Alert] friday-vibe-check-reminder: couldn't load the teams")
  })

  it('never carries an email address, in the subject or the body', () => {
    const { subject, html } = buildAlertEmail(
      { job: 'due-date-reminder', summary: 'send to a@b.com failed', details: 'Resend error for c@d.org (422)' },
      ''
    )
    expect(subject + html).not.toMatch(/@[a-z]+\./i)
    expect(html).toContain('[email]')
  })

  it('escapes html in details and caps their length', () => {
    const { html } = buildAlertEmail({ job: 'j', summary: 's', details: '<script>x</script>' + 'a'.repeat(10000) }, '')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
    expect(html.length).toBeLessThan(6000)
  })
})
