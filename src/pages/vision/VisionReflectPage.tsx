import { useNavigate, useParams } from 'react-router-dom'
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { useDurableForm } from '../../hooks/useDurableForm'
import { useConvergenceSession } from '../../hooks/useConvergenceSession'
import { Button } from '../../components/shared/Button'
import { Textarea } from '../../components/shared/Input'
import { Card } from '../../components/shared/Card'
import { PageHeader } from '../../components/shared/PageHeader'
import { TierBadge } from '../../components/shared/TierBadge'
import { VisionFramingSummary } from '../../components/session/VisionFramingSummary'
import { CurrentVisionCard } from '../../components/session/CurrentVisionCard'
import { VisionGroundingStep } from '../../components/session/VisionGroundingStep'
import { LoadingScreen } from '../../components/shared/LoadingScreen'
import { resolveMeditationPrompt } from '../../lib/meditation'
import { resolveVisionQuestions, type VisionQuestion } from '../../lib/visionQuestions'

export default function VisionReflectPage() {
  const { teamId, sessionId } = useParams<{ teamId: string; sessionId: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const { data: sessionData, isLoading: sessionLoading } = useConvergenceSession(sessionId)
  const questions = resolveVisionQuestions(sessionData?.session.framing as { horizon?: string | null; questions?: VisionQuestion[] } | undefined)

  const { value: answers, setValue: setAnswers, saveState, discard } = useDurableForm<Record<string, string>>({
    formKey: `vision-reflect-${sessionId}`,
    tier: 1,
    initialValue: {},
    userId: user?.id,
  })

  // The grounding moment shows once per visit, and only before someone has
  // started writing — a returning draft means they're already in it. Held in
  // sessionStorage so a refresh mid-meditation doesn't restart it either.
  const groundedKey = `vision-grounded-${sessionId}`
  const [grounded, setGrounded] = useState(() => {
    try {
      return sessionStorage.getItem(groundedKey) === '1'
    } catch {
      return false
    }
  })
  const markGrounded = () => {
    try {
      sessionStorage.setItem(groundedKey, '1')
    } catch {
      // Private mode / blocked storage: the in-memory flag below still works.
    }
    setGrounded(true)
  }
  const hasStarted = Object.values(answers).some((a) => a?.trim())
  // Set by "Back to the meditation": shows it again even though they've been
  // through it or started writing. This page stays mounted, so answers keep.
  const [revisiting, setRevisiting] = useState(false)
  // The app shell scrolls <main>, not the window, so reset it on each switch.
  const scrollToTop = () => document.querySelector('main')?.scrollTo({ top: 0 })
  // Set when this session is a new version of a vision the team already has.
  const basedOnVisionId = (sessionData?.session.framing as { basedOnVisionId?: string } | undefined)?.basedOnVisionId
  const meditationPrompt = resolveMeditationPrompt(sessionData?.session.framing as { meditationPrompt?: string | null } | undefined)

  const setAnswer = (id: string) => (ev: React.ChangeEvent<HTMLTextAreaElement>) =>
    setAnswers({ ...answers, [id]: ev.target.value })

  const requiredAnswered = questions.filter((q) => !q.optional).every((q) => answers[q.id]?.trim())

  const handleSubmit = async () => {
    if (!supabase || !teamId || !sessionId || !user) return
    setSubmitting(true)
    setError('')
    try {
      await supabase.from('private_reflections').insert({
        user_id: user.id,
        team_id: teamId,
        session_id: sessionId,
        kind: 'vision_answer',
        content: answers,
      })
      await supabase
        .from('session_participants')
        .update({ submitted_at: new Date().toISOString() })
        .eq('session_id', sessionId)
        .eq('user_id', user.id)

      // Only the one submission that completes the readiness gate gets
      // `true` back — see migration 20260818050000 for why this can't be a
      // client-side count check (the last two submitters racing would both
      // see "complete" and double-email the facilitator).
      const { data: justCompleted } = await supabase.rpc('claim_session_completion', { p_session_id: sessionId })
      if (justCompleted) {
        void supabase.functions.invoke('send-vision-survey-complete-email', { body: { sessionId } })
      }

      discard()
      navigate(`/teams/${teamId}/vision`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your answers.")
    } finally {
      setSubmitting(false)
    }
  }

  // Wait for the session so the facilitator's prompt (or the lack of one) is
  // known before anything renders, instead of flashing the questions first.
  if (sessionLoading) return <LoadingScreen />
  if (meditationPrompt && (revisiting || (!grounded && !hasStarted))) {
    return (
      <VisionGroundingStep
        prompt={meditationPrompt}
        returning={revisiting}
        onReady={() => {
          setRevisiting(false)
          markGrounded()
          scrollToTop()
        }}
      />
    )
  }

  return (
    <>
      <PageHeader
        eyebrow="Reimagine · Your reflection"
        title="Your reflection"
        subline="Your answers will be visible to your teammates once submitted, alongside the synthesized summary. That's what gives the vision its texture."
      />
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10">
        {meditationPrompt && (
          <button
            type="button"
            onClick={() => {
              setRevisiting(true)
              scrollToTop()
            }}
            className="self-start text-[13px] font-semibold"
            style={{ color: 'var(--color-eol-accent-label)' }}
          >
            &larr; Back to the meditation
          </button>
        )}

        <VisionFramingSummary sessionId={sessionId} />
        {basedOnVisionId && <CurrentVisionCard visionId={basedOnVisionId} />}

        <div className="flex items-center gap-2">
          <TierBadge tier={4} />
          <span className="text-[11px]" style={{ color: 'var(--color-eol-text-faint)' }}>
            {saveState === 'saving' ? 'Saving…' : saveState === 'saved' || saveState === 'local-only' ? 'Saved' : ''}
          </span>
        </div>

        {error && (
          <div className="rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--color-eol-pink)', color: 'var(--color-eol-pink-strong)' }}>
            {error}
          </div>
        )}

        {questions.map((q) => (
          <Card key={q.id}>
            <Textarea
              label={q.prompt + (q.optional ? ' (optional)' : '')}
              value={answers[q.id] ?? ''}
              onChange={setAnswer(q.id)}
            />
          </Card>
        ))}

        <Button onClick={handleSubmit} loading={submitting} disabled={!requiredAnswered} className="w-full">
          Submit my reflection
        </Button>
      </div>
    </>
  )
}
