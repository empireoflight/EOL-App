import { useIsMutating, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Vision, VisionChangeRequest, VisionCommitment } from '../lib/types'
import { pickActiveVision, pickVisionForCommitment } from '../lib/visionVersions'

// Every vision row the team has had, newest first. A refresh is a new row, so
// "the vision" depends on who's asking: the Reimagine tab wants the newest row
// (useTeamVision), most of the app wants the one currently in force
// (useActiveVision), and the commit page wants the one people are being asked
// to commit to (useVisionForCommitment). All three share one cached query.
const visionsKey = (teamId: string | undefined) => ['visions', teamId] as const

function useTeamVisionRows<T>(teamId: string | undefined, select: (visions: Vision[]) => T) {
  return useQuery({
    queryKey: visionsKey(teamId),
    queryFn: async (): Promise<Vision[]> => {
      if (!supabase) throw new Error('Supabase is not configured')
      const { data, error } = await supabase
        .from('visions')
        .select('*')
        .eq('team_id', teamId as string)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data
    },
    select,
    enabled: !!teamId,
  })
}

export function useTeamVisions(teamId: string | undefined) {
  return useTeamVisionRows(teamId, (visions) => visions)
}

// The newest row, whatever its status: what the Reimagine tab is working on.
export function useTeamVision(teamId: string | undefined) {
  return useTeamVisionRows(teamId, (visions): Vision | null => visions[0] ?? null)
}

// What the team is working towards right now. A new version that is still
// being drafted does not replace it.
export function useActiveVision(teamId: string | undefined) {
  return useTeamVisionRows(teamId, (visions): Vision | null => pickActiveVision(visions))
}

export function useVisionForCommitment(teamId: string | undefined) {
  return useTeamVisionRows(teamId, (visions): Vision | null => pickVisionForCommitment(visions))
}

export function useVision(visionId: string | undefined) {
  return useQuery({
    queryKey: ['vision-by-id', visionId],
    queryFn: async (): Promise<Vision> => {
      if (!supabase) throw new Error('Supabase is not configured')
      const { data, error } = await supabase.from('visions').select('*').eq('id', visionId as string).single()
      if (error) throw error
      return data
    },
    enabled: !!visionId,
  })
}

// Building the Themes view. Shared by the Themes tab's button and by canvas
// generation, which starts it on its own, so both report through one mutation
// key and the tab can say it's working whoever began it.
const themesKey = (visionId: string | undefined) => ['vision-themes', visionId] as const

function themesMutation(queryClient: QueryClient, visionId: string | undefined, teamId: string | undefined) {
  return {
    mutationKey: themesKey(visionId),
    mutationFn: async () => {
      if (!supabase || !visionId) throw new Error('Not ready')
      const { error } = await supabase.functions.invoke('generate-vision-themes', { body: { visionId } })
      if (error) throw error
    },
    // A dropped connection can still have saved them, so look either way.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['vision-by-id', visionId] }),
        queryClient.invalidateQueries({ queryKey: visionsKey(teamId) }),
      ]),
  }
}

export function startVisionThemes(queryClient: QueryClient, visionId: string, teamId: string) {
  // Nobody is waiting on this one; a failure leaves the tab's button to retry.
  void queryClient
    .getMutationCache()
    .build(queryClient, themesMutation(queryClient, visionId, teamId))
    .execute(undefined)
    .catch(() => {})
}

export function useBuildVisionThemes(visionId: string | undefined, teamId: string | undefined) {
  const queryClient = useQueryClient()
  const mutation = useMutation(themesMutation(queryClient, visionId, teamId))
  const building = useIsMutating({ mutationKey: themesKey(visionId) }) > 0
  return { build: () => mutation.mutate(), building, failed: mutation.isError && !building }
}

export function useSaveVisionLayout(visionId: string | undefined, teamId?: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (layout: Vision['layout']) => {
      if (!supabase || !visionId) throw new Error('Not ready')
      const { error } = await supabase.from('visions').update({ layout }).eq('id', visionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vision-by-id', visionId] })
      // VisionHomePage reads via useTeamVision, keyed by teamId, not visionId —
      // without this the edit only shows up after a manual reload.
      if (teamId) queryClient.invalidateQueries({ queryKey: visionsKey(teamId) })
    },
  })
}

export function useVisionCommitments(visionId: string | undefined) {
  return useQuery({
    queryKey: ['vision-commitments', visionId],
    queryFn: async (): Promise<VisionCommitment[]> => {
      if (!supabase) throw new Error('Supabase is not configured')
      const { data, error } = await supabase.from('vision_commitments').select('*').eq('vision_id', visionId as string)
      if (error) throw error
      return data
    },
    enabled: !!visionId,
  })
}

// The three lifecycle transitions (send/commit/revise) all cross the
// "co-edit while draft" RLS boundary, so each is a security-definer RPC
// rather than a plain table update — see the migration for why.
function useVisionLifecycleInvalidation(visionId: string | undefined, teamId: string | undefined) {
  const queryClient = useQueryClient()
  return () => {
    queryClient.invalidateQueries({ queryKey: ['vision-by-id', visionId] })
    queryClient.invalidateQueries({ queryKey: ['vision-commitments', visionId] })
    queryClient.invalidateQueries({ queryKey: ['vision-change-requests', visionId] })
    queryClient.invalidateQueries({ queryKey: ['vision-change-request-count', visionId] })
    if (teamId) queryClient.invalidateQueries({ queryKey: visionsKey(teamId) })
  }
}

export function useSendVisionForApproval(visionId: string | undefined, teamId?: string) {
  const invalidate = useVisionLifecycleInvalidation(visionId, teamId)
  return useMutation({
    mutationFn: async () => {
      if (!supabase || !visionId) throw new Error('Not ready')
      const { error } = await supabase.rpc('send_vision_for_approval', { p_vision_id: visionId })
      if (error) throw error
      // Fire-and-forget — the vision is already sent for approval even if
      // the email call fails, same pattern as team invites.
      void supabase.functions.invoke('send-vision-ready-email', { body: { visionId } })
    },
    onSuccess: invalidate,
  })
}

export function useCommitToVision(visionId: string | undefined, teamId?: string) {
  const invalidate = useVisionLifecycleInvalidation(visionId, teamId)
  return useMutation({
    mutationFn: async (note?: string) => {
      if (!supabase || !visionId) throw new Error('Not ready')
      const { error } = await supabase.rpc('commit_to_vision', { p_vision_id: visionId, p_note: note ?? null })
      if (error) throw error
    },
    onSuccess: invalidate,
  })
}

export function useReviseVision(visionId: string | undefined, teamId?: string) {
  const invalidate = useVisionLifecycleInvalidation(visionId, teamId)
  return useMutation({
    mutationFn: async () => {
      if (!supabase || !visionId) throw new Error('Not ready')
      const { error } = await supabase.rpc('revise_vision', { p_vision_id: visionId })
      if (error) throw error
    },
    onSuccess: invalidate,
  })
}

// What teammates asked to change. The database only returns these to the
// team's facilitators and to the person who wrote each one, so a regular member
// sees just their own.
export function useVisionChangeRequests(visionId: string | undefined) {
  return useQuery({
    queryKey: ['vision-change-requests', visionId],
    queryFn: async (): Promise<VisionChangeRequest[]> => {
      if (!supabase) throw new Error('Supabase is not configured')
      const { data, error } = await supabase
        .from('vision_change_requests')
        .select('*')
        .eq('vision_id', visionId as string)
        .order('created_at', { ascending: true })
      if (error) throw error
      return data
    },
    enabled: !!visionId,
  })
}

// How many requests are still open, for any team member: no names, no text.
export function useVisionChangeRequestCount(visionId: string | undefined) {
  return useQuery({
    queryKey: ['vision-change-request-count', visionId],
    queryFn: async (): Promise<number> => {
      if (!supabase) throw new Error('Supabase is not configured')
      const { data, error } = await supabase.rpc('vision_open_change_request_count', { p_vision_id: visionId as string })
      if (error) throw error
      return data ?? 0
    },
    enabled: !!visionId,
  })
}

export function useRequestVisionChanges(visionId: string | undefined, teamId?: string) {
  const invalidate = useVisionLifecycleInvalidation(visionId, teamId)
  return useMutation({
    mutationFn: async (message: string) => {
      if (!supabase || !visionId) throw new Error('Not ready')
      const { error } = await supabase.rpc('request_vision_changes', { p_vision_id: visionId, p_message: message })
      if (error) throw error
      // Fire-and-forget, like the other vision emails: the request is saved
      // even if the email to the facilitators fails.
      void supabase.functions.invoke('send-vision-changes-requested-email', { body: { visionId } })
    },
    onSuccess: invalidate,
  })
}

export type VisionAnswer = {
  userId: string
  userName: string
  userAvatarUrl: string | null
  content: Record<string, string>
}

// Reads private_reflections directly rather than joining to `users` in one
// query — the FK is to auth.users, not public.users, so PostgREST can't
// embed the name; same two-step shape useConvergenceSession.ts's
// fetchSession already uses for the same reason.
export function useVisionAnswers(sessionId: string | undefined) {
  return useQuery({
    queryKey: ['vision-answers', sessionId],
    queryFn: async (): Promise<VisionAnswer[]> => {
      if (!supabase) throw new Error('Supabase is not configured')
      const { data: reflections, error: reflectionsError } = await supabase
        .from('private_reflections')
        .select('user_id, content, created_at')
        .eq('session_id', sessionId as string)
        .eq('kind', 'vision_answer')
        .order('created_at', { ascending: true })
      if (reflectionsError) throw reflectionsError
      if (!reflections?.length) return []

      const { data: users, error: usersError } = await supabase
        .from('users')
        .select('id, name, avatar_url')
        .in('id', reflections.map((r) => r.user_id))
      if (usersError) throw usersError
      const userById = Object.fromEntries((users ?? []).map((u) => [u.id, u]))

      return reflections.map((r) => ({
        userId: r.user_id,
        userName: userById[r.user_id]?.name ?? 'Someone',
        userAvatarUrl: userById[r.user_id]?.avatar_url ?? null,
        content: r.content as Record<string, string>,
      }))
    },
    enabled: !!sessionId,
  })
}
