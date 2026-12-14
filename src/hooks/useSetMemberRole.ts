import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

export type MemberRole = 'facilitator' | 'member'

// Makes a team member a facilitator, or a regular member again. The
// "Facilitators and org admins manage team membership" policy on team_members
// already limits who can do this (the team's facilitators and org admins), so
// no function is needed. Keeping a team from being left with no facilitator is
// the caller's job (see FacilitatorsSection).
//
// A row-level-security update that matches nothing succeeds with zero rows
// instead of failing, so ask for the row back and treat "none" as an error.
// Otherwise a refused change would look like it worked.
export function useSetMemberRole(teamId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: MemberRole }) => {
      if (!supabase || !teamId) throw new Error('Not ready')
      const { data, error } = await supabase
        .from('team_members')
        .update({ team_role: role })
        .eq('team_id', teamId)
        .eq('user_id', userId)
        .select('user_id')
      if (error) throw error
      if (!data || data.length === 0) throw new Error("Couldn't change their role. Please try again.")
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['team-members', teamId] })
      // Stepping down changes what this person sees across the whole app.
      queryClient.invalidateQueries({ queryKey: ['my-teams'] })
    },
  })
}
