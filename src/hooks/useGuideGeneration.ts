import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { runState, type RunState } from '../lib/synthesisRun'
import { startVisionThemes } from './useVision'
import type { SynthesisJob } from '../lib/types'

// Starting a synthesis run and following it, shared by the vision canvas and
// the friction discussion guide.

type LatestRun = { job: SynthesisJob | null; state: RunState }

type Options = {
  sessionId: string | undefined
  /** Vision only: its canvas also depends on these team-level queries. */
  teamId?: string
  /** A guide from an earlier run exists, and a failed run must leave it showing. */
  hasGuide: boolean
}

async function fetchLatestJob(sessionId: string): Promise<SynthesisJob | null> {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('synthesis_jobs')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data
}

export function useGuideGeneration({ sessionId, teamId, hasGuide }: Options) {
  const queryClient = useQueryClient()
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState('')
  // A run the server never picked up. Its row stays `queued`, so remember it
  // here to avoid waiting on something that isn't happening.
  const [unstartedJobId, setUnstartedJobId] = useState<string | null>(null)
  const queryKey = ['synthesis-job', sessionId]

  // Everything the finished run may have changed, invalidated together so the
  // canvas and its status panel update in the same render.
  const refresh = () =>
    Promise.all(
      [
        ['convergence-session', sessionId],
        ...(teamId
          ? [
              ['visions', teamId],
              ['open-vision-session', teamId],
              ['latest-guide-completion', sessionId],
            ]
          : []),
      ].map((key) => queryClient.invalidateQueries({ queryKey: key }))
    )

  const latest = useQuery({
    queryKey,
    queryFn: async (): Promise<LatestRun> => {
      const job = await fetchLatestJob(sessionId as string)
      const state = runState(job)
      const before = queryClient.getQueryData<LatestRun>(queryKey)
      if ((before?.state === 'running' || before?.state === 'stalled') && state !== 'running' && state !== 'stalled') void refresh()
      // `state` is part of the data so that a run going stale re-renders.
      return { job, state }
    },
    enabled: !!sessionId,
    refetchInterval: (query) => {
      const state = query.state.data?.state
      return state === 'running' ? 2000 : state === 'stalled' ? 15000 : false
    },
  })

  const generate = async () => {
    if (!supabase || !sessionId) return
    setStarting(true)
    setStartError('')
    setUnstartedJobId(null)
    try {
      const { data: job, error: jobError } = await supabase.from('synthesis_jobs').insert({ session_id: sessionId }).select().single()
      if (jobError) throw jobError

      await supabase.from('convergence_sessions').update({ status: 'synthesizing' }).eq('id', sessionId)

      const { data: authData } = await supabase.auth.getSession()
      const { error: invokeError } = await supabase.functions.invoke('process-synthesis-job', {
        body: { jobId: job.id },
        headers: { Authorization: `Bearer ${authData.session?.access_token}` },
      })

      // A new canvas gets its themes built alongside, without holding it up.
      if (!invokeError && teamId) {
        const { data: vision } = await supabase.from('visions').select('id').eq('session_id', sessionId).maybeSingle()
        if (vision) startVisionThemes(queryClient, vision.id, teamId)
      }

      // An error here can mean the server reported a failure (the job says so),
      // or only that the connection dropped while it carries on (the job still
      // says `running`). Only a job still `queued` never started.
      if (invokeError && (await fetchLatestJob(sessionId))?.status === 'queued') {
        await supabase
          .from('convergence_sessions')
          .update({ status: hasGuide ? 'guide_ready' : 'ready' })
          .eq('id', sessionId)
        setUnstartedJobId(job.id)
        setStartError("We couldn't reach the server. Check your connection and try again.")
      }
    } catch {
      setStartError("That didn't start. Please try again.")
    } finally {
      await queryClient.invalidateQueries({ queryKey })
      await refresh()
      setStarting(false)
    }
  }

  const { job, state } = latest.data ?? { job: null, state: 'idle' as const }
  const unstarted = !!job && job.id === unstartedJobId
  const kept = hasGuide ? ' Your current guide is unchanged.' : ''
  const problem =
    startError ||
    (starting || unstarted
      ? ''
      : state === 'failed'
        ? `The last attempt didn't finish.${kept} Please try again.`
        : state === 'stalled'
          ? `This is taking longer than it should.${kept} You can try again.`
          : '')

  return {
    generate,
    generating: starting || (state === 'running' && !unstarted),
    problem,
  }
}
