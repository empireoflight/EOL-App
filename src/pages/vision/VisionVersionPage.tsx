import { Link, useParams } from 'react-router-dom'
import { useVision } from '../../hooks/useVision'
import { PageHeader } from '../../components/shared/PageHeader'
import { LoadingScreen } from '../../components/shared/LoadingScreen'
import { Card } from '../../components/shared/Card'
import { VisionCanvas } from '../../components/vision/VisionCanvas'

const STATUS_LINE = {
  draft: 'This version was a draft and was never sent for commitment.',
  pending_commitment: 'This version was sent for commitment.',
  committed: 'The team committed to this version.',
} as const

// A past version of the vision, read-only. Reached from "Previous versions" on
// the Reimagine tab, or from the banner on a proposed new version.
export default function VisionVersionPage() {
  const { teamId, visionId } = useParams<{ teamId: string; visionId: string }>()
  const { data: vision, isLoading, isError } = useVision(visionId)

  if (isLoading) return <LoadingScreen />

  const back = (
    <Link to={`/teams/${teamId}/vision`} className="text-[13px] font-semibold" style={{ color: 'var(--color-eol-accent-label)' }}>
      &larr; Back to the vision
    </Link>
  )

  if (isError || !vision || vision.team_id !== teamId) {
    return (
      <>
        <PageHeader eyebrow="Reimagine · Previous version" title="We couldn't find that version" />
        <div className="mx-auto flex max-w-xl flex-col gap-4 px-6 py-10">
          <Card>
            <p className="m-0 text-[13px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
              It may have been removed, or the link may be wrong.
            </p>
          </Card>
          {back}
        </div>
      </>
    )
  }

  const date = new Date(vision.committed_at ?? vision.created_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })

  return (
    <>
      <PageHeader eyebrow="Reimagine · Previous version" title={`Version ${vision.version}`} subline={`${STATUS_LINE[vision.status]} ${date}.`} />
      <div className="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-10">
        {back}
        <VisionCanvas vision={vision} editable={false} onChange={() => undefined} />
      </div>
    </>
  )
}
