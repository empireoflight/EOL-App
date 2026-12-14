import type { Vision } from './types'

// A team can have several vision rows over time: each refresh is a new one.
// Most of the app wants "what we're working towards right now", which is NOT
// simply the newest row, because a new version that is still being drafted
// shouldn't replace the live one until the team commits to it.

type VersionRow = Pick<Vision, 'status' | 'created_at'>

const newestFirst = <T extends VersionRow>(rows: T[]): T[] =>
  [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))

// The vision the rest of the app should treat as current:
//   1. the newest committed one
//   2. otherwise the newest one that's been sent for commitment
//   3. otherwise the newest row (a first vision still being drafted)
export function pickActiveVision<T extends VersionRow>(visions: T[]): T | null {
  const sorted = newestFirst(visions)
  return (
    sorted.find((v) => v.status === 'committed') ??
    sorted.find((v) => v.status === 'pending_commitment') ??
    sorted[0] ??
    null
  )
}

// The vision people are being asked to commit to: the newest one that's out for
// commitment (a refresh sent for approval beats the committed version it will
// replace), otherwise the current one.
export function pickVisionForCommitment<T extends VersionRow>(visions: T[]): T | null {
  return newestFirst(visions).find((v) => v.status === 'pending_commitment') ?? pickActiveVision(visions)
}

// Every version except the newest row the Reimagine tab is already showing,
// newest first, for the "Previous versions" list.
export function previousVersions<T extends VersionRow & { id: string }>(visions: T[], shownId: string | undefined): T[] {
  return newestFirst(visions).filter((v) => v.id !== shownId)
}
