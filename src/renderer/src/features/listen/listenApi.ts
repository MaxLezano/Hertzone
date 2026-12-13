import { supabase } from '@/shared/supabase'
import { unwrap } from '@/shared/errors'

export type QueueItem = { id: string; video_id: string; title: string; added_by: string | null; created_at: string; added_by_name: string | null }
export type ListenState = {
  current_id: string | null
  playing: boolean
  offset_sec: number
  anchor_at: string
  updated_at: string
}
export type ListenAction = 'play' | 'pause' | 'seek' | 'next' | 'remove' | 'clear'

export const listenApi = {
  queue: async (channelId: string): Promise<QueueItem[]> => {
    const rows = unwrap(
      await supabase
        .from('listen_queue')
        .select('id,video_id,title,added_by,created_at,profiles(display_name)')
        .eq('channel_id', channelId)
        .order('created_at')
    ) as unknown as (Omit<QueueItem, 'added_by_name'> & { profiles: { display_name: string } | null })[]
    return rows.map(({ profiles, ...r }) => ({ ...r, added_by_name: profiles?.display_name ?? null }))
  },
  state: async (channelId: string) =>
    (unwrap(
      await supabase.from('listen_state').select('current_id,playing,offset_sec,anchor_at,updated_at').eq('channel_id', channelId).maybeSingle()
    ) as ListenState | null),
  add: async (channelId: string, videoId: string, title: string) => {
    unwrap(await supabase.rpc('listen_add', { p_channel: channelId, p_video: videoId, p_title: title }))
  },
  control: async (channelId: string, action: ListenAction, opts: { value?: number; item?: string } = {}) => {
    unwrap(
      await supabase.rpc('listen_control', {
        p_channel: channelId,
        p_action: action,
        p_value: opts.value ?? null,
        p_item: opts.item ?? null
      })
    )
  },
  /** Diferencia (ms) entre el reloj del servidor y el local. */
  clockOffset: async (): Promise<number> => {
    const t0 = Date.now()
    const now = unwrap(await supabase.rpc('server_now')) as string
    const t1 = Date.now()
    return new Date(now).getTime() - (t0 + t1) / 2
  }
}

/** Id de un video de YouTube a partir de un link (o null). */
export function youtubeId(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return /^[\w-]{11}$/.test(raw.trim()) ? raw.trim() : null
  }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '')
  let id: string | null = null
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0]
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v')
    else id = u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1] ?? null
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null
}

/** Título del video por oEmbed (sin clave); null si no se pudo. */
export async function youtubeTitle(videoId: string): Promise<string | null> {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`)
    if (!r.ok) return null
    return ((await r.json()) as { title?: string }).title ?? null
  } catch {
    return null
  }
}

export const formatTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
