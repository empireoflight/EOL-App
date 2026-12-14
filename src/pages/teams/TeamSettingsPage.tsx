import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { useTeam, useTeamMembers } from '../../hooks/useMyTeams'
import { Card } from '../../components/shared/Card'
import { Button } from '../../components/shared/Button'
import { PageHeader } from '../../components/shared/PageHeader'
import { LoadingScreen } from '../../components/shared/LoadingScreen'
import { ProfileQuestionEditor } from '../../components/team/ProfileQuestionEditor'
import { useProfileQuestions, useSaveProfileQuestions } from '../../hooks/useTeamProfiles'
import { Avatar } from '../../components/shared/Avatar'
import { useSetMemberRole } from '../../hooks/useSetMemberRole'
import { useSetTeamReminders } from '../../hooks/useTeamReminders'
import { useSetTeamType } from '../../hooks/useTeamType'
import { TEAM_TYPE_OPTIONS, type TeamType } from '../../lib/teamType'

// Two-step reveal-then-confirm, same shape as
// CancelFrictionSessionButton.tsx — the one other destructive-confirmation
// flow in the app.
function DeleteTeamSection({ teamId, teamName }: { teamId: string; teamName: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const handleDelete = async () => {
    if (!supabase) return
    setDeleting(true)
    setError('')
    try {
      const { error: deleteError } = await supabase.from('teams').delete().eq('id', teamId)
      if (deleteError) throw deleteError
      queryClient.invalidateQueries({ queryKey: ['my-teams'] })
      navigate('/teams')
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete this team.")
      setDeleting(false)
    }
  }

  return (
    <Card>
      <div className="mb-3 text-[13px] font-semibold" style={{ color: 'var(--color-eol-pink-strong)' }}>
        Danger zone
      </div>
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} className="text-[12.5px]" style={{ color: 'var(--color-eol-text-faint)' }}>
          Delete this team
        </button>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-lg border px-3.5 py-3" style={{ borderColor: 'var(--color-eol-pink)' }}>
          <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
            Delete {teamName}? Every experiment, vision, friction session, and check-in for this team is gone with
            it, along with everyone's membership. This can't be undone.
          </p>
          {error && (
            <p className="m-0 text-[12px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => void handleDelete()} loading={deleting} className="flex-1">
              Yes, delete
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)} className="flex-1">
              No, keep this team
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

function RemindersSection({ teamId, enabled }: { teamId: string; enabled: boolean }) {
  const setReminders = useSetTeamReminders(teamId)

  return (
    <Card>
      <button
        type="button"
        onClick={() => setReminders.mutate(!enabled)}
        disabled={setReminders.isPending}
        role="switch"
        aria-checked={enabled}
        className="flex w-full items-center justify-between gap-4 text-left"
      >
        <div>
          <div className="text-[13.5px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
            Reminder emails
          </div>
          <p className="m-0 mt-0.5 text-[12px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
            The Friday vibe check and due-date reminders, for everyone on this team. Turn off to pause them. Invites and other emails aren't affected.
          </p>
        </div>
        <span className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{ background: enabled ? 'var(--color-eol-accent)' : 'var(--color-eol-border-strong)' }}>
          <span
            className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform"
            style={{ left: 2, transform: enabled ? 'translateX(20px)' : 'translateX(0)' }}
          />
        </span>
      </button>
      {setReminders.isError && (
        <p className="m-0 mt-2 text-[12px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
          {setReminders.error instanceof Error ? setReminders.error.message : "Couldn't update reminder emails."}
        </p>
      )}
    </Card>
  )
}

function TeamTypeSection({ teamId, value }: { teamId: string; value: TeamType }) {
  const setType = useSetTeamType(teamId)

  return (
    <Card>
      <div className="mb-1 text-[13.5px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
        What kind of group is this?
      </div>
      <p className="m-0 mb-3 text-[12px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
        This sets whether people can bring each other into friction sessions, and softens a little of the wording for cohorts.
      </p>
      <div role="radiogroup" aria-label="What kind of group is this?" className="flex flex-col gap-2">
        {TEAM_TYPE_OPTIONS.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={setType.isPending}
              onClick={() => !selected && setType.mutate(option.value)}
              className="flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left"
              style={{ borderColor: selected ? 'var(--color-eol-accent)' : 'var(--color-eol-border-strong)', background: selected ? 'var(--color-eol-surface-light)' : 'transparent' }}
            >
              <span
                className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                style={{ borderColor: selected ? 'var(--color-eol-accent)' : 'var(--color-eol-border-strong)' }}
              >
                {selected && <span className="h-2 w-2 rounded-full" style={{ background: 'var(--color-eol-accent)' }} />}
              </span>
              <span>
                <span className="block text-[13px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
                  {option.title}
                </span>
                <span className="mt-0.5 block text-[12px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
                  {option.description}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {setType.isError && (
        <p className="m-0 mt-2 text-[12px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
          {setType.error instanceof Error ? setType.error.message : "Couldn't change the group type."}
        </p>
      )}
    </Card>
  )
}

type MemberRow = NonNullable<ReturnType<typeof useTeamMembers>['data']>[number]

// Two-step reveal-then-confirm, like the delete flow above, since a role
// change affects what that person can do across the team. Either direction can
// be undone from here, but the last facilitator can't be removed: a team with
// none would have nobody able to manage it.
function FacilitatorsSection({ teamId, members }: { teamId: string; members: MemberRow[] }) {
  const { user } = useAuth()
  const setRole = useSetMemberRole(teamId)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  const label = (m: MemberRow) => m.users?.name || m.users?.email || 'This person'
  const sorted = [...members].sort((a, b) => {
    if (a.team_role !== b.team_role) return a.team_role === 'facilitator' ? -1 : 1
    return label(a).localeCompare(label(b))
  })
  const facilitatorCount = members.filter((m) => m.team_role === 'facilitator').length

  return (
    <Card>
      <div className="mb-1 text-[13.5px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
        Facilitators
      </div>
      <p className="m-0 mb-3 text-[12px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
        Facilitators can invite people, run the vision and discussion guides, change these settings, and delete the team.
        What people write privately stays private to them, whatever their role.
      </p>
      <div className="flex flex-col gap-3">
        {sorted.map((m) => {
          const isFacilitator = m.team_role === 'facilitator'
          const isMe = m.user_id === user?.id
          const confirming = confirmingId === m.user_id
          // The last facilitator has no button at all (see the note below).
          const canChange = !isFacilitator || facilitatorCount > 1
          return (
            <div key={m.user_id} className="flex flex-col gap-2.5">
              <div className="flex items-center gap-3">
                <Avatar name={label(m)} avatarUrl={m.users?.avatar_url} />
                <div className="min-w-0 flex-1 text-[13px]" style={{ color: 'var(--color-eol-text)' }}>
                  {label(m)}
                  {isMe && (
                    <span className="ml-2 text-[11px]" style={{ color: 'var(--color-eol-text-faint)' }}>
                      you
                    </span>
                  )}
                  {isFacilitator && (
                    <span className="ml-2 text-[11px]" style={{ color: 'var(--color-eol-text-faint)' }}>
                      facilitator
                    </span>
                  )}
                </div>
                {canChange && !confirming && (
                  <button
                    type="button"
                    className="rounded-md border px-2.5 py-1 text-[11px]"
                    style={{ borderColor: 'var(--color-eol-border-strong)', color: 'var(--color-eol-text-muted)' }}
                    onClick={() => {
                      setRole.reset()
                      setConfirmingId(m.user_id)
                    }}
                  >
                    {isFacilitator ? (isMe ? 'Step down' : 'Remove facilitator') : 'Make facilitator'}
                  </button>
                )}
              </div>
              {confirming && (
                <div className="flex flex-col gap-2.5 rounded-lg border px-3.5 py-3" style={{ borderColor: 'var(--color-eol-border-strong)' }}>
                  <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
                    {!isFacilitator
                      ? `Make ${label(m)} a facilitator? They'll be able to do everything listed above. You can change this back here any time.`
                      : isMe
                        ? "Step down as a facilitator? You'll become a regular member and won't be able to open these settings. Another facilitator can make you one again."
                        : `Remove ${label(m)} as a facilitator? They'll become a regular member and lose the abilities listed above. You can make them a facilitator again here any time.`}
                  </p>
                  {setRole.isError && (
                    <p className="m-0 text-[12px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
                      {setRole.error instanceof Error ? setRole.error.message : "Couldn't change their role."}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button
                      onClick={() =>
                        setRole.mutate(
                          { userId: m.user_id, role: isFacilitator ? 'member' : 'facilitator' },
                          { onSuccess: () => setConfirmingId(null) }
                        )
                      }
                      loading={setRole.isPending}
                      className="flex-1"
                    >
                      {!isFacilitator ? 'Yes, make facilitator' : isMe ? 'Yes, step down' : 'Yes, remove'}
                    </Button>
                    <Button variant="secondary" onClick={() => setConfirmingId(null)} className="flex-1">
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {facilitatorCount === 1 && members.length > 1 && (
        <p className="m-0 mt-3 text-[11.5px]" style={{ color: 'var(--color-eol-text-faint)' }}>
          A team needs at least one facilitator, so make someone else a facilitator before stepping down.
        </p>
      )}
    </Card>
  )
}

function ProfileQuestionsSection({ teamId }: { teamId: string }) {
  const { questions, updatedAt, isLoading } = useProfileQuestions(teamId)
  const save = useSaveProfileQuestions(teamId)

  return (
    <Card>
      <div className="mb-3 text-[13px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
        Profile questions
      </div>
      {isLoading ? (
        <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-text-faint)' }}>
          Loading…
        </p>
      ) : (
        <ProfileQuestionEditor
          key={updatedAt ?? 'defaults'}
          saved={questions}
          onSave={(next) => save.mutate(next)}
          saving={save.isPending}
          error={save.isError ? (save.error instanceof Error ? save.error.message : "Couldn't save the questions.") : undefined}
        />
      )}
    </Card>
  )
}

export default function TeamSettingsPage() {
  const { teamId } = useParams<{ teamId: string }>()
  const { user } = useAuth()
  const { data: team, isLoading: teamLoading } = useTeam(teamId)
  const { data: members, isLoading: membersLoading } = useTeamMembers(teamId)

  if (teamLoading || membersLoading) return <LoadingScreen />

  // Mirrors the RLS policy on teams (facilitators only) — see
  // TeamInvitePanel.tsx for the same check on invites.
  const canManage = members?.find((m) => m.user_id === user?.id)?.team_role === 'facilitator'

  return (
    <>
      <PageHeader title="Team settings" />
      <div className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-10">
        {!canManage ? (
          <Card>
            <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-text-faint)' }}>
              Only your team's facilitator can manage team settings.
            </p>
          </Card>
        ) : (
          <>
            {!team?.is_solo && <FacilitatorsSection teamId={teamId as string} members={members ?? []} />}
            <RemindersSection teamId={teamId as string} enabled={team?.reminders_enabled ?? true} />
            {!team?.is_solo && <TeamTypeSection teamId={teamId as string} value={team?.team_type ?? 'team'} />}
            {!team?.is_solo && <ProfileQuestionsSection teamId={teamId as string} />}
            <DeleteTeamSection teamId={teamId as string} teamName={team?.name ?? 'this team'} />
          </>
        )}
      </div>
    </>
  )
}
