import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  useTeamVision,
  useSaveVisionLayout,
  useVisionAnswers,
  useVisionCommitments,
  useSendVisionForApproval,
  useReviseVision,
  useTeamVisions,
  useVisionChangeRequestCount,
} from '../../hooks/useVision'
import { useConvergenceSession, useOpenVisionSession, useLatestGuideCompletion } from '../../hooks/useConvergenceSession'
import { useGuideGeneration } from '../../hooks/useGuideGeneration'
import { useTeam, useTeamMembers } from '../../hooks/useMyTeams'
import { alignmentLabels } from '../../lib/teamType'
import { useAuth } from '../../hooks/useAuth'
import { resolveVisionQuestions, type VisionQuestion } from '../../lib/visionQuestions'
import { Card } from '../../components/shared/Card'
import { Button } from '../../components/shared/Button'
import { PageHeader } from '../../components/shared/PageHeader'
import { TierBadge } from '../../components/shared/TierBadge'
import { LoadingScreen } from '../../components/shared/LoadingScreen'
import { Avatar } from '../../components/shared/Avatar'
import { ReadinessBanner } from '../../components/session/ReadinessBanner'
import { ArtifactsSection } from '../../components/artifacts/ArtifactsSection'
import { VisionCanvas } from '../../components/vision/VisionCanvas'
import { ChangeRequestsCard } from '../../components/vision/ChangeRequestsCard'
import { previousVersions } from '../../lib/visionVersions'
import type { Vision, VisionNode } from '../../lib/types'

function AlignmentGuideCard({ vision }: { vision: Vision }) {
  const { data: team } = useTeam(vision.team_id)
  const labels = alignmentLabels(team?.team_type)
  if (!vision.alignment_guide) {
    return (
      <p className="m-0 text-[13px]" style={{ color: 'var(--color-eol-text-faint)' }}>
        No alignment guide generated yet. Individual answers stay private until it's ready.
      </p>
    )
  }
  return (
    <Card>
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-eol-accent-label)' }}>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--color-eol-alignment-dot)' }} />
            {labels.common}
          </div>
          <p className="m-0 text-[12.5px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
            {vision.alignment_guide.alignment}
          </p>
        </div>
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-eol-pink-strong)' }}>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--color-eol-disconnect-dot)' }} />
            {labels.differences}
          </div>
          <p className="m-0 text-[12.5px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
            {vision.alignment_guide.disconnect}
          </p>
        </div>
        {vision.alignment_guide.uniquePerspectives?.length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-tier2-fg)' }}>
              Worth talking about
            </div>
            <ul className="m-0 flex flex-col gap-1 pl-4 text-[12.5px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
              {vision.alignment_guide.uniquePerspectives.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}

// Collapsed by default — once a vision has been sent for commitment, the AI
// synthesis and raw per-person answers are background material, not the
// thing people should land on. Combines both under one disclosure so
// there's a single "history" concept rather than two separately-hideable
// sections.
function HistorySection({ vision }: { vision: Vision }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div>
      <button type="button" onClick={() => setExpanded((e) => !e)} className="flex w-full items-center justify-between gap-3 text-left">
        <div>
          <h2 className="m-0 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
            History
          </h2>
          <p className="m-0 mt-0.5 text-[12.5px]" style={{ color: 'var(--color-eol-text-faint)' }}>
            The AI synthesis and individual responses from when this vision was being drafted.
          </p>
        </div>
        <span className="shrink-0 text-[11px] font-semibold" style={{ color: 'var(--color-eol-accent-label)' }}>
          {expanded ? 'Hide' : 'Show'}
        </span>
      </button>

      {expanded && (
        <div className="mt-4 flex flex-col gap-6 border-t pt-4" style={{ borderColor: 'var(--color-eol-border)' }}>
          <div>
            <div className="mb-3 flex items-center gap-2">
              <h3 className="m-0 text-[13.5px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
                AI synthesis
              </h3>
              <TierBadge tier={4} />
            </div>
            <AlignmentGuideCard vision={vision} />
          </div>
          <RawAnswers sessionId={vision.session_id} />
        </div>
      )}
    </div>
  )
}

function RawAnswers({ sessionId }: { sessionId: string | null }) {
  const { data: answers, isLoading } = useVisionAnswers(sessionId ?? undefined)
  const { data: sessionData } = useConvergenceSession(sessionId ?? undefined)
  const questions = resolveVisionQuestions(sessionData?.session.framing as { horizon?: string | null; questions?: VisionQuestion[] } | undefined)
  if (!sessionId) return null
  if (isLoading) return null
  if (!answers || answers.length === 0) return null

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="m-0 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
          Raw answers
        </h2>
        <TierBadge tier={4} />
      </div>
      <div className="flex flex-col gap-4">
        {answers.map((a) => (
          <Card key={a.userId}>
            <div className="mb-3 flex items-center gap-2.5">
              <Avatar name={a.userName} avatarUrl={a.userAvatarUrl} size={24} />
              <span className="text-[13px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
                {a.userName}
              </span>
            </div>
            <div className="flex flex-col gap-3">
              {questions.filter((q) => a.content[q.id]?.trim()).map((q) => (
                <div key={q.id}>
                  <div className="text-[11.5px] font-medium" style={{ color: 'var(--color-eol-text-muted)' }}>
                    {q.prompt}
                  </div>
                  <div className="mt-0.5 text-[13px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
                    {a.content[q.id]}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}

// Shared data/mutation for the readiness-and-generate flow — used by both
// the pre-guide in-progress view and the post-guide "still draft" panel
// (facilitator inviting more people after generating is a real case —
// accept_team_invite adds them to the still-open session, so both spots
// need this, not two copies that can drift apart).
function useVisionSessionProgress(sessionId: string, teamId: string | undefined, hasGuide: boolean) {
  const { data, isLoading } = useConvergenceSession(sessionId)
  const { generate, generating, problem } = useGuideGeneration({ sessionId, teamId, hasGuide })

  return { data, isLoading, error: problem, handleGenerate: generate, generating }
}

// Pre-guide in-progress view — no canvas exists yet, so this is the whole
// page. `canManage` (team facilitator, or the vision's original creator once
// one exists) drives the generate button, replacing the old per-session
// "session.initiator_id === me" check so this and the canvas-visibility
// gate below use one consistent notion of "who's managing this."
function VisionSessionProgress({ teamId, sessionId, canManage }: { teamId: string | undefined; sessionId: string; canManage: boolean }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { data, isLoading, error, handleGenerate, generating } = useVisionSessionProgress(sessionId, teamId, false)

  if (isLoading || !data) return <LoadingScreen />

  const { session, participants, submittedCount, totalParticipants, gateMet, participantNames, participantAvatarUrls } = data
  const myParticipant = participants.find((p) => p.user_id === user?.id)

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div className="rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--color-eol-pink)', color: 'var(--color-eol-pink-strong)' }}>
          {error}
        </div>
      )}

      {myParticipant && !myParticipant.submitted_at && (
        <Card>
          <p className="m-0 mb-3 text-[13.5px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
            You haven't submitted your reflection yet.
          </p>
          <Button onClick={() => navigate(`/teams/${teamId}/vision/sessions/${sessionId}/reflect`)} className="w-full">
            Submit your reflection
          </Button>
        </Card>
      )}

      <ReadinessBanner
        submittedCount={submittedCount}
        totalParticipants={totalParticipants}
        gateMet={gateMet}
        isFacilitator={canManage}
        onGenerate={handleGenerate}
        generating={generating}
        regenerate={session.status === 'guide_ready'}
        allowBeforeGateMet
      />
      {Object.keys(participantNames).length > 0 && (
        <Card>
          <div className="flex flex-wrap gap-3">
            {Object.entries(participantNames).map(([id, name]) => (
              <div key={id} className="flex items-center gap-2">
                <Avatar name={name} avatarUrl={participantAvatarUrls[id]} size={26} />
                <span className="text-[12px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
                  {name}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

// Post-guide, still-draft status: readiness/regenerate + participants +
// "ready to commit?", collapsed into one card the facilitator can hide
// during a live workshop to just look at the canvas. Only ever rendered
// when vision.status === 'draft', so unlike VisionSessionProgress this also
// owns the "send for approval" action (CommitmentPanel below only handles
// pending_commitment/committed now).
function VisionStatusPanel({
  teamId,
  sessionId,
  vision,
  canManage,
  guideStale,
}: {
  teamId: string | undefined
  sessionId: string
  vision: Vision
  canManage: boolean
  guideStale: boolean
}) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const { data, isLoading, error, handleGenerate, generating } = useVisionSessionProgress(sessionId, teamId, true)
  const sendForApproval = useSendVisionForApproval(vision.id, teamId)

  if (isLoading || !data) return <LoadingScreen />

  const { participants, submittedCount, totalParticipants, gateMet, participantNames, participantAvatarUrls } = data
  const myParticipant = participants.find((p) => p.user_id === user?.id)

  return (
    <Card>
      <button type="button" onClick={() => setCollapsed((c) => !c)} className="flex w-full items-center justify-between gap-3 text-left">
        <div className="text-[13px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
          Vision status &middot; {submittedCount} of {totalParticipants} submitted
        </div>
        <span className="shrink-0 text-[11px] font-semibold" style={{ color: 'var(--color-eol-accent-label)' }}>
          {collapsed ? 'Show' : 'Hide'}
        </span>
      </button>

      {!collapsed && (
        <div className="mt-4 flex flex-col gap-4 border-t pt-4" style={{ borderColor: 'var(--color-eol-border)' }}>
          {error && (
            <div className="rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--color-eol-pink)', color: 'var(--color-eol-pink-strong)' }}>
              {error}
            </div>
          )}

          {myParticipant && !myParticipant.submitted_at && (
            <div>
              <p className="m-0 mb-3 text-[13.5px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
                You haven't submitted your reflection yet.
              </p>
              <Button onClick={() => navigate(`/teams/${teamId}/vision/sessions/${sessionId}/reflect`)} className="w-full">
                Submit your reflection
              </Button>
            </div>
          )}

          {guideStale && (
            <div className="rounded-lg border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--color-tier2-dot)', color: 'var(--color-tier2-fg)', background: 'var(--color-tier2-bg)' }}>
              Someone submitted a reflection after this guide was generated. It's still here to read, but regenerating will bring it up to date.
            </div>
          )}

          {canManage && (
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating}
              className="self-start rounded-lg px-4 py-2 text-[13px] font-semibold disabled:opacity-60"
              style={{ background: 'var(--color-eol-accent)', color: 'var(--color-eol-ink)' }}
            >
              {generating ? 'Regenerating…' : 'Regenerate discussion guide'}
            </button>
          )}
          {canManage && generating && (
            <div className="-mt-2 text-[12px]" style={{ color: 'var(--color-eol-text-faint)' }}>
              This usually takes under a minute. The current canvas stays up until the new one is ready.
            </div>
          )}
          {gateMet && !canManage && (
            <div className="text-[13px]" style={{ color: 'var(--color-eol-text-faint)' }}>
              Waiting on the facilitator to generate the guide
            </div>
          )}

          {Object.keys(participantNames).length > 0 && (
            <div className="flex flex-wrap gap-3">
              {Object.entries(participantNames).map(([id, name]) => (
                <div key={id} className="flex items-center gap-2">
                  <Avatar name={name} avatarUrl={participantAvatarUrls[id]} size={26} />
                  <span className="text-[12px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
                    {name}
                  </span>
                </div>
              ))}
            </div>
          )}

          {canManage && (
            <div className="flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: 'var(--color-eol-border)' }}>
              <div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
                  Ready for the team to commit?
                </div>
                <div className="text-[12.5px]" style={{ color: 'var(--color-eol-text-muted)' }}>
                  This sends the vision above to everyone for approval and locks editing until it's resolved.
                </div>
              </div>
              <Button onClick={() => sendForApproval.mutate()} loading={sendForApproval.isPending}>
                Send to everyone for approval
              </Button>
            </div>
          )}
          {sendForApproval.isError && (
            <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
              {sendForApproval.error instanceof Error ? sendForApproval.error.message : "Couldn't send for approval."}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

// Pending: everyone (including the sender) sees who's committed and can add
// their own commitment. Committed: read-only. Either way a facilitator can
// start a new version. A pending vision can also be reopened for edits (the
// way back after a teammate asks for changes); a committed one can't, since
// changing it means a new version. Draft is handled by VisionStatusPanel
// above instead, so this is never called with vision.status === 'draft'.
function CommitmentPanel({
  teamId,
  vision,
  canManage,
  canStartNewVersion,
}: {
  teamId: string | undefined
  vision: Vision
  canManage: boolean
  // False while a new version is already being collected. Reopening this
  // vision or starting another version would collide with it.
  canStartNewVersion: boolean
}) {
  const { user } = useAuth()
  const { data: commitments } = useVisionCommitments(vision.id)
  const { data: openRequestCount } = useVisionChangeRequestCount(vision.id)
  const revise = useReviseVision(vision.id, teamId)
  const [confirmingEdit, setConfirmingEdit] = useState(false)

  const committedCount = (commitments ?? []).filter((c) => c.status === 'committed').length
  const myCommitment = user ? (commitments ?? []).find((c) => c.user_id === user.id) : undefined
  const iveCommitted = myCommitment?.status === 'committed'
  const pending = vision.status === 'pending_commitment'

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[14px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
            {vision.status === 'committed' ? 'This vision is committed' : 'Pending everyone’s commitment'}
          </div>
          <div className="text-[12.5px]" style={{ color: 'var(--color-eol-text-muted)' }}>
            {vision.status === 'committed'
              ? `${committedCount} committed. It's the shared reference point for the cycle ahead.`
              : `${committedCount} committed so far.`}
            {pending && !iveCommitted && ' Your commitment is still needed.'}
            {pending && (openRequestCount ?? 0) > 0 && ' Changes have been requested.'}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {pending && (
            <Link to={`/teams/${teamId}/vision/commit`}>
              <Button>{iveCommitted ? 'View status' : 'Review & commit'}</Button>
            </Link>
          )}
          {vision.status === 'committed' && (
            <Link to={`/teams/${teamId}/vision/commit`}>
              <Button variant="secondary">View commitments</Button>
            </Link>
          )}
        </div>
      </div>

      {canManage && canStartNewVersion && (
        <div className="mt-3 flex flex-col gap-2.5 border-t pt-3" style={{ borderColor: 'var(--color-eol-border)' }}>
          {confirmingEdit ? (
            <div className="flex flex-col gap-2.5 rounded-lg border px-3.5 py-3" style={{ borderColor: 'var(--color-eol-border-strong)' }}>
              <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
                Reopen the vision for editing? Everyone who has committed will need to commit again once you send it out.
              </p>
              {revise.isError && (
                <p className="m-0 text-[12px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
                  {revise.error instanceof Error ? revise.error.message : "Couldn't reopen the vision."}
                </p>
              )}
              <div className="flex gap-2">
                <Button onClick={() => revise.mutate()} loading={revise.isPending} className="flex-1">
                  Yes, edit and resend
                </Button>
                <Button variant="secondary" onClick={() => setConfirmingEdit(false)} className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {pending && (
                <Button variant="secondary" onClick={() => setConfirmingEdit(true)}>
                  Edit and resend
                </Button>
              )}
              {canStartNewVersion && (
                <Link to={`/teams/${teamId}/vision/start?basedOn=${vision.id}`}>
                  <Button variant="secondary">Start a new version</Button>
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

const STATUS_LABEL: Record<Vision['status'], string> = {
  draft: 'Draft',
  pending_commitment: 'Sent for commitment',
  committed: 'Committed',
}

// Older versions of the vision, newest first, each opening a read-only view.
function PreviousVersions({ teamId, shownId }: { teamId: string | undefined; shownId: string }) {
  const { data: visions } = useTeamVisions(teamId)
  const others = previousVersions(visions ?? [], shownId)
  if (others.length === 0) return null

  return (
    <div>
      <h2 className="m-0 mb-3 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
        Previous versions
      </h2>
      <Card className="!p-0">
        {others.map((v, i) => (
          <Link
            key={v.id}
            to={`/teams/${teamId}/vision/versions/${v.id}`}
            className="flex items-center justify-between gap-3 px-5 py-3.5 no-underline"
            style={{ borderTop: i === 0 ? undefined : '1px solid var(--color-eol-border)' }}
          >
            <span className="text-[13px] font-medium" style={{ color: 'var(--color-eol-text)' }}>
              Version {v.version}
            </span>
            <span className="text-[12px]" style={{ color: 'var(--color-eol-text-muted)' }}>
              {STATUS_LABEL[v.status]}
              {' · '}
              {new Date(v.committed_at ?? v.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
          </Link>
        ))}
      </Card>
    </div>
  )
}

export default function VisionHomePage() {
  const { teamId } = useParams<{ teamId: string }>()
  const { user } = useAuth()
  const { data: vision, isLoading } = useTeamVision(teamId)
  const { data: openSession, isLoading: openSessionLoading } = useOpenVisionSession(teamId)
  const { data: openSessionData, isLoading: openSessionDataLoading } = useConvergenceSession(openSession?.id)
  const { data: lastGuideCompletedAt, isLoading: lastGuideCompletedAtLoading } = useLatestGuideCompletion(openSession?.id)
  const { data: members } = useTeamMembers(teamId)
  const saveLayout = useSaveVisionLayout(vision?.id, teamId)

  // openSessionData/lastGuideCompletedAt only start fetching once
  // openSession.id is known, so right after openSession resolves there's a
  // render where they're still undefined — guideStale would then compute as
  // false (nothing to compare against yet), the canvas would flash into
  // view, and then lock back the moment the real data arrives and guideStale
  // turns out to be true. Waiting for both here means blockedFromCanvas is
  // only ever computed once, with real data, not this stale-then-real flash.
  if (isLoading || openSessionLoading || (openSession && (openSessionDataLoading || lastGuideCompletedAtLoading))) return <LoadingScreen />

  const myMembership = user ? (members ?? []).find((m) => m.user_id === user.id) : undefined
  const isTeamFacilitator = myMembership?.team_role === 'facilitator'
  const canManage = isTeamFacilitator || (!!vision && vision.created_by === user?.id)

  // The only reason nobody should see the canvas, facilitator included: no
  // guide exists yet for the currently open session. Judged by whether the
  // canvas exists, not by session status, so a regeneration that is running or
  // failed never takes it off the screen. Also covers a stale
  // vision left over from an earlier committed cycle (visions.team_id has no
  // uniqueness) — this is the only "in progress" messaging on this page now,
  // the old separate status page is gone.
  //
  // A guide that already exists is never hidden again, even once someone
  // submits (or resubmits) after it was generated — that used to hard-block
  // the canvas the moment guideStale went true, which silently disappeared
  // a guide the team could otherwise still read and discuss, and produced a
  // flash-then-revert on load once the real (stale) state caught up with an
  // initial render computed before it was known. guideStale is still
  // computed below, just to surface a "this may be out of date" notice
  // (VisionStatusPanel) rather than hiding the canvas outright.
  const guideStale =
    !!lastGuideCompletedAt &&
    (openSessionData?.participants ?? []).some((p) => p.submitted_at && new Date(p.submitted_at) > new Date(lastGuideCompletedAt))
  const blockedFromCanvas = !!openSession && openSession.status !== 'guide_ready' && vision?.session_id !== openSession.id
  // A team that has already sent a vision out keeps seeing it while the next
  // version is being collected; only a first vision (or a stale draft) is
  // replaced by the progress view.
  // A draft counts too when the session collecting answers is a refresh of it:
  // the vision was reopened for editing after the new version had started, and
  // it is still the one the team is living with.
  const openSessionIsRefresh = !!(openSession?.framing as { basedOnVisionId?: string } | null)?.basedOnVisionId
  const refreshInProgress = blockedFromCanvas && !!vision && (vision.status !== 'draft' || openSessionIsRefresh)
  if (blockedFromCanvas && !refreshInProgress) {
    return (
      <>
        <PageHeader eyebrow="Reimagine" title="Vision creation process is in progress" />
        <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10">
          <VisionSessionProgress teamId={teamId} sessionId={openSession.id} canManage={canManage} />
        </div>
      </>
    )
  }

  if (!vision) {
    return (
      <>
        <PageHeader eyebrow="Reimagine" title="What are we creating?" subline="No vision yet. Everything else in this cycle takes its shape from here." />
        <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10">
          <Card>
            <div className="flex items-center justify-between gap-4">
              <p className="m-0 text-[13px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
                Start a vision session to co-create a shared north star with your team.
              </p>
              <Link to={`/teams/${teamId}/vision/start`}>
                <Button>Start</Button>
              </Link>
            </div>
          </Card>
        </div>
      </>
    )
  }

  const editable = vision.status === 'draft'
  const updateNodes = (nodes: VisionNode[]) => saveLayout.mutate({ nodes, edges: vision.layout.edges })

  return (
    <>
      <PageHeader
        eyebrow={`${editable ? 'Reimagine · Vision canvas' : 'Reimagine · Vision'}${vision.version > 1 ? ` · Version ${vision.version}` : ''}`}
        title="What are we creating?"
        subline="Synthesized from your team's reflections below."
      />
      <div className="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-10">
      {/* openSession is only ever non-null here once its guide is ready and
          blockedFromCanvas above already excluded the "not everyone's in
          yet" case for non-managers — this is the regenerate path, letting
          a manager who invited more people after generating re-run
          synthesis with their input included. */}
      {vision.status === 'draft' && vision.version > 1 && (
        <div
          className="rounded-[12px] px-3.5 py-2.5 text-[12.5px] font-medium"
          style={{ background: 'var(--color-eol-lavender-bg)', color: 'var(--color-eol-lavender-fg)' }}
        >
          Proposed version {vision.version}. The current vision stays in effect until this one is committed.
          {vision.previous_vision_id && (
            <>
              {' '}
              <Link to={`/teams/${teamId}/vision/versions/${vision.previous_vision_id}`} className="underline">
                See the current vision
              </Link>
            </>
          )}
        </div>
      )}
      {refreshInProgress && openSession && (
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="m-0 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
              A new version is in progress
            </h2>
            <p className="m-0 mt-0.5 text-[12.5px]" style={{ color: 'var(--color-eol-text-muted)' }}>
              The vision below stays in effect until the new one is committed.
            </p>
          </div>
          <VisionSessionProgress teamId={teamId} sessionId={openSession.id} canManage={canManage} />
        </div>
      )}
      {openSession && vision.status === 'draft' && !refreshInProgress && (
        <VisionStatusPanel teamId={teamId} sessionId={openSession.id} vision={vision} canManage={canManage} guideStale={guideStale} />
      )}
      {vision.status !== 'draft' && <CommitmentPanel teamId={teamId} vision={vision} canManage={canManage} canStartNewVersion={!refreshInProgress} />}
      {canManage && vision.status !== 'committed' && <ChangeRequestsCard visionId={vision.id} teamId={teamId} />}

      <VisionCanvas
        vision={vision}
        editable={editable}
        onChange={updateNodes}
        readOnlyNote={
          vision.status === 'committed'
            ? "This vision has been committed. It's read-only now."
            : "This vision is pending everyone's commitment. It's read-only until that's resolved."
        }
      />

      {vision.status === 'draft' && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <h2 className="m-0 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
              AI synthesis
            </h2>
            <TierBadge tier={4} />
          </div>
          <AlignmentGuideCard vision={vision} />
        </div>
      )}

      {vision.status !== 'draft' && (
        <div>
          <h2 className="m-0 mb-3 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
            Artifacts
          </h2>
          <ArtifactsSection teamId={teamId as string} visionId={vision.id} />
        </div>
      )}

      {vision.alignment_guide && (vision.status === 'draft' ? <RawAnswers sessionId={vision.session_id} /> : <HistorySection vision={vision} />)}

      {vision.status === 'draft' && (
        <div>
          <h2 className="m-0 mb-3 text-[16px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: 'var(--color-eol-text)' }}>
            Artifacts
          </h2>
          <ArtifactsSection teamId={teamId as string} visionId={vision.id} />
        </div>
      )}

      <PreviousVersions teamId={teamId} shownId={vision.id} />
      </div>
    </>
  )
}
