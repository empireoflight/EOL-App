import { describe, expect, it } from 'vitest'
import { buildThemes, FIXED_SECTIONS, sectionInstructions, uncitedAnswers, type ThemeDraft } from '../../supabase/functions/_shared/ai/visionThemes'

const answers = [
  { building: 'A place where   small businesses learn AI. It’s education, never selling.' },
  { building: 'Vendor neutral help for small businesses.' },
  { building: 'My mom has health trouble, so I want calm evenings.' },
]

const mention = (participant: number, quote: string, sensitive = false) => ({ participant, quote, sensitive })
const theme = (label: string, mentions: ReturnType<typeof mention>[]) => ({ label, onCanvas: true, split: false, mentions })

const draft = (sections: ThemeDraft['sections'], sectionSet: ThemeDraft['sectionSet'] = 'fixed'): ThemeDraft => ({ sectionSet, sections })

const build = (d: ThemeDraft, customOnly = false) => buildThemes(d, { answers, customOnly, now: new Date('2026-12-22T12:00:00Z'), random: () => 0.5 })

describe('buildThemes', () => {
  it('counts people whose words are really in their answers', () => {
    const result = build(
      draft([
        {
          title: 'Who we serve',
          themes: [
            theme('Small businesses', [
              mention(1, '“small businesses learn AI”.'),
              mention(2, 'for small businesses'),
              mention(3, 'small businesses'), // participant 3 never said it
              mention(9, 'small businesses'), // nobody is participant 9
            ]),
          ],
        },
      ])
    )
    expect(result.sections[0].themes[0].count).toBe(2)
    expect(result.participantCount).toBe(3)
    expect(result.generatedAt).toBe('2026-12-22T12:00:00.000Z')
  })

  it('ignores case, curly apostrophes and spacing, and counts a person once', () => {
    const result = build(
      draft([{ title: 'what we do', themes: [theme('Education', [mention(1, "it's EDUCATION"), mention(1, 'place where small')])] }])
    )
    expect(result.sections[0].title).toBe('What we do')
    expect(result.sections[0].themes[0]).toMatchObject({ count: 1, quotes: ["it's EDUCATION"] })
  })

  it('counts a sensitive mention without keeping the words', () => {
    const result = build(
      draft([
        {
          title: 'Goals',
          themes: [theme('Calm', [mention(3, 'My mom has health trouble'), mention(3, 'calm evenings', true), mention(2, 'Vendor neutral help')])],
        },
      ])
    )
    expect(result.sections[0].themes[0].count).toBe(2)
    expect(result.sections[0].themes[0].quotes).toEqual(['Vendor neutral help'])
    expect(JSON.stringify(result)).not.toContain('mom')
  })

  it('keeps no participant numbers', () => {
    const result = build(draft([{ title: 'Goals', themes: [theme('Calm', [mention(3, 'calm evenings')])] }]))
    expect(JSON.stringify(result)).not.toContain('participant"')
  })

  it('drops themes and sections with nothing checkable, and orders by section and count', () => {
    const result = build(
      draft([
        { title: 'Goals', themes: [theme('Calm', [mention(3, 'calm evenings')])] },
        { title: "What we're not", themes: [theme('Made up', [mention(1, 'nobody wrote this')])] },
        {
          title: 'What we do',
          themes: [theme('One', [mention(1, 'education')]), theme('Two', [mention(1, 'small businesses'), mention(2, 'small businesses')])],
        },
      ])
    )
    expect(result.sections.map((s) => s.title)).toEqual(['What we do', 'Goals'])
    expect(result.sections[0].themes.map((t) => t.label)).toEqual(['Two', 'One'])
  })

  it('rejects a draft with nothing that checks out', () => {
    expect(() => build(draft([{ title: 'Goals', themes: [theme('Made up', [mention(1, 'nope')])] }]))).toThrow()
  })

  it('rejects a mix of fixed and invented section names', () => {
    expect(() => build(draft([{ title: 'Family', themes: [theme('Calm', [mention(3, 'calm evenings')])] }]))).toThrow()
  })

  it('holds a cohort to its own section names', () => {
    const own = [{ title: 'Family', themes: [theme('Calm', [mention(3, 'calm evenings')])] }]
    expect(build(draft(own, 'custom'), true).sections[0].title).toBe('Family')
    expect(() => build(draft([{ title: 'Goals', themes: own[0].themes }]), true)).toThrow()
  })
})

describe('uncitedAnswers', () => {
  it('lists answers no theme quotes, and skips throwaway ones', () => {
    const d = draft([{ title: 'Goals', themes: [theme('Calm', [mention(3, 'calm evenings', true), mention(1, 'calm evenings')])] }])
    const missed = uncitedAnswers(d, [...answers, { building: 'no' }])
    // Participant 3 is quoted (sensitive or not). 1 only has a quote they never wrote.
    expect(missed.map((m) => m.participant)).toEqual([1, 2])
  })
})

describe('sectionInstructions', () => {
  it('offers the fixed set to a team and not to a cohort', () => {
    expect(sectionInstructions({ customOnly: false })).toContain(FIXED_SECTIONS[2])
    expect(sectionInstructions({ customOnly: true })).not.toContain(FIXED_SECTIONS[2])
  })

  it('carries earlier custom titles forward', () => {
    const previous = { sectionSet: 'custom' as const, sections: [{ title: 'Family both ways' }] }
    expect(sectionInstructions({ customOnly: true, previous })).toContain('"Family both ways"')
  })
})
