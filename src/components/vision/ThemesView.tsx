import { useState } from 'react'
import { useConvergenceSession } from '../../hooks/useConvergenceSession'
import { useBuildVisionThemes } from '../../hooks/useVision'
import type { Vision, VisionTheme } from '../../lib/types'
import { Button } from '../shared/Button'
import { Card } from '../shared/Card'

// Past this many people the dots stop being countable at a glance.
const MAX_DOTS = 8

function Tag({ children }: { children: string }) {
  return (
    <span
      className="whitespace-nowrap rounded border border-dashed px-1.5 text-[11px]"
      style={{ borderColor: 'var(--color-eol-border-strong)', color: 'var(--color-eol-text-muted)' }}
    >
      {children}
    </span>
  )
}

function ThemeRow({ theme, people }: { theme: VisionTheme; people: number }) {
  const [open, setOpen] = useState(false)

  return (
    <li className="border-t py-2 first:border-t-0" style={{ borderColor: 'var(--color-eol-border)' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-start justify-between gap-3 text-left">
        <span className="min-w-0 text-[13px] leading-snug" style={{ color: 'var(--color-eol-text)' }}>
          {theme.label} {theme.split && <Tag>pulls both ways</Tag>} {!theme.onCanvas && <Tag>not on canvas</Tag>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          {people <= MAX_DOTS && (
            <span aria-hidden="true" className="flex gap-0.5">
              {Array.from({ length: people }, (_, i) => (
                <span
                  key={i}
                  className="h-1.5 w-1.5 rounded-full border"
                  style={{ borderColor: 'var(--color-eol-accent-label)', background: i < theme.count ? 'var(--color-eol-accent-label)' : 'transparent' }}
                />
              ))}
            </span>
          )}
          <span className="text-[11px]" style={{ color: 'var(--color-eol-text-muted)' }}>
            {theme.count} of {people}
          </span>
        </span>
      </button>
      {open && (
        <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0 text-[12px] leading-relaxed" style={{ color: 'var(--color-eol-text-secondary)' }}>
          {theme.quotes.map((quote, i) => (
            <li key={i}>“{quote}”</li>
          ))}
          {theme.quotes.length < theme.count && (
            <li style={{ color: 'var(--color-eol-text-faint)' }}>Some words are left out here to protect privacy.</li>
          )}
        </ul>
      )}
    </li>
  )
}

export function ThemesView({ vision, canManage }: { vision: Vision; canManage: boolean }) {
  const { build, building, failed } = useBuildVisionThemes(vision.id, vision.team_id)
  const { data: sessionData } = useConvergenceSession(vision.session_id ?? undefined)
  const themes = vision.themes

  const outOfDate =
    !!themes && (sessionData?.participants ?? []).some((p) => p.submitted_at && new Date(p.submitted_at) > new Date(themes.generatedAt))

  const problem = failed && (
    <p className="m-0 text-[12.5px]" style={{ color: 'var(--color-eol-pink-strong)' }}>
      Couldn't build themes. Please try again.
    </p>
  )

  if (!themes) {
    return (
      <Card>
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-[13px]" style={{ color: 'var(--color-eol-text-secondary)' }}>
            {building
              ? 'Grouping the answers into themes. This takes a minute or two.'
              : canManage
                ? 'See what came up, and how many people raised each thing. Your canvas stays as it is.'
                : 'No themes yet. Your facilitator can build them.'}
          </p>
          {problem}
          {canManage && (
            <Button onClick={build} loading={building}>
              Build themes
            </Button>
          )}
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[12px]" style={{ color: 'var(--color-eol-text-muted)' }}>
        From {themes.participantCount} {themes.participantCount === 1 ? "person's" : "people's"} answers. Select a theme to see their words. “Not on canvas”
        compares with the canvas as it read when these were built.
      </p>
      {outOfDate && (
        <p className="m-0 text-[12.5px] font-medium" style={{ color: 'var(--color-eol-pink-strong)' }}>
          These themes may be out of date: someone has answered since they were built.
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
        {themes.sections.map((section) => (
          <Card key={section.title}>
            <h3 className="m-0 mb-1 text-[13.5px] font-semibold" style={{ color: 'var(--color-eol-text)' }}>
              {section.title}
            </h3>
            <ul className="m-0 list-none p-0">
              {section.themes.map((theme, i) => (
                <ThemeRow key={`${theme.label}-${i}`} theme={theme} people={themes.participantCount} />
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {problem}
      {canManage && (
        <Button variant="secondary" onClick={build} loading={building} className="self-start">
          Refresh themes
        </Button>
      )}
    </div>
  )
}
