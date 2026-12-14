import { describe, expect, it } from 'vitest'
import { pickActiveVision, pickVisionForCommitment, previousVersions } from './visionVersions'

type Row = { id: string; status: 'draft' | 'pending_commitment' | 'committed'; created_at: string }
const row = (id: string, status: Row['status'], day: number): Row => ({ id, status, created_at: `2026-0${day}-01T00:00:00Z` })

describe('pickActiveVision', () => {
  it('is null when the team has no vision', () => {
    expect(pickActiveVision<Row>([])).toBeNull()
  })

  it('returns a lone first draft', () => {
    expect(pickActiveVision([row('a', 'draft', 1)])?.id).toBe('a')
  })

  it('keeps the committed version while a newer one is still a draft', () => {
    expect(pickActiveVision([row('v2', 'draft', 3), row('v1', 'committed', 1)])?.id).toBe('v1')
  })

  it('keeps the committed version while a newer one is out for commitment', () => {
    expect(pickActiveVision([row('v2', 'pending_commitment', 3), row('v1', 'committed', 1)])?.id).toBe('v1')
  })

  it('switches to the newer version once it is committed', () => {
    expect(pickActiveVision([row('v1', 'committed', 1), row('v2', 'committed', 3)])?.id).toBe('v2')
  })

  it('prefers a pending version over a newer draft when nothing is committed', () => {
    expect(pickActiveVision([row('v2', 'draft', 3), row('v1', 'pending_commitment', 1)])?.id).toBe('v1')
  })

  it('takes the newest of several pending versions', () => {
    expect(pickActiveVision([row('v1', 'pending_commitment', 1), row('v2', 'pending_commitment', 3)])?.id).toBe('v2')
  })
})

describe('pickVisionForCommitment', () => {
  it('is the refresh once it has been sent, even though the old version is committed', () => {
    expect(pickVisionForCommitment([row('v1', 'committed', 1), row('v2', 'pending_commitment', 3)])?.id).toBe('v2')
  })

  it('stays on the pending version while the refresh is still a draft', () => {
    expect(pickVisionForCommitment([row('v1', 'pending_commitment', 1), row('v2', 'draft', 3)])?.id).toBe('v1')
  })

  it('falls back to the committed version when nothing is pending', () => {
    expect(pickVisionForCommitment([row('v1', 'committed', 1), row('v2', 'draft', 3)])?.id).toBe('v1')
  })
})

describe('previousVersions', () => {
  it('lists the others newest first', () => {
    const rows = [row('v1', 'committed', 1), row('v3', 'draft', 5), row('v2', 'committed', 3)]
    expect(previousVersions(rows, 'v3').map((v) => v.id)).toEqual(['v2', 'v1'])
  })
})
