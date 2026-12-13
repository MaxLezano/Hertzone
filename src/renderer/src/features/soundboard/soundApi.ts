import { supabase } from '@/shared/supabase'
import { unwrap } from '@/shared/errors'

export type StationSound = {
  id: string
  server_id: string
  name: string
  path: string
  duration_ms: number
  created_by: string | null
  created_at: string
}

const BUCKET = 'station-sounds'
const COLUMNS = 'id,server_id,name,path,duration_ms,created_by,created_at'

export const soundApi = {
  list: async (serverId: string) =>
    unwrap(await supabase.from('station_sounds').select(COLUMNS).eq('server_id', serverId).order('created_at')) as StationSound[],
  add: async (serverId: string, name: string, blob: Blob, durationMs: number) => {
    const path = `${serverId}/${crypto.randomUUID()}.wav`
    unwrap(await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'audio/wav', cacheControl: '31536000' }))
    const { error } = await supabase.from('station_sounds').insert({ server_id: serverId, name: name.trim(), path, duration_ms: durationMs })
    if (error) {
      await supabase.storage.from(BUCKET).remove([path])
      throw new Error(error.message)
    }
  },
  remove: async (sound: StationSound) => {
    unwrap(await supabase.from('station_sounds').delete().eq('id', sound.id))
    await supabase.storage.from(BUCKET).remove([sound.path])
  },
  download: async (path: string) => {
    const { data, error } = await supabase.storage.from(BUCKET).download(path)
    if (error || !data) throw new Error(error?.message ?? 'No se pudo bajar el sonido')
    return data.arrayBuffer()
  }
}
