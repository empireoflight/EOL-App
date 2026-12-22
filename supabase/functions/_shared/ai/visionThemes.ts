// The rules behind the Themes view: how sections are chosen and how "3 of 5"
// is counted. The model groups answers into themes and points at who said what;
// everything that becomes a number or a quote on screen is checked here. Pure
// TypeScript (no Deno APIs) so it can be unit tested from src/lib.
//
// The result is visible to the whole team, so it never carries a name, a user
// id, or anything that ties two quotes to the same person.

export const FIXED_SECTIONS = [
  'What we do',
  'Who we serve',
  'What makes us different',
  "Where we're focusing",
  'Goals',
  "What we're not",
] as const

export type SectionSet = 'fixed' | 'custom'

export type ThemeDraft = {
  sectionSet: SectionSet
  sections: {
    title: string
    themes: {
      label: string
      onCanvas: boolean
      split: boolean
      mentions: { participant: number; quote: string; sensitive: boolean }[]
    }[]
  }[]
}

export type VisionThemes = {
  sectionSet: SectionSet
  participantCount: number
  generatedAt: string
  sections: { title: string; themes: { label: string; count: number; quotes: string[]; onCanvas: boolean; split: boolean }[] }[]
}

// Fisher-Yates. Participants are shuffled before the model sees them and quotes
// are shuffled again afterwards, so position never identifies anyone.
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

// Case, curly punctuation, runs of space and the punctuation around a quote
// are all things a model changes when it copies.
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'.,;:!?()…-]+|[\s"'.,;:!?()…-]+$/g, '')
}

function fixedTitle(title: string): string | undefined {
  const wanted = normalize(title)
  return FIXED_SECTIONS.find((s) => normalize(s) === wanted)
}

// Answers too short to carry an idea ("no", "not sure yet").
const MIN_ANSWER_LENGTH = 15

// The model sometimes leaves a whole idea out, which is the one failure people
// can't see. So the code looks: every answer that no theme quotes, for the
// caller to send back.
export function uncitedAnswers(draft: ThemeDraft, answers: Record<string, string>[]): { participant: number; answer: string }[] {
  const quotes = new Map<number, string[]>()
  for (const section of draft.sections ?? []) {
    for (const theme of section.themes ?? []) {
      for (const mention of theme.mentions ?? []) {
        const needle = normalize(mention.quote ?? '')
        if (needle) quotes.set(mention.participant, [...(quotes.get(mention.participant) ?? []), needle])
      }
    }
  }
  return answers.flatMap((entry, i) =>
    Object.values(entry)
      .filter((answer) => normalize(answer).length >= MIN_ANSWER_LENGTH && !(quotes.get(i + 1) ?? []).some((q) => normalize(answer).includes(q)))
      .map((answer) => ({ participant: i + 1, answer }))
  )
}

// Turns the model's draft into what gets saved. `answers[i]` is what
// "Participant i+1" wrote. A mention only counts if the quote is really in that
// person's answers. Throws when the draft breaks the section rules or nothing
// in it can be verified, so the caller can ask again.
export function buildThemes(
  draft: ThemeDraft,
  input: { answers: Record<string, string>[]; customOnly: boolean; now?: Date; random?: () => number }
): VisionThemes {
  if (input.customOnly && draft.sectionSet !== 'custom') throw new Error('this group uses its own section names')

  const haystacks = input.answers.map((a) => Object.values(a).map(normalize))
  const sections = new Map<string, VisionThemes['sections'][number]['themes']>()

  for (const section of draft.sections ?? []) {
    let title = section.title?.trim()
    if (!title) continue
    if (draft.sectionSet === 'fixed') {
      const canonical = fixedTitle(title)
      if (!canonical) throw new Error('a fixed-section draft used another section name')
      title = canonical
    }

    for (const theme of section.themes ?? []) {
      const label = theme.label?.trim()
      if (!label) continue
      const byParticipant = new Map<number, { quote: string; sensitive: boolean }>()
      for (const mention of theme.mentions ?? []) {
        const needle = normalize(mention.quote ?? '')
        if (!needle || !haystacks[mention.participant - 1]?.some((answer) => answer.includes(needle))) continue
        const previous = byParticipant.get(mention.participant)
        // Sensitive wins: one flagged mention keeps that person's words off screen.
        if (!previous) byParticipant.set(mention.participant, { quote: mention.quote.trim(), sensitive: mention.sensitive })
        else if (mention.sensitive) previous.sensitive = true
      }
      if (byParticipant.size === 0) continue

      const quotes = shuffled(
        [...byParticipant.values()].filter((m) => !m.sensitive).map((m) => m.quote),
        input.random
      )
      const themes = sections.get(title) ?? []
      themes.push({ label, count: byParticipant.size, quotes, onCanvas: theme.onCanvas, split: theme.split })
      sections.set(title, themes)
    }
  }

  if (sections.size === 0) throw new Error('no theme could be checked against the answers')

  const order = (title: string) => (draft.sectionSet === 'fixed' ? FIXED_SECTIONS.indexOf(title as (typeof FIXED_SECTIONS)[number]) : 0)

  return {
    sectionSet: draft.sectionSet,
    participantCount: input.answers.length,
    generatedAt: (input.now ?? new Date()).toISOString(),
    sections: [...sections]
      .sort(([a], [b]) => order(a) - order(b))
      .map(([title, themes]) => ({ title, themes: [...themes].sort((a, b) => b.count - a.count) })),
  }
}

// The part of the prompt that says which sections to use. `previous` is the
// last set of themes this vision (or the version before it) had, so names stay
// put between rebuilds and versions and people can compare.
export function sectionInstructions(input: { customOnly: boolean; previous?: { sectionSet: SectionSet; sections: { title: string }[] } | null }): string {
  const fixed = FIXED_SECTIONS.map((s) => `"${s}"`).join(', ')
  const rules = input.customOnly
    ? `This group is a cohort: people on their own journeys alongside each other. Set sectionSet to ` +
      `"custom" and name 3 to 6 sections of your own that fit what these answers are about, in plain ` +
      `words of 2 to 5 words each.`
    : `Choose one of two ways to section the themes. If the answers are about something this group is ` +
      `building or doing together for others, set sectionSet to "fixed" and use these section titles ` +
      `exactly, leaving out any with nothing in it: ${fixed}. If the answers are mostly about people's ` +
      `own lives or experiences, set sectionSet to "custom" and name 3 to 6 sections of your own in ` +
      `plain words of 2 to 5 words each. Never mix the two.`

  const previous = input.previous
  if (previous?.sectionSet !== 'custom' || previous.sections.length === 0) return rules
  return (
    `${rules}\nLast time the custom sections were: ${previous.sections.map((s) => `"${s.title}"`).join(', ')}. ` +
    `If you use custom sections, keep those titles where they still fit.`
  )
}
