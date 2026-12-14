import type { ReactNode } from 'react'
import { useVisionChangeRequests } from '../../hooks/useVision'
import { useTeamMembers } from '../../hooks/useMyTeams'
import { Card } from '../shared/Card'
import { Avatar } from '../shared/Avatar'

// What teammates asked to change, for the facilitator to work through. The
// database only returns these to facilitators and to whoever wrote each one,
// so only render this for someone who manages the vision. Open requests
// resolve themselves when the vision is sent out for approval again. Renders
// nothing when there are none.
export function ChangeRequestsCard({ visionId, teamId, children }: { visionId: string; teamId: string | undefined; children?: ReactNode }) {
  const { data: requests } = useVisionChangeRequests(visionId)
  const { data: members } = useTeamMembers(teamId)
  const open = (requests ?? []).filter((r) => !r.resolved_at)
  if (open.length === 0) return null

  const memberFor = (userId: string) => (members ?? []).find((m) => m.user_id === userId)

  return (
    <Card>
      <div className="text-[14px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
        {open.length === 1 ? 'A teammate asked for changes' : `${open.length} teammates asked for changes`}
      </div>
      <p className="m-0 mb-3 text-[12.5px]" style={{ color: 'var(--color-eol-text-muted)' }}>
        Only you and the person who asked can see these. Edit the vision, then send it out again and everyone commits to the new version.
      </p>
      <div className="flex flex-col gap-3">
        {open.map((r) => {
          const member = memberFor(r.user_id)
          const name = member?.users?.name ?? 'A teammate'
          return (
            <div key={r.id} className="flex items-start gap-3">
              <Avatar name={name} avatarUrl={member?.users?.avatar_url} size={26} />
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-medium" style={{ color: 'var(--color-eol-text)' }}>
                  {name}
                  <span className="ml-2 font-normal" style={{ color: 'var(--color-eol-text-faint)' }}>
                    {new Date(r.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </span>
                </div>
                <p className="m-0 mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
                  {r.message}
                </p>
              </div>
            </div>
          )
        })}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </Card>
  )
}
