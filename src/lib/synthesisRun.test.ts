import { describe, expect, it } from 'vitest'
import { runState } from './synthesisRun'

const now = new Date('2026-12-07T12:00:00Z').getTime()
const job = (status: 'queued' | 'running' | 'succeeded' | 'failed', secondsAgo: number) => ({
  status,
  created_at: new Date(now - secondsAgo * 1000).toISOString(),
})

describe('runState', () => {
  it('is idle with no run, or a finished one', () => {
    expect(runState(null, now)).toBe('idle')
    expect(runState(job('succeeded', 5), now)).toBe('idle')
  })

  it('reports a failure however old it is', () => {
    expect(runState(job('failed', 5), now)).toBe('failed')
    expect(runState(job('failed', 86_400), now)).toBe('failed')
  })

  it('is running while the server could still be working', () => {
    expect(runState(job('queued', 5), now)).toBe('running')
    expect(runState(job('running', 150), now)).toBe('running')
  })

  // The case that left a team's canvas spinning with no way to retry.
  it('gives up on a run that was never finished or never picked up', () => {
    expect(runState(job('running', 181), now)).toBe('stalled')
    expect(runState(job('queued', 31), now)).toBe('stalled')
  })
})
