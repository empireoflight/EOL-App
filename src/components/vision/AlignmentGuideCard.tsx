import { useTeam } from '../../hooks/useMyTeams'
import { alignmentLabels } from '../../lib/teamType'
import type { Vision } from '../../lib/types'
import { Card } from '../shared/Card'

// Bullets now; guides saved earlier hold a paragraph.
function Points({ value }: { value: string | string[] }) {
  const style = { color: 'var(--color-eol-text-secondary)' }
  if (!Array.isArray(value)) {
    return (
      <p className="m-0 text-[12.5px] leading-relaxed" style={style}>
        {value}
      </p>
    )
  }
  return (
    <ul className="m-0 flex flex-col gap-1 pl-4 text-[12.5px] leading-relaxed" style={style}>
      {value.map((point, i) => (
        <li key={i}>{point}</li>
      ))}
    </ul>
  )
}

export function AlignmentGuideCard({ vision }: { vision: Vision }) {
  const { data: team } = useTeam(vision.team_id)
  const labels = alignmentLabels(team?.team_type)
  const guide = vision.alignment_guide
  if (!guide) return null

  return (
    <Card>
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-eol-accent-label)' }}>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--color-eol-alignment-dot)' }} />
            {labels.common}
          </div>
          <Points value={guide.alignment} />
        </div>
        {guide.disconnect.length > 0 && (
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-eol-pink-strong)' }}>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--color-eol-disconnect-dot)' }} />
              {labels.differences}
            </div>
            <Points value={guide.disconnect} />
          </div>
        )}
        {guide.uniquePerspectives?.length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-tier2-fg)' }}>
              Worth talking about
            </div>
            <Points value={guide.uniquePerspectives} />
          </div>
        )}
      </div>
    </Card>
  )
}
