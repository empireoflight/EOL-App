import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { useConvergenceSession, useOpenVisionSession } from '../../hooks/useConvergenceSession'
import { useTeamVisions } from '../../hooks/useVision'
import { pickActiveVision } from '../../lib/visionVersions'
import { getRefreshQuestions, getVisionQuestions, type VisionQuestion } from '../../lib/visionQuestions'
import { TeamInvitePanel } from '../../components/team/TeamInvitePanel'
import { Button } from '../../components/shared/Button'
import { Input } from '../../components/shared/Input'
import { Textarea } from '../../components/shared/Input'
import { Card } from '../../components/shared/Card'
import { PageHeader } from '../../components/shared/PageHeader'
import { LoadingScreen } from '../../components/shared/LoadingScreen'
import { DEFAULT_MEDITATION_PROMPT } from '../../lib/meditation'

const HORIZONS = ['6 months', '12 months', '18 months', '3 years']
// The select's value for "don't mention a time horizon" — stored as null.
const NO_HORIZON = ''

type Step = 'framing' | 'questions' | 'invite'

function QuestionRow({
  question,
  index,
  count,
  onChange,
  onRemove,
  onMove,
}: {
  question: VisionQuestion
  index: number
  count: number
  onChange: (patch: Partial<VisionQuestion>) => void
  onRemove: () => void
  onMove: (direction: -1 | 1) => void
}) {
  return (
    <div className="flex items-start gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--color-eol-border-strong)' }}>
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => onMove(-1)}
          disabled={index === 0}
          aria-label="Move up"
          className="text-[13px] leading-none disabled:opacity-30"
          style={{ color: 'var(--color-eol-text-muted)' }}
        >
          &uarr;
        </button>
        <button
          type="button"
          onClick={() => onMove(1)}
          disabled={index === count - 1}
          aria-label="Move down"
          className="text-[13px] leading-none disabled:opacity-30"
          style={{ color: 'var(--color-eol-text-muted)' }}
        >
          &darr;
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-1.5">
        <Input value={question.prompt} onChange={(e) => onChange({ prompt: e.target.value })} />
        <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--color-eol-text-muted)' }}>
          <input type="checkbox" checked={!!question.optional} onChange={(e) => onChange({ optional: e.target.checked })} />
          Optional
        </label>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove question"
        className="shrink-0 text-[15px] opacity-50 hover:opacity-100"
        style={{ color: 'var(--color-eol-text-muted)' }}
      >
        &times;
      </button>
    </div>
  )
}

export default function VisionStartPage() {
  const { teamId } = useParams<{ teamId: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const { data: openSession, isLoading: openSessionLoading } = useOpenVisionSession(teamId)
  // Framing comes first so there's a survey to actually invite people to —
  // `manualStep` overrides the default once the user clicks Continue, a
  // pure derivation instead of syncing state via an effect.
  const [manualStep, setManualStep] = useState<Step | null>(null)
  const step = manualStep ?? 'framing'
  // A team that has already sent a vision out is starting a new version of it
  // (?basedOn=<vision id>, or the current vision when the link has none). The
  // scope and horizon start from what the last session used.
  const [searchParams] = useSearchParams()
  const { data: visions, isLoading: visionsLoading } = useTeamVisions(teamId)
  const sentVisions = (visions ?? []).filter((v) => v.status !== 'draft')
  const basedOn = sentVisions.find((v) => v.id === searchParams.get('basedOn')) ?? (pickActiveVision(sentVisions) ?? null)
  const { data: basedOnSession, isLoading: basedOnSessionLoading } = useConvergenceSession(basedOn?.session_id ?? undefined)
  const previousFraming = basedOnSession?.session.framing as { scope?: string; horizon?: string | null } | undefined
  const [scopeInput, setScope] = useState<string | null>(null)
  const [horizonInput, setHorizon] = useState<string | null>(null)
  const scope = scopeInput ?? previousFraming?.scope ?? ''
  const horizon = horizonInput ?? (previousFraming && previousFraming.horizon !== undefined ? (previousFraming.horizon ?? NO_HORIZON) : HORIZONS[1])
  const defaultQuestions = (h: string | null) => (basedOn ? getRefreshQuestions(h) : getVisionQuestions(h))
  const [whyNow, setWhyNow] = useState('')
  const [meditationPrompt, setMeditationPrompt] = useState(DEFAULT_MEDITATION_PROMPT)
  const [questions, setQuestions] = useState<VisionQuestion[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [createdSessionId, setCreatedSessionId] = useState<string | null>(null)

  const updateQuestion = (id: string, patch: Partial<VisionQuestion>) =>
    setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, ...patch } : q)))
  const removeQuestion = (id: string) => setQuestions((qs) => qs.filter((q) => q.id !== id))
  const moveQuestion = (index: number, direction: -1 | 1) =>
    setQuestions((qs) => {
      const next = [...qs]
      const target = index + direction
      if (target < 0 || target >= next.length) return qs
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  const [newQuestionText, setNewQuestionText] = useState('')
  const addQuestion = () => {
    if (!newQuestionText.trim()) return
    setQuestions((qs) => [...qs, { id: crypto.randomUUID(), prompt: newQuestionText.trim() }])
    setNewQuestionText('')
  }

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!supabase || !teamId || !user) return
    setLoading(true)
    setError('')
    try {
      const { data: session, error: sessionError } = await supabase
        .from('convergence_sessions')
        .insert({
          team_id: teamId,
          session_type: 'vision',
          status: 'collecting',
          initiator_id: user.id,
          framing: {
            scope,
            horizon: horizon || null,
            whyNow,
            meditationPrompt: meditationPrompt.trim(),
            questions,
            ...(basedOn ? { basedOnVisionId: basedOn.id } : {}),
          },
        })
        .select()
        .single()
      if (sessionError) throw sessionError

      const { data: currentMembers, error: membersError } = await supabase
        .from('team_members')
        .select('user_id')
        .eq('team_id', teamId)
      if (membersError) throw membersError

      const { error: participantsError } = await supabase
        .from('session_participants')
        .insert(currentMembers.map((m) => ({ session_id: session.id, user_id: m.user_id })))
      if (participantsError) throw participantsError

      setCreatedSessionId(session.id)
      setManualStep('invite')
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start the session.")
    } finally {
      setLoading(false)
    }
  }

  // Starting a second session here would fork the reflections people have
  // already submitted to the open one — go straight there instead of
  // making the user read a message and click through.
  useEffect(() => {
    if (openSession && teamId) {
      navigate(`/teams/${teamId}/vision/sessions/${openSession.id}`, { replace: true })
    }
  }, [openSession, teamId, navigate])

  if (step === null || !teamId) return null

  if (openSessionLoading || openSession || visionsLoading || basedOnSessionLoading) return <LoadingScreen />

  if (step === 'framing') {
    return (
      <>
        <PageHeader eyebrow={basedOn ? 'Reimagine · New version' : 'Reimagine · Start a vision'}
          title={basedOn ? 'Start a new version of the vision' : 'Start a vision session'}
          subline={
            basedOn
              ? 'Everyone will see the current vision as they reflect, then answer a fresh set of questions. The current vision stays in effect until the new one is committed.'
              : 'A little framing first, so everyone answers at the same altitude.'
          } />
        <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10">
          <Card>
            <form
              onSubmit={(ev) => {
                ev.preventDefault()
                setQuestions(defaultQuestions(horizon || null))
                setManualStep('questions')
              }}
              className="flex flex-col gap-4"
            >
              <Input label="Scope (this team / project / product)" required value={scope} onChange={(e) => setScope(e.target.value)} placeholder="This team" />
              <label className="flex flex-col gap-1.5 text-left">
                <span className="text-[11px] font-medium" style={{ color: 'var(--color-eol-text-muted)' }}>
                  Time horizon
                </span>
                <select
                  value={horizon}
                  onChange={(e) => setHorizon(e.target.value)}
                  className="rounded-lg border px-3 py-2.5 text-[13px]"
                  style={{ borderColor: 'var(--color-eol-border-strong)', background: 'var(--color-eol-surface-light)', color: 'var(--color-eol-text)' }}
                >
                  <option value={NO_HORIZON}>No time horizon</option>
                  {HORIZONS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <Textarea label="Why now" hint="One or two sentences on what prompted this session." required value={whyNow} onChange={(e) => setWhyNow(e.target.value)} />
              <Textarea
                label="Meditation prompt"
                hint="Before the questions, everyone gets a moment to settle: get comfortable, feet on the floor, a few deep breaths, and then this. Clear it to skip the meditation."
                value={meditationPrompt}
                onChange={(e) => setMeditationPrompt(e.target.value)}
              />
              <Button type="submit" className="w-full">
                Continue
              </Button>
            </form>
          </Card>
        </div>
      </>
    )
  }

  if (step === 'questions') {
    return (
      <>
        <PageHeader
          eyebrow={basedOn ? 'Reimagine · New version' : 'Reimagine · Start a vision'}
          title="Review the questions"
          subline="These are what everyone will answer. Edit, reorder, remove, or add your own. This set is locked in once the session starts."
        />
        <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10">
          {error && (
            <div className="rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--color-eol-pink)', color: 'var(--color-eol-pink-strong)' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2.5">
              {questions.map((q, i) => (
                <QuestionRow
                  key={q.id}
                  question={q}
                  index={i}
                  count={questions.length}
                  onChange={(patch) => updateQuestion(q.id, patch)}
                  onRemove={() => removeQuestion(q.id)}
                  onMove={(direction) => moveQuestion(i, direction)}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Input
                value={newQuestionText}
                onChange={(e) => setNewQuestionText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addQuestion()
                  }
                }}
                placeholder="Add a question"
                className="flex-1"
              />
              <Button type="button" variant="secondary" onClick={addQuestion}>
                Add
              </Button>
            </div>

            <button
              type="button"
              onClick={() => setQuestions(defaultQuestions(horizon || null))}
              className="self-start text-[12px] font-semibold"
              style={{ color: 'var(--color-eol-accent-label)' }}
            >
              Reset to defaults
            </button>

            <Button type="submit" loading={loading} disabled={questions.length === 0} className="w-full">
              Start the session
            </Button>
          </form>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        eyebrow={basedOn ? 'Reimagine · New version' : 'Reimagine · Start a vision'}
        title="Who's doing this with you?"
        subline="The session's set up. Invite the people you're building with, or continue on your own for now. You can always invite people later."
      />
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10">
        <TeamInvitePanel teamId={teamId} />

        <Button onClick={() => navigate(`/teams/${teamId}/vision/sessions/${createdSessionId}/reflect`)} className="w-full">
          Continue to your reflection
        </Button>
      </div>
    </>
  )
}
