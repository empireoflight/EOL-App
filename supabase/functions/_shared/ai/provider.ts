// AI provider abstraction (spec §15).
//
// Every AI call in Empire of Light goes through this module — never the
// Anthropic API directly from application code. This is what keeps a future
// backend swap (a fine-tuned classifier, a self-hosted model) a change
// inside one function instead of a search-and-replace across the codebase.
//
// This file runs ONLY in Edge Functions (Deno). It reads ANTHROPIC_API_KEY
// from the server-side environment and must never be imported from `src/` —
// bundling it into the Vite client would ship the key to the browser.

import { GUIDE_VOICE_RULES, VISION_VOICE_RULES, findAiSpeak } from './voice.ts'
import { requestText, type AnthropicCallOptions } from './anthropic.ts'
import { describeCurrentVision, GUIDE_REFRESH_INSTRUCTIONS, LAYOUT_REFRESH_INSTRUCTIONS, type CurrentVision } from './visionContext.ts'
import { normalizePersonalGuide, PERSONAL_GUIDE_STEPS, type PersonalDiscussionGuide } from './personalGuide.ts'

// Per spec §4: Sonnet for synthesis/vision-layout (reasoning + output quality
// matter), a smaller/faster model for high-volume, low-reasoning tagging.
// Centralized here so a model swap is a one-line change.
const MODELS = {
  synthesis: 'claude-sonnet-5',
  classification: 'claude-haiku-4-5-20251001',
  visionLayout: 'claude-sonnet-5',
} as const

function callAnthropic(options: AnthropicCallOptions): Promise<string> {
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not set in this Edge Function environment')
  }
  return requestText(apiKey, options)
}

function parseJsonResponse<T>(raw: string): T {
  // Models sometimes wrap JSON in a fenced code block despite instructions;
  // strip that before parsing rather than making every caller handle it.
  const stripped = raw.trim().replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '')
  return JSON.parse(stripped) as T
}

// A prompt-only "respond as JSON" instruction occasionally produces output
// that fails to parse — an unescaped quote/newline inside a synthesized
// string is the usual culprit (seen in production: "Expected ',' or '}'
// after property value in JSON"). Retrying the full round-trip is far more
// effective than retrying the parse alone, since the malformed output came
// from that specific generation and a fresh one is very unlikely to repeat
// the same mistake. Every JSON-producing call in this file goes through
// this instead of calling callAnthropic + parseJsonResponse directly.
async function callAnthropicForJson<T>(options: AnthropicCallOptions, retries = 2): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    const raw = await callAnthropic(options)
    try {
      return parseJsonResponse<T>(raw)
    } catch (err) {
      lastError = err
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(`AI response was not valid JSON after ${retries + 1} attempts: ${message}`)
}

const FRAMEWORK_SYSTEM_PROMPT = `You write for Empire of Light, a team collaboration tool built around the
Vision -> Do -> Friction -> Evolve adaptive cycle, where Vision is the team's
shared anchor and every other stage should visibly connect back to it.
Friction is treated as information, not failure. Tone: warm, direct,
non-clinical, never corporate or saccharine. You only ever see content the
team or an individual has explicitly chosen to share at this tier — never
raw private material.`

// ------------------------------------------------------------
// synthesizeRollup — weekly pulse synthesis for the Evolve stage. Reads
// only tier-2 free-text notes already gated at n>=3 distinct contributors
// per direction (enforced by the caller, aggregate-weekly-pulse, before
// this function is ever reached) plus tier-3 vibe aggregate and already-
// paraphrased output from prior weeks — never raw, ungated tier-1/2
// content.
//
// PRODUCT-SAFETY RULES baked into the prompt below, not just style
// preference — these are the pulse redesign's actual privacy guarantees,
// enforced by instructing the model, since there's no code-level way to
// stop an LLM from quoting verbatim or naming names once given the text:
//   - paraphrase themes, never quote a response verbatim
//   - never attribute to an individual ("one person is frustrated with…"
//     is forbidden; "several responses mention…" is the required form)
//   - notice, don't diagnose — trendInsight is an invitation to explore,
//     never a verdict ("your team has a collaboration problem" is
//     disallowed phrasing)
// ------------------------------------------------------------
export type TeamSignalInput = {
  source: string
  signalType: string
  value: unknown
  contributorCount: number
}

export type RollupResult = {
  pattern: string
  gaveThemes: string[]
  drainedThemes: string[]
  visionInsight: string | null
  trendInsight: string | null
}

export async function synthesizeRollup(input: {
  teamName: string
  periodLabel: string
  vibeAvg: number | null
  // Only non-empty when that direction's distinct-contributor count
  // already cleared n>=3 — gated per-direction by the caller, same
  // precedent the category system this replaces already established.
  gaveTexts: string[]
  drainedTexts: string[]
  visionContext?: { northStar: string; pillars: string[] }
  // Already-paraphrased output from up to 3 prior weeks — safe to reuse
  // since it's tier-3 output, not raw responses.
  priorPatterns?: { periodLabel: string; pattern: string }[]
  // Computed numerically by the caller from stored vibe_avg values — the
  // model narrates a trend that's already established, it never invents one.
  vibeTrend?: 'declining' | 'improving'
  // Counted numerically by the caller (aggregate-weekly-pulse) from
  // already-team-visible tier-4 data (completed experiments, closed/
  // discussed friction sessions) — facts to work into "pattern", not
  // something the model infers.
  completedTaskCount?: number
  frictionProcessedCount?: number
  // Outcome notes from friction sessions closed this period — already
  // tier-4, team-visible resolutions the initiator wrote themselves, not
  // raw private content. Gives "pattern" something concrete to point to
  // beyond a bare count.
  frictionOutcomes?: string[]
}): Promise<RollupResult> {
  return callAnthropicForJson<RollupResult>({
    model: MODELS.synthesis,
    system: FRAMEWORK_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content:
          `Team: ${input.teamName}\nPeriod: ${input.periodLabel}\n` +
          (input.vibeAvg !== null ? `Team energy this period (1-5 scale, tier-3 aggregate): ${input.vibeAvg.toFixed(1)}\n` : '') +
          (input.gaveTexts.length
            ? `\nWhat gave people energy this period (tier-2, unattributed, n>=3 contributors):\n` + JSON.stringify(input.gaveTexts, null, 2)
            : '') +
          (input.drainedTexts.length
            ? `\nWhat drained people's energy this period (tier-2, unattributed, n>=3 contributors):\n` + JSON.stringify(input.drainedTexts, null, 2)
            : '') +
          (input.visionContext
            ? `\n\nTeam's committed vision — north star: "${input.visionContext.northStar}". Pillars: ${JSON.stringify(input.visionContext.pillars)}.`
            : '') +
          (input.vibeTrend && input.priorPatterns?.length
            ? `\n\nTeam energy has been numerically ${input.vibeTrend} across the last ${input.priorPatterns.length + 1} periods. ` +
              `Prior periods' already-paraphrased patterns:\n` + JSON.stringify(input.priorPatterns, null, 2)
            : '') +
          (input.completedTaskCount || input.frictionProcessedCount
            ? `\n\nThis period the team also completed ${input.completedTaskCount ?? 0} task(s) and processed ${input.frictionProcessedCount ?? 0} friction session(s) — both tier-4, already team-visible facts, not private data. Worth naming and celebrating in "pattern" when non-zero: completed tasks and processed friction are progress, not something to downplay or treat as failure.`
            : '') +
          (input.frictionOutcomes?.length
            ? `\n\nWhat came out of the friction session(s) settled this period (tier-4, already team-visible — the initiator wrote these themselves):\n` + JSON.stringify(input.frictionOutcomes, null, 2)
            : '') +
          `\n\nProduce:\n` +
          `- "pattern": a short paragraph (2-3 sentences) naming what's actually happening this period. Paraphrase and synthesize, never quote a response verbatim. Never attribute a theme to one person ("one person is frustrated with…") — use "several responses mention…" or similar. If task/friction counts were given above and are non-zero, weave them in as things worth celebrating. If friction outcomes were given, name what actually got resolved, not just that something was "processed."\n` +
          `- "gaveThemes": 2-4 short paraphrased theme bullets from what gave energy (omit if no gave texts were provided).\n` +
          `- "drainedThemes": 2-4 short paraphrased theme bullets from what drained energy (omit if no drained texts were provided).\n` +
          `- "visionInsight": one sentence tying this period's signals back to the team's vision — alignment or tension worth naming — or null if no vision context was given.\n` +
          `- "trendInsight": ONLY if a numeric trend was given above, one sentence noticing the trend plus recurring themes, phrased as something worth exploring, never a diagnosis — e.g. "Energy has been trending down for three weeks. The recurring themes are unclear decisions and increasing meeting load." NEVER phrase this as a verdict like "your team has a collaboration problem." Otherwise null.\n\n` +
          `Respond as JSON: {"pattern": string, "gaveThemes": string[], "drainedThemes": string[], "visionInsight": string|null, "trendInsight": string|null}. No other text.`,
      },
    ],
  })
}

// ------------------------------------------------------------
// classifyFriction — high-volume, low-reasoning tagging of friction/sentiment.
// Operates only on content the participant has already chosen to share
// (Phase 2 authored answers) — never Phase 1 ephemeral content (spec §16).
// ------------------------------------------------------------
export type ClassificationResult = {
  theme: string
  sentiment: 'positive' | 'neutral' | 'negative'
  confidence: number
}

export async function classifyFriction(input: { text: string }): Promise<ClassificationResult> {
  return callAnthropicForJson<ClassificationResult>({
    model: MODELS.classification,
    system: FRAMEWORK_SYSTEM_PROMPT,
    maxTokens: 256,
    messages: [
      {
        role: 'user',
        content:
          `Classify this shared friction-session text.\n\n"${input.text}"\n\n` +
          `Respond as JSON: {"theme": string, "sentiment": "positive"|"neutral"|"negative", "confidence": number between 0 and 1}. No other text.`,
      },
    ],
  })
}

// ------------------------------------------------------------
// generateVisionLayout — structured JSON layout for the vision canvas (§5).
// Nodes/edges only, never prose meant to be read verbatim without editing —
// the whole point is a team co-edits this on the canvas afterward.
// ------------------------------------------------------------
export type VisionNode = {
  id: string
  kind: 'north_star' | 'pillar' | 'practice' | 'signal'
  text: string
  x: number
  y: number
}

export type VisionEdge = {
  from: string
  to: string
}

export type VisionLayout = {
  nodes: VisionNode[]
  edges: VisionEdge[]
}

const stringList = { type: 'array', items: { type: 'string' } }

function objectOf(properties: Record<string, unknown>): Record<string, unknown> {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties }
}

const VISION_LAYOUT_SCHEMA = objectOf({
  nodes: {
    type: 'array',
    items: objectOf({
      id: { type: 'string' },
      kind: { type: 'string', enum: ['north_star', 'pillar', 'practice', 'signal'] },
      text: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
    }),
  },
  edges: { type: 'array', items: objectOf({ from: { type: 'string' }, to: { type: 'string' } }) },
})

const ALIGNMENT_GUIDE_SCHEMA = objectOf({
  alignment: { type: 'string' },
  disconnect: { type: 'string' },
  uniquePerspectives: stringList,
})

const FRICTION_GUIDE_SCHEMA = objectOf({ summary: { type: 'string' }, talkingPoints: stringList })

// Answers are stored keyed by internal question id ("building", or a
// crypto.randomUUID() for a facilitator-added custom question — see
// VisionStartPage.tsx) — neither is meaningful to the model on its own.
// Remap to the actual prompt text before it goes anywhere near a prompt, so
// synthesis reads real questions instead of opaque keys. Falls back to the
// raw id only if a question somehow isn't found (shouldn't happen now that
// every session's framing always carries its resolved question list).
function labelAnswersByQuestion(questions: { id: string; prompt: string }[], participantAnswers: Record<string, string>[]): Record<string, string>[] {
  const promptById = new Map(questions.map((q) => [q.id, q.prompt]))
  return participantAnswers.map((answers) => Object.fromEntries(Object.entries(answers).map(([id, text]) => [promptById.get(id) ?? id, text])))
}

// Generate, then check the draft against the voice rules (see voice.ts). If
// banned constructions slipped through, hand the model its own draft plus the
// exact offending phrases and ask it to fix only those sentences — an edit
// pass is far more reliable than regenerating from scratch, which tends to
// bring the same habits straight back. Up to two edit rounds, keeps whichever
// draft is cleanest, and never fails the job: a failed rewrite just keeps the
// best draft so far.
const MAX_VOICE_REWRITES = 2
// Rewrites are polish. Past this point the draft we have is kept as it is.
const VOICE_REWRITE_CUTOFF_MS = 45_000

type Revision<T> = { draft: T; hits: string[] }

function revisionNote<T>(revision: Revision<T> | undefined): string {
  if (!revision) return ''
  return (
    `\n\nREVISION. Here is your previous draft:\n${JSON.stringify(revision.draft)}\n\n` +
    `It uses phrasing we don't want: ${revision.hits.slice(0, 8).map((h) => `"${h}"`).join('; ')}. ` +
    `Rewrite the sentences that contain these so they say the thing directly, in plain words from the ` +
    `answers. Change as little else as you can, keep the same JSON shape (and the same ids and ` +
    `positions), and don't introduce any other contrast construction ("not X but Y", "X, not Y", ` +
    `"rather than", "instead of", "less X, more Y") or stock phrase. Respond with the complete JSON ` +
    `again. No other text.`
  )
}

async function withVoiceCheck<T>(generate: (revision?: Revision<T>) => Promise<T>, textsOf: (result: T) => string[]): Promise<T> {
  const flagged = (result: T) => [...new Set(textsOf(result).flatMap(findAiSpeak))]
  const started = Date.now()
  let best = await generate()
  let hits = flagged(best)
  const initial = hits.length

  for (let round = 0; round < MAX_VOICE_REWRITES && hits.length > 0; round++) {
    if (Date.now() - started > VOICE_REWRITE_CUTOFF_MS) break
    try {
      const next = await generate({ draft: best, hits })
      const nextHits = flagged(next)
      if (nextHits.length > hits.length) break
      best = next
      hits = nextHits
    } catch (err) {
      console.error(`voice check: rewrite failed, keeping the best draft so far (${err instanceof Error ? err.message : String(err)})`)
      break
    }
  }

  // Counts only: the phrases themselves come from team answers, so they stay
  // out of the logs.
  if (initial > 0) console.log(`voice check: ${initial} flagged phrase(s) in the first draft, ${hits.length} after rewriting`)
  return best
}

export async function generateVisionLayout(input: {
  teamName: string
  // null = the facilitator chose no time horizon; nothing about one is sent.
  horizon: string | null
  questions: { id: string; prompt: string }[]
  // One entry per participant — a team synthesis needs everyone's answers,
  // not one person's, to find the shared north star.
  participantAnswers: Record<string, string>[]
  // Set when the team is refreshing a vision they already have.
  currentVision?: CurrentVision
}): Promise<VisionLayout> {
  const labeledAnswers = labelAnswersByQuestion(input.questions, input.participantAnswers)
  const generate = (revision?: Revision<VisionLayout>) =>
    callAnthropicForJson<VisionLayout>({
      model: MODELS.visionLayout,
      system: FRAMEWORK_SYSTEM_PROMPT,
      schema: VISION_LAYOUT_SCHEMA,
      messages: [
        {
          role: 'user',
          content:
            `Team: ${input.teamName}\n${input.horizon ? `Horizon: ${input.horizon}\n` : ''}\n` +
            `Individual vision-session answers, one entry per participant (tier-1, about to be aggregated), ` +
            `keyed by the question each one answers:\n` +
            JSON.stringify(labeledAnswers, null, 2) +
            (input.currentVision ? `\n\n${describeCurrentVision(input.currentVision)}\n\n${LAYOUT_REFRESH_INSTRUCTIONS}` : '') +
            `\n\n${VISION_VOICE_RULES}\n\n` +
            `Draft a vision layout with four kinds of nodes:\n` +
            `- One "north_star" node: one or two full sentences (a subject and a verb in each), 35 words at ` +
            `most, that this team could say out loud and recognize as theirs. Assemble it from the words and images that came up most, in ` +
            `the team's own phrasing.\n` +
            `- 3-5 "pillar" nodes: names of 2-5 words for what holds the north star up. Take them from the ` +
            `team's own wording wherever you can.\n` +
            `- 2-4 "practice" nodes answering "what does this look like in practice?": one plain sentence ` +
            `each, naming specific things people said they would do or want to see (draw especially on ` +
            `answers about what people are doing differently and what wouldn't be traded away).\n` +
            `- 2-4 "signal" nodes answering "how will we know we're becoming this?": something a person could ` +
            `actually notice or hear someone say (draw especially on answers about what someone would notice ` +
            `walking in, and what's gone that's here today).\n` +
            `Position all nodes in a 900x480 canvas with the north star near the center, pillars around it, ` +
            `and practice/signal nodes further out. ` +
            `Respond as JSON matching {"nodes": [{"id": string, "kind": "north_star"|"pillar"|"practice"|"signal", "text": string, "x": number, "y": number}], ` +
            `"edges": [{"from": string, "to": string}]}. Every pillar node needs an edge to the north star. No other text.` +
            revisionNote(revision),
        },
      ],
    })
  return withVoiceCheck(generate, (layout) => (layout.nodes ?? []).map((n) => n.text))
}

// ------------------------------------------------------------
// generateVisionAlignmentGuide — the "where there's alignment / where
// there's disconnect" panel from the mockup. A separate call from the
// layout itself: the layout is a synthesized artifact, this is analysis
// of the individual inputs that produced it.
// ------------------------------------------------------------
export type VisionAlignmentGuide = {
  alignment: string
  disconnect: string
  // Individual points that don't fit neatly into either bucket above and
  // would otherwise get lost once everything's rolled up into one shared
  // layout — a distinct idea, a specific concern, an angle nobody else
  // raised. Optional/empty when nothing genuinely stands out beyond what
  // alignment/disconnect already cover.
  uniquePerspectives: string[]
}

export async function generateVisionAlignmentGuide(input: {
  teamName: string
  questions: { id: string; prompt: string }[]
  // Deliberately unlabeled by real name — "Participant 1/2/3" — the model
  // doesn't need identity to describe where answers converge or diverge.
  participantAnswers: Record<string, string>[]
  // Set when the team is refreshing a vision they already have.
  currentVision?: CurrentVision
}): Promise<VisionAlignmentGuide> {
  const labeledAnswers = labelAnswersByQuestion(input.questions, input.participantAnswers)
  const labeled = labeledAnswers.map((answers, i) => ({ participant: `Participant ${i + 1}`, answers }))
  const generate = (revision?: Revision<VisionAlignmentGuide>) =>
    callAnthropicForJson<VisionAlignmentGuide>({
      model: MODELS.synthesis,
      system: FRAMEWORK_SYSTEM_PROMPT,
      schema: ALIGNMENT_GUIDE_SCHEMA,
      messages: [
        {
          role: 'user',
          content:
            `Team: ${input.teamName}\n\nIndividual vision-session answers, one entry per participant:\n` +
            JSON.stringify(labeled, null, 2) +
            (input.currentVision ? `\n\n${describeCurrentVision(input.currentVision)}\n\n${GUIDE_REFRESH_INSTRUCTIONS}` : '') +
            `\n\n${VISION_VOICE_RULES}\n\n` +
            `Write two short paragraphs (2-3 sentences each): where the team's answers genuinely converge, ` +
            `and where there's a real disconnect worth naming (different readings of the same idea, tension ` +
            `between priorities, and so on). Be specific. Ground each point in the group's actual words: ` +
            `quote short phrases exactly as written (roughly 3-12 words), set off in curly double quotes ` +
            `(“like this”) so the JSON stays valid, and use loose counts like "several people" or "a few" ` +
            `rather than exact numbers. When a phrase or image shows up in more than one answer, say so.\n\n` +
            `Also pull out 2-4 unique or unexpected individual points worth the team discussing directly: ` +
            `something one person raised that doesn't fit neatly into either the alignment or the ` +
            `disconnect (a distinct idea, a specific concern, an angle nobody else touched on) and would ` +
            `otherwise get lost once everything's rolled into one shared layout. Quote the person's own ` +
            `words where a short phrase carries it. Leave this list empty if nothing genuinely stands out ` +
            `beyond what alignment/disconnect already cover; don't manufacture points to fill it.\n\n` +
            `Two limits on quoting. Never attribute a quote or a point to a specific participant ` +
            `("Participant 2 said..."): describe the point itself, not who raised it. And paraphrase ` +
            `instead of quoting anything that reveals a sensitive personal situation (health, ` +
            `immigration status, money, family conflict) that could point to one person.\n\n` +
            `Respond as JSON: {"alignment": string, "disconnect": string, "uniquePerspectives": string[]}. No other text.` +
            revisionNote(revision),
        },
      ],
    })
  return withVoiceCheck(generate, (guide) => [guide.alignment, guide.disconnect, ...(guide.uniquePerspectives ?? [])].filter((t): t is string => typeof t === 'string'))
}

// ------------------------------------------------------------
// generateFrictionDiscussionGuide — the discussion guide for the meeting a
// friction session's participants schedule once their tier-4 authored
// answers (Q8-10) are revealed to each other. Only ever called on content
// that's already been through the simultaneous-reveal gate — never raw
// tier-0 material. Same "notice, don't diagnose" instruction as the pulse
// trend insight in synthesizeRollup: this surfaces something to explore
// together, it never hands down a verdict ("this team has a trust
// problem" is exactly the phrasing this must avoid).
// ------------------------------------------------------------
export type FrictionDiscussionGuide = {
  summary: string
  talkingPoints: string[]
}

export async function generateFrictionDiscussionGuide(input: {
  teamName: string
  topic: string
  // Deliberately unlabeled by real name — "Participant 1/2/3" — same as
  // generateVisionAlignmentGuide, and for the same reason.
  responses: Record<string, string>[]
}): Promise<FrictionDiscussionGuide> {
  const labeled = input.responses.map((answers, i) => ({ participant: `Participant ${i + 1}`, answers }))
  return callAnthropicForJson<FrictionDiscussionGuide>({
    model: MODELS.synthesis,
    system: FRAMEWORK_SYSTEM_PROMPT,
    schema: FRICTION_GUIDE_SCHEMA,
    messages: [
      {
        role: 'user',
        content:
          `Team: ${input.teamName}\nWhat this friction session is about: ${input.topic}\n\n` +
          `Each participant's authored point of view, submitted knowing it would be shared:\n` +
          JSON.stringify(labeled, null, 2) +
          `\n\nWrite a short discussion guide for the meeting these people are about to have. ` +
          `A 2-4 sentence summary of what these responses actually share and where they genuinely ` +
          `differ — specific, not generic — followed by 3-5 concrete talking points phrased as things ` +
          `to explore together in the meeting, never as conclusions or diagnoses. Never quote anyone ` +
          `verbatim and never attribute a specific view to "Participant 2" in the summary or talking ` +
          `points — describe the shared picture, not who said what. Disallowed: verdicts like "this ` +
          `team has a trust problem." Wanted: noticings that open a conversation, like "there's a real ` +
          `question here about who gets to decide, worth naming directly." ` +
          `Respond as JSON: {"summary": string, "talkingPoints": string[]}. No other text.`,
      },
    ],
  })
}

// ------------------------------------------------------------
// generatePersonalDiscussionGuide — a framework for one person to use in a real
// conversation about something that's bothering them. Built from what that
// person chose to write for it (the situation plus their three authored
// answers); their tier-0 grounding answers are never part of this. The five
// steps are fixed in personalGuide.ts, and normalizePersonalGuide guarantees
// them whatever the model returns; the model only fills in the guidance and
// example lines. Same "notice, don't diagnose" stance as the group guide, with
// one more rule: it never asserts what the other person thinks or intends,
// because the person using this guide has only told us their own side.
// ------------------------------------------------------------
export async function generatePersonalDiscussionGuide(input: {
  topic: string
  answers: { needs: string; hopes: string; what_matters: string }
}): Promise<PersonalDiscussionGuide> {
  const generate = async (revision?: Revision<PersonalDiscussionGuide>): Promise<PersonalDiscussionGuide> => {
    const raw = await callAnthropicForJson<unknown>({
      model: MODELS.synthesis,
      system: FRAMEWORK_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content:
            `Someone wants to have a conversation with another person (or a few people) about something ` +
            `that's causing friction, and asked for a guide to it. Here is what they wrote, in their own words.\n\n` +
            `The situation: ${input.topic}\n` +
            `What they desire or need here, and why it matters to them: ${input.answers.needs}\n` +
            `What they hope the conversation creates: ${input.answers.hopes}\n` +
            `What matters most to them going forward: ${input.answers.what_matters}\n\n` +
            `${GUIDE_VOICE_RULES}\n\n` +
            `Write the guide for them to use. The conversation has this fixed shape, and you fill in each part:\n` +
            PERSONAL_GUIDE_STEPS.map((step, i) => `${i + 1}. id "${step.id}": ${step.title}`).join('\n') +
            `\n\nContent for each part:\n` +
            `- "summary": two or three sentences on what this person needs and wants out of the conversation, in their words.\n` +
            `- "opener": one or two sentences they could say to ask for the conversation. It asks, it doesn't announce or blame.\n` +
            `- "share": guidance in one or two sentences, then 3-5 lines they could say, in the first person, drawn from their ` +
            `situation, what they need and why, their hopes, and what matters to them. Lead with their needs, in "I" statements ` +
            `("I need...", "It matters to me that..."), and describe what they experienced. No accusations.\n` +
            `- "reflect_back": guidance, then 2-3 lines for asking the other person to say back what they heard, plus a line for ` +
            `how to respond (what matches, what to add).\n` +
            `- "their_turn": guidance on listening, then 3-4 open, curious questions that invite the other person's view.\n` +
            `- "common_ground": guidance, then 2-3 questions or statements for finding what they both want, drawing on what matters to this person.\n` +
            `- "resolution": guidance, then 2-4 lines for agreeing on one or two concrete next steps and when to check back in.\n\n` +
            `Rules. Notice, don't diagnose: never state or guess what the other person thinks, feels, or intends, because you only ` +
            `have this person's side. Use "I" statements. Refer to the other person as "they" or "them" unless this person used a name, ` +
            `in which case use it as written. If what they wrote sounds like harassment, discrimination, or a safety concern, say in ` +
            `"summary" that a direct conversation may not be the right first step and that getting support from someone appropriate ` +
            `could come first, and keep the rest of the guide gentle.\n\n` +
            `Respond as JSON: {"summary": string, "opener": string, "steps": [{"id": string, "guidance": string, "prompts": string[]}, ...]} ` +
            `with one entry per id above, in that order. No other text.` +
            revisionNote(revision),
        },
      ],
    })
    return normalizePersonalGuide(raw)
  }

  return withVoiceCheck(generate, (guide) => [guide.summary, guide.opener, ...guide.steps.flatMap((s) => [s.guidance, ...s.prompts])].filter(Boolean))
}

// ------------------------------------------------------------
// matchTeamProfiles — ranks everyone else on a team by how complementary
// they are to one viewer, for the Team page's bulletin board. Profile
// answers are authored knowing the whole team will read them (tier 4), so
// this is not reading anything private — but the model still gets no names
// or emails: people are opaque "person_N" aliases, mapped back here, and
// the reasons it writes are instructed to avoid names too (the card they
// appear on already shows who it is).
//
// "Complementary" here means two things, in this order of weight: (1) one
// person's "offer" answer genuinely meets the other's "seek" answer, in
// either direction (mutual is best), and (2) shared interests/values from
// "interest"/"about" answers, a smaller boost.
// ------------------------------------------------------------
export type ProfileQuestionKind = 'about' | 'interest' | 'offer' | 'seek'

export type ProfileMatch = { id: string; score: number; reason: string }

const MATCH_REASON_MAX_CHARS = 160

export async function matchTeamProfiles(input: {
  questions: { id: string; prompt: string; kind: ProfileQuestionKind }[]
  viewer: Record<string, string>
  others: { id: string; answers: Record<string, string> }[]
}): Promise<ProfileMatch[]> {
  const describe = (answers: Record<string, string>) =>
    input.questions
      .filter((q) => answers[q.id]?.trim())
      .map((q) => ({ kind: q.kind, question: q.prompt, answer: answers[q.id].trim() }))

  const aliasToId = new Map<string, string>()
  const people = input.others.map((o, i) => {
    const alias = `person_${i + 1}`
    aliasToId.set(alias, o.id)
    return { id: alias, answers: describe(o.answers) }
  })

  const result = await callAnthropicForJson<{ matches: { id: string; score: number; reason: string }[] }>({
    model: MODELS.synthesis,
    system: FRAMEWORK_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content:
          `You're helping people on a team find each other on a friendly community bulletin board. ` +
          `Each answer below is tagged with a kind: "offer" (something they can give), "seek" ` +
          `(something they're looking for), "interest" (a shared-interest signal), or "about" ` +
          `(general getting-to-know-you).\n\nTHE VIEWER:\n` +
          JSON.stringify(describe(input.viewer), null, 2) +
          `\n\nEVERYONE ELSE:\n` +
          JSON.stringify(people, null, 2) +
          `\n\nScore each other person from 0 to 100 on how complementary they are to the viewer. ` +
          `Weigh, strongest first: (1) an "offer" from one side that genuinely meets a "seek" from ` +
          `the other, in either direction — mutual is best; (2) shared interests or values, a ` +
          `smaller boost. Don't reward vague or thin answers; when there's little to compare, score ` +
          `30-50, not 0. Spread scores out — reserve 80+ for real standouts.\n\n` +
          `For each person also write one warm sentence (under ${MATCH_REASON_MAX_CHARS} characters) ` +
          `addressed to the viewer in second person about the single strongest reason, like "You're ` +
          `looking for help with meals, and they love cooking for a crowd." Never use names, never ` +
          `mention scores, never quote more than a few words verbatim. If nothing connects, a light ` +
          `conversation starter drawn from something they'd enjoy chatting about is fine.\n\n` +
          `Respond as JSON: {"matches": [{"id": "person_1", "score": number, "reason": string}, ...]} ` +
          `with exactly one entry per person. No other text.`,
      },
    ],
  })

  const byId = new Map<string, ProfileMatch>()
  for (const m of result.matches ?? []) {
    const id = aliasToId.get(m.id)
    if (!id || typeof m.score !== 'number') continue
    byId.set(id, {
      id,
      score: Math.min(100, Math.max(0, Math.round(m.score))),
      reason: String(m.reason ?? '').trim().slice(0, MATCH_REASON_MAX_CHARS),
    })
  }
  // Anyone the model skipped still gets a row, so the viewer's ranking is
  // complete and the cache check (one row per person) can't loop forever.
  return input.others.map((o) => byId.get(o.id) ?? { id: o.id, score: 0, reason: '' })
}
