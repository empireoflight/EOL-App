// Prompt text for refreshing a vision: when a team starts a new version, the
// AI sees the vision they have now next to everyone's new answers, so the new
// canvas builds on it instead of starting from nothing. Pure TypeScript (no
// Deno APIs) so it can be unit tested from src/lib like anthropic.ts. The
// current vision is the team's own tier-4 artifact; nothing private goes in.

export type CurrentVision = {
  version: number
  nodes: { kind: string; text: string }[]
}

const SECTIONS: { kind: string; heading: string }[] = [
  { kind: 'north_star', heading: 'North star' },
  { kind: 'pillar', heading: 'Pillars' },
  { kind: 'practice', heading: 'Practices' },
  { kind: 'signal', heading: 'Signals' },
]

// The block that shows the model the current vision. Empty kinds are left out;
// nothing at all when there is no current vision (a first vision).
export function describeCurrentVision(current: CurrentVision | undefined): string {
  if (!current) return ''
  const lines = SECTIONS.flatMap(({ kind, heading }) => {
    const texts = current.nodes.filter((n) => n.kind === kind && n.text?.trim()).map((n) => n.text.trim())
    if (texts.length === 0) return []
    return kind === 'north_star' ? [`${heading}: ${texts[0]}`] : [`${heading}:`, ...texts.map((t) => `- ${t}`)]
  })
  if (lines.length === 0) return ''
  return `The team's current vision (version ${current.version}). The answers above are a refresh of it:\n${lines.join('\n')}`
}

// Added to the layout prompt when there is a current vision.
export const LAYOUT_REFRESH_INSTRUCTIONS =
  `This is a refresh of the current vision, not a new one. Build on it: keep what the new answers still ` +
  `support, in the current wording where it still fits; change what the answers say has shifted or no ` +
  `longer fits; add what the answers show is now missing. Don't add anything nobody said, and don't ` +
  `change a line without a reason you can find in the answers.`

// Added to the alignment guide prompt when there is a current vision.
export const GUIDE_REFRESH_INSTRUCTIONS =
  `Where it helps, also say where the answers hold to the current vision and where they have moved away ` +
  `from it. Name the idea, never a person.`
