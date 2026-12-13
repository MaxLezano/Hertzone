import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid, unwrap } from '@/shared/errors'
import type { ChannelColor, ChannelKind, ChannelRules, ChannelType, VoiceMode } from './channelMeta'

export type Channel = {
  id: string
  server_id: string
  type: ChannelType
  name: string
  kind: ChannelKind
  icon: string
  color: ChannelColor
  description: string | null
  user_limit: number | null
  voice_mode: VoiceMode
  position: number
} & ChannelRules

export type ChannelPatch = Partial<
  Pick<Channel, 'name' | 'kind' | 'icon' | 'color' | 'description' | 'user_limit' | 'voice_mode' | 'join_muted' | 'quiet' | 'allow_camera' | 'allow_screen' | 'allow_music' | 'allow_chat'>
>

export const CHANNEL_COLUMNS = 'id,server_id,type,name,kind,icon,color,description,user_limit,voice_mode,position,join_muted,quiet,allow_camera,allow_screen,allow_music,allow_chat'

export function useChannels(serverId: string | null) {
  const [channels, setChannels] = useState<Channel[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = useRef(serverId)
  current.current = serverId

  const reload = useCallback(async () => {
    const requested = serverId
    if (!requested) return setChannels([])
    try {
      const rows = unwrap(
        await supabase.from('channels').select(CHANNEL_COLUMNS).eq('server_id', requested).order('position').order('created_at')
      ) as Channel[]
      if (current.current !== requested) return // respuesta de otro servidor: descartar
      setChannels(rows)
      setError(null)
    } catch (e) {
      if (current.current === requested) setError(errorMessage(e))
    } finally {
      if (current.current === requested) setLoading(false)
    }
  }, [serverId])

  useEffect(() => {
    setChannels([])
    setError(null)
    if (!serverId) return
    setLoading(true)
    void reload()
    const channel = supabase
      .channel(`channels-${serverId}-${uid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'channels', filter: `server_id=eq.${serverId}` }, () => void reload())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'channels', filter: `server_id=eq.${serverId}` }, () => void reload())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'channels' }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(channel)
  }, [serverId, reload])

  const create = async (patch: ChannelPatch & { name: string; type?: ChannelType }): Promise<Channel> => {
    const row = unwrap(
      await supabase.from('channels').insert({ server_id: serverId, ...patch, name: patch.name.trim() }).select(CHANNEL_COLUMNS).single()
    ) as Channel
    await reload()
    return row
  }

  const update = async (id: string, patch: ChannelPatch) => {
    unwrap(await supabase.from('channels').update(patch).eq('id', id))
    await reload()
  }

  const reorder = async (ids: string[]) => {
    setChannels((list) => ids.map((id) => list.find((c) => c.id === id)!).filter(Boolean))
    unwrap(await supabase.rpc('reorder_channels', { p_server_id: serverId, p_ids: ids }))
    await reload()
  }

  return { channels, loading, error, create, update, reorder, reload }
}

/** El canal de voz tiene chat propio: lo eligió quien lo creó y nunca en silencio total. */
export const hasVoiceChat = (c: Pick<Channel, 'type' | 'allow_chat' | 'voice_mode'>) =>
  c.type !== 'texto' && c.allow_chat !== false && c.voice_mode !== 'silencio'
