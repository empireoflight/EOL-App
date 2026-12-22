import { useState } from 'react'
import type { Vision } from '../../lib/types'
import { AlignmentGuideCard } from './AlignmentGuideCard'
import { ThemesView } from './ThemesView'

const TABS = [
  { id: 'themes', label: 'Themes' },
  { id: 'synthesis', label: 'AI synthesis' },
] as const

// Two ways of reading the same answers: what came up and how widely, or where
// the group agrees and differs.
export function SynthesisTabs({ vision, canManage }: { vision: Vision; canManage: boolean }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('themes')

  if (!vision.alignment_guide) {
    return (
      <p className="m-0 text-[13px]" style={{ color: 'var(--color-eol-text-faint)' }}>
        No alignment guide generated yet. Individual answers stay private until it's ready.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" className="flex gap-5 border-b" style={{ borderColor: 'var(--color-eol-border)' }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className="-mb-px border-b-2 pb-2 text-[13px] font-semibold"
            style={{
              borderColor: tab === t.id ? 'var(--color-eol-accent-label)' : 'transparent',
              color: tab === t.id ? 'var(--color-eol-text)' : 'var(--color-eol-text-muted)',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tab === 'themes' ? <ThemesView vision={vision} canManage={canManage} /> : <AlignmentGuideCard vision={vision} />}</div>
    </div>
  )
}
