import { useState } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useRequestVisionChanges, useVisionChangeRequests } from '../../hooks/useVision'
import { Card } from '../shared/Card'
import { Button } from '../shared/Button'
import { Textarea } from '../shared/Input'

const MAX_LENGTH = 2000

// For a teammate who isn't ready to say "I'm in": what would they change? Goes
// to the team's facilitators only. Shows the person their own earlier requests
// so they can see it was sent.
export function AskForChanges({ visionId, teamId }: { visionId: string; teamId: string | undefined }) {
  const { user } = useAuth()
  const { data: requests } = useVisionChangeRequests(visionId)
  const request = useRequestVisionChanges(visionId, teamId)
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')

  const mine = (requests ?? []).filter((r) => r.user_id === user?.id && !r.resolved_at)

  const submit = () => {
    if (!message.trim()) return
    request.mutate(message, {
      onSuccess: () => {
        setMessage('')
        setOpen(false)
      },
    })
  }

  return (
    <Card>
      <div className="text-[14px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
        Not quite right?
      </div>
      {!open ? (
        <>
          <div className="mb-3 text-[12.5px]" style={{ color: 'var(--color-eol-text-muted)' }}>
            Ask for changes before you commit. Only the facilitators see what you write.
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              request.reset()
              setOpen(true)
            }}
            className="w-full"
          >
            Ask for changes
          </Button>
        </>
      ) : (
        <div className="mt-2 flex flex-col gap-2.5">
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={MAX_LENGTH}
            rows={4}
            placeholder="What would you change, and why?"
            aria-label="What would you change?"
          />
          {request.isError && (
            <p className="m-0 text-[12px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
              {request.error instanceof Error ? request.error.message : "Couldn't send that. Please try again."}
            </p>
          )}
          <div className="flex gap-2">
            <Button onClick={submit} loading={request.isPending} disabled={!message.trim()} className="flex-1">
              Send to facilitators
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} className="flex-1">
              Cancel
            </Button>
          </div>
        </div>
      )}
      {mine.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t pt-3" style={{ borderColor: 'var(--color-eol-border)' }}>
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-eol-text-faint)' }}>
            Sent to your facilitators
          </div>
          {mine.map((r) => (
            <p key={r.id} className="m-0 whitespace-pre-wrap text-[12.5px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
              {r.message}
            </p>
          ))}
        </div>
      )}
    </Card>
  )
}
