import { supabase } from '@/shared/supabase'
import { unwrap } from '@/shared/errors'

export type Friend = {
  /** Id de la relación (para responder solicitudes). */
  id: string
  user_id: string
  display_name: string
  avatar_url: string | null
  status: 'pending' | 'accepted'
  /** En una solicitud pendiente: true si te la mandaron a vos. */
  incoming: boolean
  created_at: string
}

export const friendsApi = {
  list: async () => unwrap(await supabase.rpc('my_friends')) as Friend[],
  /** Devuelve 'accepted' si la otra persona ya te había pedido amistad. */
  requestByEmail: async (email: string) =>
    unwrap(await supabase.rpc('send_friend_request', { p_email: email.trim().toLowerCase() })) as 'pending' | 'accepted',
  requestById: async (userId: string) =>
    unwrap(await supabase.rpc('send_friend_request', { p_user_id: userId })) as 'pending' | 'accepted',
  respond: async (id: string, accept: boolean) => {
    unwrap(await supabase.rpc('respond_friend_request', { p_id: id, p_accept: accept }))
  },
  remove: async (userId: string) => {
    unwrap(await supabase.rpc('remove_friend', { p_user_id: userId }))
  }
}
