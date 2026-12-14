import { useState } from 'react'
import { useVision } from '../../hooks/useVision'
import { Card } from '../shared/Card'
import { VisionCanvas } from '../vision/VisionCanvas'

// Shown above the questions when the team is refreshing a vision it already
// has, so everyone answers with the current vision in front of them. Read-only.
export function CurrentVisionCard({ visionId }: { visionId: string }) {
  const { data: vision } = useVision(visionId)
  const [open, setOpen] = useState(true)
  if (!vision) return null

  return (
    <Card>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 text-left">
        <div>
          <div className="text-[13px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
            Where we are now
          </div>
          <div className="text-[12px]" style={{ color: 'var(--color-eol-text-muted)' }}>
            Version {vision.version} of the vision. Keep it in mind as you answer.
          </div>
        </div>
        <span className="shrink-0 text-[11px] font-semibold" style={{ color: 'var(--color-eol-accent-label)' }}>
          {open ? 'Hide' : 'Show'}
        </span>
      </button>
      {open && (
        <div className="mt-4 flex flex-col gap-6 border-t pt-4" style={{ borderColor: 'var(--color-eol-border)' }}>
          <VisionCanvas vision={vision} editable={false} onChange={() => undefined} />
        </div>
      )}
    </Card>
  )
}
