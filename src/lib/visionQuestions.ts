export type VisionQuestion = { id: string; prompt: string; optional?: boolean }

// Spec §16 — present tense throughout, sequence matters, don't reorder.
// Shared between VisionReflectPage (the form) and VisionHomePage (which
// renders each person's answers, attributed, alongside the prompt text
// rather than raw JSON keys) — see visionAnswers RLS policy for why raw
// answers are visible team-wide.
//
// The two "arrival" questions are anchored to the session's time horizon
// (set by whoever started the session, in VisionStartPage) rather than a
// vague "now" — everyone should be picturing the same point in time. A
// facilitator can also choose no horizon (null), in which case those two
// questions are worded without any time reference. undefined is a session
// created before the choice existed, which always had one: 12 months.
export function getVisionQuestions(horizon: string | null | undefined = '12 months'): VisionQuestion[] {
  return [
    { id: 'building', prompt: 'What are we building together?' },
    { id: 'who_for', prompt: "Who is it for, and what's different for them because it exists?" },
    { id: 'unique', prompt: 'What does it do that nothing else does?', optional: true },
    { id: 'hardest', prompt: "What's the hardest problem we haven't cracked yet?", optional: true },
    { id: 'proud', prompt: 'What would make you proud to put your name on this?' },
    { id: 'not_building', prompt: 'What are we deliberately not building, even if someone asks for it?', optional: true },
    {
      id: 'arrival_notice',
      prompt: horizon
        ? `${horizon} from now, you walk in on an ordinary Tuesday. What's the first thing you notice?`
        : "Imagine this vision has come true and you walk in on an ordinary Tuesday. What's the first thing you notice?",
    },
    { id: 'arrival_doing', prompt: 'What are people doing differently than they do today?' },
    {
      id: 'arrival_feel',
      prompt: horizon ? `What does it feel like to be on this team, ${horizon} from now?` : 'What does it feel like to be on this team, now that this has come true?',
    },
    { id: 'negative_space', prompt: "What's gone that's here today? (a meeting, a tension, a way of working, a feeling)" },
    { id: 'anchors', prompt: "What matters most about how we get there? What wouldn't you trade away even for a better outcome?" },
  ]
}

// The questions for refreshing a vision the team already has. People see the
// current vision on the same page, so these ask about it directly: what still
// holds, what has moved, what is missing. A facilitator can edit them like any
// other session's questions.
export function getRefreshQuestions(horizon: string | null | undefined = '12 months'): VisionQuestion[] {
  return [
    { id: 'still_true', prompt: 'Looking at our current vision, what still feels true and alive?' },
    { id: 'progress', prompt: 'What have we actually made progress on since we committed to it?' },
    { id: 'no_longer_fits', prompt: 'What no longer fits, or never quite did?', optional: true },
    { id: 'changed', prompt: 'What has changed, around us or in us, since we wrote it?' },
    { id: 'missing', prompt: "What do we know now that the vision doesn't yet say?" },
    { id: 'let_go', prompt: 'What are we ready to let go of?', optional: true },
    {
      id: 'arrival_notice',
      prompt: horizon
        ? `${horizon} from now, you walk in on an ordinary Tuesday. What's the first thing you notice?`
        : "Imagine the refreshed vision has come true and you walk in on an ordinary Tuesday. What's the first thing you notice?",
    },
    { id: 'anchors', prompt: "What matters most about how we get there? What wouldn't you trade away even for a better outcome?" },
  ]
}

// Every session's framing gets a resolved `questions` array written at
// creation time (VisionStartPage) — default or facilitator-edited, no
// distinction downstream. This only falls back to the built-in list for
// sessions created before that existed.
export function resolveVisionQuestions(framing: { horizon?: string | null; questions?: VisionQuestion[] } | undefined): VisionQuestion[] {
  return framing?.questions ?? getVisionQuestions(framing?.horizon)
}
