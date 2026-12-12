import { supabase } from '@/shared/supabase'
import { functionErrorMessage } from '@/shared/errors'

export type TokenGrant = { token: string; listenOnly: boolean; silent: boolean; allowCamera: boolean; allowScreen: boolean }

export async function fetchLivekitToken(channelId: string): Promise<TokenGrant> {
  const { data, error } = await supabase.functions.invoke<Partial<TokenGrant>>('livekit-token', {
    body: { roomId: channelId }
  })
  if (error) throw new Error(await functionErrorMessage(error))
  if (!data?.token) throw new Error('El servidor no devolvió token')
  const listenOnly = !!data.listenOnly
  return {
    token: data.token,
    listenOnly,
    silent: !!data.silent,
    allowCamera: data.allowCamera ?? !listenOnly,
    allowScreen: data.allowScreen ?? !listenOnly
  }
}
