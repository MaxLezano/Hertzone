import { supabase } from '@/shared/supabase'
import { config } from '@/shared/config'
import { unwrap } from '@/shared/errors'

export type Attachment = {
  path: string
  name: string
  size: number
  mime: string
  width?: number
  height?: number
  /** La limpieza diaria lo borró (más de 90 días). */
  expired?: boolean
}

export type Message = {
  id: string
  channel_id: string
  server_id: string
  author_id: string
  body: string
  attachments: Attachment[]
  mentions: string[]
  mention_all: boolean
  created_at: string
  edited_at: string | null
  reply_to: string | null
  reactions: Reaction[]
  /** Sólo local: mensaje propio que todavía se está enviando. */
  pending?: boolean
}

export type ReactionKind = 'mas_uno' | 'corazon' | 'risa' | 'fuego' | 'visto' | 'listo' | 'duda'
export type Reaction = { user_id: string; kind: ReactionKind }

export const MAX_FILE_MB = 25
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024
/** Días que se guardan los adjuntos antes de que la limpieza diaria los borre. */
export const ATTACHMENT_DAYS = 90
export const MAX_FILES = 10
export const MAX_BODY = 4000
const BUCKET = 'attachments'
const PAGE = 50
const COLUMNS = 'id,channel_id,server_id,author_id,body,attachments,mentions,mention_all,created_at,edited_at,reply_to'
const WITH_REACTIONS = `${COLUMNS},message_reactions(user_id,kind)`

type Row = Omit<Message, 'reactions'> & { message_reactions?: Reaction[] }
const fromRow = ({ message_reactions, ...m }: Row): Message => ({ ...m, reactions: message_reactions ?? [] })

export const kindOf = (mime: string): 'image' | 'video' | 'audio' | 'file' =>
  mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'file'

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`

const safeName = (name: string) =>
  name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(-80) || 'archivo'

// ─── Compresión de imágenes ────────────────────────────────────────────────

/** Formatos que se recodifican. GIF y WebP quedan como están (pueden ser animados). */
const COMPRESSIBLE = new Set(['image/jpeg', 'image/png', 'image/bmp'])
const MAX_SIDE = 2560
const MIN_BYTES = 400 * 1024

/** Se puede adjuntar aunque pase el límite: se comprime antes de subir. */
export const isCompressible = (file: File) => COMPRESSIBLE.has(file.type)

/**
 * Reduce a 2560 px de lado y pasa a WebP. Respeta la orientación de la foto y
 * descarta los metadatos (ubicación incluida). Si no gana espacio, sube el original.
 */
export async function compressImage(file: File): Promise<File> {
  if (!isCompressible(file) || file.size < MIN_BYTES) return file
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    return file
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * scale))
    const h = Math.max(1, Math.round(bmp.height * scale))
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, w, h)
    // Las capturas (PNG) llevan texto: un poco más de calidad para que se lea nítido.
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: file.type === 'image/png' ? 0.9 : 0.85 })
    if (blob.type !== 'image/webp' || blob.size >= file.size * 0.9) return file
    const name = `${file.name.replace(/\.[^.]+$/, '') || 'imagen'}.webp`
    return new File([blob], name, { type: 'image/webp', lastModified: file.lastModified })
  } catch {
    return file
  } finally {
    bmp.close()
  }
}

/** Dimensiones de una imagen o video local, para reservar espacio y evitar saltos al cargar. */
async function measure(file: File): Promise<{ width?: number; height?: number }> {
  const kind = kindOf(file.type)
  if (kind !== 'image' && kind !== 'video') return {}
  const url = URL.createObjectURL(file)
  try {
    return await new Promise((resolve) => {
      if (kind === 'image') {
        const img = new Image()
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
        img.onerror = () => resolve({})
        img.src = url
      } else {
        const v = document.createElement('video')
        v.preload = 'metadata'
        v.onloadedmetadata = () => resolve({ width: v.videoWidth, height: v.videoHeight })
        v.onerror = () => resolve({})
        v.src = url
      }
      setTimeout(() => resolve({}), 4000)
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Sube un archivo al bucket privado con progreso real (fetch no informa el progreso de subida). */
export async function uploadAttachment(
  serverId: string,
  channelId: string,
  original: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal
): Promise<Attachment> {
  const file = await compressImage(original)
  if (file.size > MAX_FILE_BYTES) throw new Error(`${original.name} supera los ${MAX_FILE_MB} MB`)
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sesión vencida, volvé a iniciar sesión')
  const path = `${serverId}/${channelId}/${crypto.randomUUID()}-${safeName(file.name)}`
  const dims = await measure(file)
  if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError')

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${config.supabaseUrl}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`)
    xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('apikey', config.supabaseAnonKey)
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.setRequestHeader('cache-control', 'max-age=31536000')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve()
      let msg = `No se pudo subir ${file.name}`
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; error?: string }
        if (/exceeded|too large|maximum/i.test(body.message ?? '')) msg = `${file.name} es demasiado grande`
        else if (body.message) msg = `${msg}: ${body.message}`
      } catch {
        // respuesta sin JSON
      }
      reject(new Error(msg))
    }
    xhr.onerror = () => reject(new Error(`Sin conexión al subir ${file.name}`))
    xhr.onabort = () => reject(new DOMException('Cancelado', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort())
    xhr.send(file)
  })

  return { path, name: file.name, size: file.size, mime: file.type || 'application/octet-stream', ...dims }
}

/** Borra archivos ya subidos de un envío que no llegó a guardarse (cancelado o con error). */
export function discardUploads(paths: string[]) {
  if (paths.length) void supabase.storage.from(BUCKET).remove(paths)
}

// ─── URLs firmadas (bucket privado) ────────────────────────────────────────

const TTL = 60 * 60
const cache = new Map<string, { url: string; expires: number }>()
const inflight = new Map<string, Promise<string | null>>()

/** URL temporal para ver un adjunto; se cachea casi una hora. */
export function signedUrl(path: string, download?: string): Promise<string | null> {
  const key = download ? `${path}|dl` : path
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.url)
  const running = inflight.get(key)
  if (running) return running
  const p = supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, TTL, download ? { download } : undefined)
    .then(({ data }) => {
      inflight.delete(key)
      if (!data?.signedUrl) return null
      cache.set(key, { url: data.signedUrl, expires: Date.now() + (TTL - 120) * 1000 })
      return data.signedUrl
    })
  inflight.set(key, p)
  return p
}

// ─── Mensajes ──────────────────────────────────────────────────────────────

export const messagesApi = {
  page: async (channelId: string, before?: string): Promise<Message[]> => {
    let q = supabase.from('messages').select(WITH_REACTIONS).eq('channel_id', channelId).order('created_at', { ascending: false }).limit(PAGE)
    if (before) q = q.lt('created_at', before)
    const rows = unwrap(await q) as Row[]
    return rows.reverse().map(fromRow)
  },
  pageSize: PAGE,
  /** Mensajes sueltos (los citados que no están cargados). */
  byIds: async (ids: string[]): Promise<Message[]> =>
    (unwrap(await supabase.from('messages').select(WITH_REACTIONS).in('id', ids)) as Row[]).map(fromRow),
  send: async (channelId: string, body: string, attachments: Attachment[], replyTo: string | null): Promise<Message> =>
    fromRow(
      unwrap(
        await supabase
          .from('messages')
          .insert({ channel_id: channelId, body, attachments, reply_to: replyTo })
          .select(COLUMNS)
          .single()
      ) as Row
    ),
  edit: async (id: string, body: string): Promise<Omit<Message, 'reactions'>> =>
    unwrap(await supabase.rpc('edit_message', { p_id: id, p_body: body })) as Omit<Message, 'reactions'>,
  remove: async (m: Message) => {
    unwrap(await supabase.from('messages').delete().eq('id', m.id))
    // Los adjuntos se borran en segundo plano: el mensaje ya desapareció para todos.
    if (m.attachments.length) void supabase.storage.from(BUCKET).remove(m.attachments.map((a) => a.path))
  },
  react: async (messageId: string, kind: ReactionKind) =>
    unwrap(await supabase.from('message_reactions').insert({ message_id: messageId, kind })),
  unreact: async (messageId: string, userId: string, kind: ReactionKind) =>
    unwrap(await supabase.from('message_reactions').delete().match({ message_id: messageId, user_id: userId, kind }))
}
