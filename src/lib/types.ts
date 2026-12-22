// Shared row shapes mirroring the Phase 0/1 schema. Kept hand-written rather
// than generated for now — small enough surface area that generation isn't
// pulling its weight yet.
import type { SessionStatus } from './sessionStateMachine'
import type { TeamType } from './teamType'
import type { PersonalDiscussionGuide } from '../../supabase/functions/_shared/ai/personalGuide'

export type Organization = {
  id: string
  name: string
  created_at: string
}

export type Team = {
  id: string
  org_id: string
  name: string
  is_solo: boolean
  reminders_enabled: boolean
  team_type: TeamType
  created_at: string
}

export type TeamMember = {
  team_id: string
  user_id: string
  team_role: 'facilitator' | 'member'
  joined_at: string
  users?: { id: string; name: string; email: string; avatar_url: string | null }
}

// 'about' = just getting to know you; 'interest' = shared interests are a
// good sign; 'offer'/'seek' = what someone can give / is looking for, matched
// against each other across people.
export type ProfileQuestionKind = 'about' | 'interest' | 'offer' | 'seek'

export type ProfileQuestion = { id: string; prompt: string; kind: ProfileQuestionKind; optional?: boolean }

export type TeamProfileQuestions = {
  team_id: string
  questions: ProfileQuestion[]
  updated_at: string
}

export type TeamProfile = {
  team_id: string
  user_id: string
  answers: Record<string, string>
  updated_at: string
  users?: { id: string; name: string; avatar_url: string | null }
}

export type TeamProfileMatch = {
  team_id: string
  viewer_id: string
  other_id: string
  score: number
  reason: string
  computed_at: string
}

export type TeamInvite = {
  id: string
  team_id: string
  email: string
  invited_by: string
  token: string
  status: 'pending' | 'accepted' | 'revoked'
  created_at: string
  accepted_at: string | null
}

export type TeamInviteLink = {
  id: string
  team_id: string
  token: string
  created_by: string
  status: 'active' | 'revoked'
  created_at: string
}

export type ConvergenceSession = {
  id: string
  team_id: string
  session_type: 'vision' | 'friction'
  status: SessionStatus
  initiator_id: string
  framing: Record<string, unknown>
  readiness_gate: { type: 'all' } | { type: 'quorum'; threshold: number } | { type: 'deadline'; deadline: string }
  meeting_at: string | null
  discussion_guide: { summary: string; talkingPoints: string[] } | null
  created_at: string
  updated_at: string
}

export type SessionParticipant = {
  session_id: string
  user_id: string
  submitted_at: string | null
}

export type SynthesisJob = {
  id: string
  session_id: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  attempts: number
  error: string | null
  created_at: string
  completed_at: string | null
}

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

export type VisionAlignmentGuide = {
  // Short bullets; a single paragraph on guides saved before that.
  alignment: string | string[]
  disconnect: string | string[]
  uniquePerspectives: string[]
}

// The Themes view (see supabase/functions/_shared/ai/visionThemes.ts, which
// builds it). Counts are people; quotes carry no name.
export type VisionTheme = {
  label: string
  count: number
  quotes: string[]
  onCanvas: boolean
  // People mean opposite things by it.
  split: boolean
}

export type VisionThemes = {
  sectionSet: 'fixed' | 'custom'
  participantCount: number
  generatedAt: string
  sections: { title: string; themes: VisionTheme[] }[]
}

export type Vision = {
  id: string
  team_id: string
  session_id: string | null
  layout: VisionLayout
  alignment_guide: VisionAlignmentGuide | null
  status: 'draft' | 'pending_commitment' | 'committed'
  created_by: string
  created_at: string
  committed_at: string | null
  // 1 for the first vision; each refresh is a new row one higher, linked back
  // to the one it builds on.
  version: number
  previous_vision_id: string | null
  themes: VisionThemes | null
}

// What a teammate asked to change while the vision was out for commitment.
// Only the team's facilitators and the person who wrote it can read these.
export type VisionChangeRequest = {
  id: string
  vision_id: string
  user_id: string
  message: string
  created_at: string
  resolved_at: string | null
}

export type VisionCommitment = {
  vision_id: string
  user_id: string
  status: 'committed' | 'waiting'
  note: string | null
  committed_at: string | null
}

// A linked doc or an uploaded file attached to a vision or an experiment —
// exactly one of vision_id/experiment_id is ever set (enforced by a check
// constraint, not just convention).
export type Artifact = {
  id: string
  team_id: string
  vision_id: string | null
  experiment_id: string | null
  kind: 'link' | 'file'
  label: string
  url: string
  storage_path: string | null
  created_by: string
  created_at: string
}

export type Experiment = {
  id: string
  team_id: string
  vision_id: string | null
  pillar_node_id: string | null
  title: string
  hypothesis: string | null
  learning: string | null
  assignee_id: string | null
  status: 'not_started' | 'in_progress' | 'done' | 'dropped'
  due_date: string | null
  cycle_start: string | null
  cycle_end: string | null
  completed_at: string | null
  reminder_sent_at: string | null
  created_by: string
  created_at: string
}

// A lighter to-do alongside experiments — no pillar link, no
// hypothesis/learning writeup. Same status lifecycle and completed_at
// semantics, so it participates in the same weekly-review and
// tasks-completed logic as an experiment.
export type Action = {
  id: string
  team_id: string
  vision_id: string | null
  title: string
  assignee_id: string | null
  status: 'not_started' | 'in_progress' | 'done' | 'dropped'
  due_date: string | null
  completed_at: string | null
  reminder_sent_at: string | null
  created_by: string
  created_at: string
}

export type TeamSignal = {
  id: string
  team_id: string
  source: string
  signal_type: string
  value: unknown
  contributor_count: number
  period_start: string | null
  period_end: string | null
  created_at: string
}

export type AppNotification = {
  id: string
  user_id: string
  team_id: string | null
  kind: string
  session_id: string | null
  message: string
  read_at: string | null
  created_at: string
}

// A person's own prepared conversation (see personal_friction_guides): the
// situation, their point of view, and the guide built from them. Owner-only.
export type PersonalFrictionGuide = {
  id: string
  user_id: string
  team_id: string
  topic: string
  friction_type: string | null
  // `needs` on current guides; older ones have `problem_summary` instead.
  answers: { needs?: string; problem_summary?: string; hopes: string; what_matters: string }
  guide: PersonalDiscussionGuide
  created_at: string
  // Set when they say "I've had this conversation"; the Unlearn page stops pinning it.
  conversation_had_at?: string | null
}
