import { describe, expect, it } from 'vitest'
import { describeCurrentVision, LAYOUT_REFRESH_INSTRUCTIONS } from '../../supabase/functions/_shared/ai/visionContext'

const nodes = [
  { kind: 'north_star', text: 'We are a team people are proud to belong to.' },
  { kind: 'pillar', text: 'Shared ownership' },
  { kind: 'pillar', text: 'Honest feedback' },
  { kind: 'practice', text: 'We review work together every Friday.' },
]

describe('describeCurrentVision', () => {
  it('is empty for a first vision, so nothing about a current vision is sent', () => {
    expect(describeCurrentVision(undefined)).toBe('')
  })

  it('names the version and lists the north star, pillars and practices', () => {
    const text = describeCurrentVision({ version: 2, nodes })
    expect(text).toContain('version 2')
    expect(text).toContain('North star: We are a team people are proud to belong to.')
    expect(text).toContain('- Shared ownership')
    expect(text).toContain('- Honest feedback')
    expect(text).toContain('- We review work together every Friday.')
  })

  it('leaves out kinds that have nothing in them', () => {
    expect(describeCurrentVision({ version: 1, nodes })).not.toContain('Signals')
  })

  it('skips blank lines and sends nothing when there is no usable text', () => {
    expect(describeCurrentVision({ version: 1, nodes: [{ kind: 'pillar', text: '  ' }] })).toBe('')
  })
})

describe('LAYOUT_REFRESH_INSTRUCTIONS', () => {
  it('tells the model to build on the vision and not invent anything', () => {
    expect(LAYOUT_REFRESH_INSTRUCTIONS).toMatch(/build on it/i)
    expect(LAYOUT_REFRESH_INSTRUCTIONS).toMatch(/nobody said/i)
  })
})
