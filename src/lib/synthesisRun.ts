import type { SynthesisJob } from './types'

// What the screen should make of the latest generation run. The job row is the
// only record of it, and a run that the server never finished writing about
// (killed, or never started) would otherwise read as "in progress" forever.

export type RunState = 'idle' | 'running' | 'stalled' | 'failed'

// The server picks a job up within a second or two of being asked.
const QUEUED_LIMIT_MS = 30_000
// The server gives up on its own after two minutes.
const RUNNING_LIMIT_MS = 3 * 60_000

export function runState(job: Pick<SynthesisJob, 'status' | 'created_at'> | null | undefined, now: number = Date.now()): RunState {
  if (!job || job.status === 'succeeded') return 'idle'
  if (job.status === 'failed') return 'failed'
  const age = now - new Date(job.created_at).getTime()
  return age > (job.status === 'queued' ? QUEUED_LIMIT_MS : RUNNING_LIMIT_MS) ? 'stalled' : 'running'
}
