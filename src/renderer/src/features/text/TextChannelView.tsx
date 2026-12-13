import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, CornerUpLeft, Download, FileText, Paperclip, Pencil, Reply, Send, Trash2, X } from 'lucide-react'
import { LinkEmbed, Lightbox, YouTubeEmbed, findEmbeds, type Zoom } from './Embeds'
import { Avatar } from '@/shared/ui/Avatar'
import { Skeleton } from '@/shared/ui/Skeleton'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { ICONS, COLORS } from '@/features/channels/channelMeta'
import type { Channel } from '@/features/channels/useChannels'
import type { Member } from '@/features/servers/serverApi'
import { ROLE_LABEL } from '@/features/servers/roles'
import type { Me } from '@/features/presence/usePresence'
import { isDemoId } from '@/features/dev/demo'
import { useMessages } from './useMessages'
import { encodeMentions, mentionQuery, normalize, plainBody, splitMentions, type MentionTarget } from './mentions'
import { ReactionBar, ReactionPicker } from './Reactions'
import {
  ATTACHMENT_DAYS, MAX_BODY, MAX_FILES, MAX_FILE_BYTES, MAX_FILE_MB, formatBytes, isCompressible, kindOf, messagesApi, signedUrl, uploadAttachment,
  type Attachment, type Message, type ReactionKind
} from './messagesApi'

type Props = {
  channel: Channel
  me: Me
  members: Member[] | null
  canModerate: boolean
  /** Hasta dónde había leído al abrir el canal (para la línea de mensajes nuevos). */
  unreadSince?: string | null
  onBack: () => void
  /** Texto del botón de volver (en el panel de la llamada, "Cerrar chat"). */
  backLabel?: string
  /** Versión angosta para el panel lateral de la llamada. */
  compact?: boolean
}

type Draft = { id: string; file: File; preview: string | null; progress: number }

const GROUP_GAP_MS = 5 * 60 * 1000
const time = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' })
const longDate = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' })

function dayLabel(d: Date) {
  const today = new Date()
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((start(today) - start(d)) / 86_400_000)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Ayer'
  const s = longDate.format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// ─── Texto con links ─────────────────────────────────────────────────────────

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi

function Linkified({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(URL_RE)) {
    if (m.index! > last) parts.push(text.slice(last, m.index))
    parts.push(
      <a key={m.index} href={m[0]} target="_blank" rel="noreferrer noopener" className="msg-link">
        {m[0]}
      </a>
    )
    last = m.index! + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

/** Cuerpo con menciones (@Nombre) y links. */
function RichBody({ body, nameOf, meId }: { body: string; nameOf: (id: string) => string; meId: string }) {
  return (
    <>
      {splitMentions(body).map((part, i) =>
        part.kind === 'text' ? (
          <Linkified key={i} text={part.text} />
        ) : (
          <span key={i} className={`mention ${part.id === meId || part.id === 'todos' ? 'me' : ''}`}>
            @{part.id === 'todos' ? 'todos' : nameOf(part.id)}
          </span>
        )
      )}
    </>
  )
}

// ─── Adjuntos ────────────────────────────────────────────────────────────────

function useSigned(path: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!path) return
    let alive = true
    void signedUrl(path).then((u) => alive && (u ? setUrl(u) : setFailed(true)))
    return () => {
      alive = false
    }
  }, [path])
  return { url, failed }
}

const download = async (a: Attachment) => {
  const u = await signedUrl(a.path, a.name)
  if (u) window.open(u, '_blank')
}

/** Caja con la proporción del archivo, para que la lista no salte al cargar. */
const boxStyle = (a: Attachment, max = 360): React.CSSProperties => {
  if (!a.width || !a.height) return { width: max, aspectRatio: '16 / 9' }
  const w = Math.min(max, a.width, (a.width / a.height) * 320)
  return { width: w, aspectRatio: `${a.width} / ${a.height}` }
}

function AttachmentView({ a, onZoom }: { a: Attachment; onZoom: (z: Zoom) => void }) {
  const kind = kindOf(a.mime)
  const { url, failed } = useSigned(a.expired ? null : a.path)
  if (a.expired) return <FileChip a={a} note={`Vencido: los adjuntos se guardan ${ATTACHMENT_DAYS} días`} />
  if (failed) return <FileChip a={a} note="No disponible" />
  if (kind === 'image')
    return (
      <button className="att-media" style={boxStyle(a)} onClick={() => url && onZoom({ src: url, name: a.name, size: formatBytes(a.size), onDownload: () => void download(a) })} aria-label={`Ver ${a.name}`}>
        {url ? <img src={url} alt={a.name} loading="lazy" draggable={false} /> : <span className="skeleton" />}
      </button>
    )
  if (kind === 'video')
    return (
      <div className="att-media video" style={boxStyle(a, 440)}>
        {url ? <video src={url} controls preload="metadata" /> : <span className="skeleton" />}
      </div>
    )
  if (kind === 'audio')
    return (
      <div className="att-audio">
        <span className="small strong ellipsis">{a.name}</span>
        {url ? <audio src={url} controls preload="none" /> : <span className="skeleton" style={{ height: 32 }} />}
      </div>
    )
  return <FileChip a={a} />
}

function FileChip({ a, note }: { a: Attachment; note?: string }) {
  return (
    <div className="att-file">
      <FileText size={20} className="faint" />
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="strong small ellipsis block">{a.name}</span>
        <span className="faint tiny">{note ?? formatBytes(a.size)}</span>
      </span>
      {!note && (
        <button className="btn ghost sm" onClick={() => void download(a)}>
          <Download size={14} /> Descargar
        </button>
      )}
    </div>
  )
}

// ─── Respuestas y edición ────────────────────────────────────────────────────

/** Texto corto de un mensaje para citarlo. */
const snippet = (m: Message, nameOf: (id: string) => string) => {
  const text = plainBody(m.body, nameOf).replace(/\s+/g, ' ').trim()
  if (text) return text.length > 140 ? `${text.slice(0, 140)}...` : text
  const n = m.attachments.length
  return n === 1 ? `Adjunto: ${m.attachments[0].name}` : `${n} adjuntos`
}

/** Cita arriba de una respuesta; clic lleva al original si está cargado. */
function ReplyQuote({ quoted, nameOf, avatarOf, onJump }: {
  quoted: Message | null | undefined
  nameOf: (id: string) => string
  avatarOf: (id: string) => string | null
  onJump: (id: string) => void
}) {
  if (quoted === undefined)
    return (
      <div className="msg-quote" aria-hidden>
        <CornerUpLeft size={12} className="faint" />
        <span className="skeleton" style={{ width: 180, height: 10 }} />
      </div>
    )
  if (quoted === null)
    return (
      <div className="msg-quote gone">
        <CornerUpLeft size={12} /> <span className="faint tiny">El mensaje original fue borrado</span>
      </div>
    )
  return (
    <button className="msg-quote" onClick={() => onJump(quoted.id)} aria-label={`Ir al mensaje de ${nameOf(quoted.author_id)}`}>
      <CornerUpLeft size={12} className="faint" />
      <Avatar name={nameOf(quoted.author_id)} url={avatarOf(quoted.author_id)} size={16} />
      <span className="strong tiny">{nameOf(quoted.author_id)}</span>
      <span className="faint tiny ellipsis">{snippet(quoted, nameOf)}</span>
    </button>
  )
}

/** Edición en el lugar: Enter guarda, Shift+Enter nueva línea, Escape cancela. */
function EditBox({ initial, saving, onSave, onCancel }: { initial: string; saving: boolean; onSave: (text: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  const fit = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`
  }
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    fit(el)
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  return (
    <div className="msg-edit">
      <textarea
        ref={ref}
        className="composer-input"
        value={value}
        maxLength={MAX_BODY}
        disabled={saving}
        aria-label="Editar mensaje"
        onChange={(e) => {
          setValue(e.target.value)
          fit(e.target)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            onSave(value)
          }
        }}
      />
      <div className="msg-edit-foot">
        <span className="faint tiny">Enter guarda · Escape cancela</span>
        <button type="button" className="btn ghost sm" onClick={onCancel} disabled={saving}>Cancelar</button>
        <button type="button" className="btn primary sm" onClick={() => onSave(value)} disabled={saving}>
          {saving && <span className="spinner" />} Guardar
        </button>
      </div>
    </div>
  )
}

// ─── Vista ───────────────────────────────────────────────────────────────────

export function TextChannelView({ channel, me, members, canModerate, unreadSince = null, onBack, backLabel = 'Canales', compact = false }: Props) {
  const { toast, confirm } = useFeedback()
  const { messages, error, hasMore, loadingOlder, loadOlder, upsertLocal, removeLocal, toggleReaction, findQuoted } = useMessages(channel.id, me.userId)
  const [text, setText] = useState('')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [sending, setSending] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [zoom, setZoom] = useState<Zoom | null>(null)
  /** Menciones elegidas en el compositor y sugerencias abiertas. */
  const [picked, setPicked] = useState<MentionTarget[]>([])
  const [suggest, setSuggest] = useState<{ start: number; query: string; index: number } | null>(null)
  /** La línea de "Nuevos" se va cuando escribo. */
  const [sinceCleared, setSinceCleared] = useState(false)
  /** Mensajes borrándose (atenuados con loader) y saliendo (animación de cierre). */
  const [deleting, setDeleting] = useState<Record<string, 'busy' | 'leaving'>>({})
  /** Respuesta en curso (se manda con el próximo mensaje). */
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  /** Mensaje propio en edición. */
  const [editing, setEditing] = useState<{ id: string; saving: boolean } | null>(null)
  /** Mensaje resaltado al saltar desde una cita. */
  const [flash, setFlash] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const stickToBottom = useRef(true)
  const prevHeight = useRef(0)
  const prevFirst = useRef<string | null>(null)

  const Icon = ICONS[channel.icon] ?? ICONS.hash
  const color = COLORS[channel.color]?.hex ?? COLORS.sand.hex

  const people = useMemo(() => {
    const map = new Map((members ?? []).map((m) => [m.user_id, m]))
    return (id: string) => {
      const m = map.get(id)
      if (id === me.userId) return { name: me.name, avatar: me.avatarUrl, role: m?.role }
      return { name: m?.display_name ?? 'Ex miembro', avatar: m?.avatar_url ?? null, role: m?.role }
    }
  }, [members, me])

  const nameOf = useCallback((id: string) => people(id).name, [people])
  const avatarOf = useCallback((id: string) => people(id).avatar, [people])

  const candidates = useMemo(() => {
    if (!suggest) return []
    const q = normalize(suggest.query.trim())
    const list: MentionTarget[] = (members ?? [])
      .filter((m) => m.user_id !== me.userId && !isDemoId(m.user_id))
      .map((m) => ({ id: m.user_id, name: m.display_name }))
    if (canModerate) list.unshift({ id: 'todos', name: 'todos' })
    const scored = list
      .map((t) => ({ t, at: normalize(t.name).indexOf(q) }))
      .filter((x) => x.at >= 0)
      .sort((a, b) => (a.at === 0 ? 0 : 1) - (b.at === 0 ? 0 : 1) || a.t.name.localeCompare(b.t.name))
    return scored.slice(0, 6).map((x) => x.t)
  }, [suggest, members, me.userId, canModerate])

  const updateSuggest = (el: HTMLTextAreaElement) => {
    const q = el.selectionStart === el.selectionEnd ? mentionQuery(el.value, el.selectionStart) : null
    setSuggest((cur) => (q ? { ...q, index: cur && cur.start === q.start ? cur.index : 0 } : null))
  }

  const pickMention = (t: MentionTarget) => {
    const el = input.current
    if (!el || !suggest) return
    const caret = el.selectionStart
    const insert = `@${t.name} `
    const next = text.slice(0, suggest.start) + insert + text.slice(caret)
    setText(next)
    if (t.id !== 'todos') setPicked((list) => (list.some((x) => x.id === t.id) ? list : [...list, t]))
    setSuggest(null)
    requestAnimationFrame(() => {
      const pos = suggest.start + insert.length
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }

  // Mantener la vista abajo con mensajes nuevos; conservar la posición al cargar anteriores.
  useLayoutEffect(() => {
    const el = list.current
    if (!el || !messages) return
    const first = messages[0]?.id ?? null
    if (prevFirst.current && first !== prevFirst.current && el.scrollHeight > prevHeight.current && !stickToBottom.current) {
      el.scrollTop += el.scrollHeight - prevHeight.current
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight
    }
    prevFirst.current = first
    prevHeight.current = el.scrollHeight
  }, [messages])

  const onScroll = () => {
    const el = list.current!
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    prevHeight.current = el.scrollHeight
    if (el.scrollTop < 120 && hasMore && !loadingOlder) void loadOlder()
  }

  useEffect(() => {
    input.current?.focus()
    stickToBottom.current = true
    setReplyTo(null)
    setEditing(null)
  }, [channel.id])

  // Si el mensaje que respondo se borra, se cancela la respuesta.
  useEffect(() => {
    if (replyTo && messages && !messages.some((m) => m.id === replyTo.id)) setReplyTo(null)
  }, [messages, replyTo])

  const startReply = (m: Message) => {
    setEditing(null)
    setReplyTo(m)
    input.current?.focus()
  }

  const jumpTo = (id: string) => {
    const el = list.current?.querySelector<HTMLElement>(`[data-msg="${id}"]`)
    if (!el) return toast('Ese mensaje está más arriba: carga los anteriores para verlo', 'info')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    setFlash(id)
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600)
  }

  /** El texto editable muestra @Nombre; al guardar vuelven a ser tokens. */
  const editTargets = (m: Message): MentionTarget[] =>
    splitMentions(m.body).flatMap((p) => (p.kind === 'mention' && p.id !== 'todos' ? [{ id: p.id, name: nameOf(p.id) }] : []))

  const saveEdit = async (m: Message, typed: string) => {
    const body = encodeMentions(typed.trim(), editTargets(m), canModerate || m.mention_all)
    if (body === m.body) return setEditing(null)
    if (!body && m.attachments.length === 0) return toast('El mensaje no puede quedar vacío. Para quitarlo, bórralo.', 'error')
    if (body.length > MAX_BODY) return toast(`El mensaje supera los ${MAX_BODY} caracteres`, 'error')
    setEditing({ id: m.id, saving: true })
    try {
      const saved = await messagesApi.edit(m.id, body)
      upsertLocal({ ...m, ...saved, reactions: m.reactions })
      setEditing(null)
      input.current?.focus()
    } catch (e) {
      setEditing({ id: m.id, saving: false })
      toast(errorMessage(e), 'error')
    }
  }

  const react = (m: Message, kind: ReactionKind, on: boolean) =>
    void toggleReaction(m.id, kind, on).catch((e) => toast(errorMessage(e), 'error'))

  useEffect(() => () => drafts.forEach((d) => d.preview && URL.revokeObjectURL(d.preview)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const addFiles = (files: FileList | File[]) => {
    const incoming = [...files]
    // Las imágenes grandes se comprimen al enviar: recién ahí se sabe si entran.
    const fits = (f: File) => f.size <= MAX_FILE_BYTES || isCompressible(f)
    const tooBig = incoming.filter((f) => !fits(f))
    if (tooBig.length) toast(`${tooBig.map((f) => f.name).join(', ')}: el máximo es ${MAX_FILE_MB} MB por archivo`, 'error')
    const ok = incoming.filter(fits)
    setDrafts((list) => {
      const room = MAX_FILES - list.length
      if (ok.length > room) toast(`Máximo ${MAX_FILES} archivos por mensaje`, 'info')
      return [
        ...list,
        ...ok.slice(0, Math.max(0, room)).map((file) => ({
          id: crypto.randomUUID(),
          file,
          preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
          progress: 0
        }))
      ]
    })
    input.current?.focus()
  }

  const removeDraft = (id: string) =>
    setDrafts((list) => {
      const d = list.find((x) => x.id === id)
      if (d?.preview) URL.revokeObjectURL(d.preview)
      return list.filter((x) => x.id !== id)
    })

  const send = useCallback(async () => {
    const body = encodeMentions(text.trim(), picked, canModerate)
    if ((!body && drafts.length === 0) || sending) return
    if (body.length > MAX_BODY) return toast(`El mensaje supera los ${MAX_BODY} caracteres`, 'error')
    const typed = text
    setSending(true)
    setSuggest(null)
    setSinceCleared(true)
    stickToBottom.current = true
    const localId = `local-${crypto.randomUUID()}`
    const files = drafts
    const reply = replyTo
    setReplyTo(null)
    // Sin adjuntos: se muestra al instante. Con adjuntos: se ve el progreso en el compositor.
    if (files.length === 0) {
      upsertLocal({
        id: localId, channel_id: channel.id, server_id: channel.server_id, author_id: me.userId,
        body, attachments: [], mentions: [], mention_all: false, created_at: new Date().toISOString(),
        edited_at: null, reply_to: reply?.id ?? null, reactions: [], pending: true
      })
      setText('')
    }
    try {
      const uploaded = await Promise.all(
        files.map((d) =>
          uploadAttachment(channel.server_id, channel.id, d.file, (f) =>
            setDrafts((list) => list.map((x) => (x.id === d.id ? { ...x, progress: f } : x)))
          )
        )
      )
      const saved = await messagesApi.send(channel.id, body, uploaded, reply?.id ?? null)
      upsertLocal(saved, localId)
      if (files.length) {
        files.forEach((d) => d.preview && URL.revokeObjectURL(d.preview))
        setDrafts([])
        setText('')
      }
      setPicked([])
    } catch (e) {
      removeLocal(localId)
      if (files.length === 0) setText((t) => t || typed)
      if (reply) setReplyTo((r) => r ?? reply)
      setDrafts((list) => list.map((x) => ({ ...x, progress: 0 })))
      toast(errorMessage(e), 'error')
    } finally {
      setSending(false)
      input.current?.focus()
    }
  }, [text, picked, canModerate, drafts, sending, replyTo, channel, me.userId, upsertLocal, removeLocal, toast])

  const remove = async (m: Message) => {
    const ok = await confirm({
      title: 'Borrar mensaje',
      message: m.author_id === me.userId ? 'Se borra para todos, con sus adjuntos.' : `Vas a borrar un mensaje de ${people(m.author_id).name}.`,
      confirmLabel: 'Borrar',
      danger: true
    })
    if (!ok) return
    setDeleting((d) => ({ ...d, [m.id]: 'busy' }))
    try {
      await messagesApi.remove(m)
      setDeleting((d) => ({ ...d, [m.id]: 'leaving' }))
      setTimeout(() => {
        removeLocal(m.id)
        setDeleting(({ [m.id]: _, ...rest }) => rest)
      }, 200)
    } catch (e) {
      setDeleting(({ [m.id]: _, ...rest }) => rest)
      toast(errorMessage(e), 'error')
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
  }

  const rows = useMemo(() => {
    const out: { m: Message; head: boolean; day: string | null; fresh: boolean }[] = []
    let prev: Message | null = null
    let freshDone = !unreadSince || sinceCleared
    for (const m of messages ?? []) {
      const d = new Date(m.created_at)
      const day = !prev || new Date(prev.created_at).toDateString() !== d.toDateString() ? dayLabel(d) : null
      const fresh = !freshDone && m.author_id !== me.userId && m.created_at > unreadSince!
      if (fresh) freshDone = true
      const head = fresh || !!m.reply_to || !prev || !!day || prev.author_id !== m.author_id || d.getTime() - new Date(prev.created_at).getTime() > GROUP_GAP_MS
      out.push({ m, head, day, fresh })
      prev = m
    }
    return out
  }, [messages, unreadSince, sinceCleared, me.userId])

  const uploading = sending && drafts.length > 0
  const total = drafts.reduce((s, d) => s + d.file.size, 0)
  const done = drafts.reduce((s, d) => s + d.file.size * d.progress, 0)

  return (
    <section
      className={`text-view ${compact ? 'compact' : ''} ${dragOver ? 'drag-over' : ''}`}
      style={{ ['--ch-color' as string]: color }}
      aria-label={`Canal de texto ${channel.name}`}
      onDragEnter={(e) => e.dataTransfer.types.includes('Files') && (e.preventDefault(), setDragOver(true))}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
      onDrop={onDrop}
    >
      <header className="text-head">
        <button className="btn ghost sm" onClick={onBack}>
          <ArrowLeft size={14} /> {backLabel}
        </button>
        <span className="text-head-icon"><Icon size={16} /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="ellipsis">{channel.name}</h1>
          {channel.description && <p className="faint tiny ellipsis">{channel.description}</p>}
        </div>
      </header>

      <div className="msg-list" ref={list} onScroll={onScroll}>
        {error && !messages ? (
          <div className="msg-empty">
            <p className="strong">No se pudieron cargar los mensajes</p>
            <p className="faint small">{error}</p>
          </div>
        ) : !messages ? (
          <div className="stack" style={{ gap: 18, padding: '1rem 1.25rem' }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                <Skeleton w={36} h={36} r={18} />
                <div className="stack grow" style={{ gap: 6 }}>
                  <Skeleton w={120} h={12} />
                  <Skeleton w={`${40 + ((i * 23) % 50)}%`} h={12} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {hasMore ? (
              <div className="msg-older">
                <button className="btn ghost sm" onClick={() => void loadOlder()} disabled={loadingOlder}>
                  {loadingOlder && <span className="spinner" />} Cargar mensajes anteriores
                </button>
              </div>
            ) : (
              <div className="msg-start">
                <span className="text-head-icon big"><Icon size={22} /></span>
                <h2>Principio de {channel.name}</h2>
                <p className="faint small">Mensajes, imágenes, videos, archivos y links. Arrastra archivos o pégalos con Ctrl+V.</p>
              </div>
            )}
            {rows.map(({ m, head, day, fresh }, index) => {
              const who = people(m.author_id)
              const mine = m.author_id === me.userId
              const mentioned = !mine && (m.mention_all || (m.mentions ?? []).includes(me.userId))
              const canDelete = !m.pending && (mine || canModerate)
              const isEditing = editing?.id === m.id
              const replyingHere = replyTo?.id === m.id
              const embeds = findEmbeds(m.body)
              return (
                <Fragment key={m.id}>
                  {day && <div className="msg-day"><span>{day}</span></div>}
                  {fresh && <div className="msg-new" role="separator" aria-label="Mensajes nuevos"><span className="msg-new-tag"><i aria-hidden="true" />Nuevos</span></div>}
                  <article
                    data-msg={m.id}
                    className={`msg ${head ? 'head' : ''} ${m.reply_to ? 'reply' : ''} ${mentioned ? 'mentioned' : ''} ${m.pending ? 'pending' : ''} ${deleting[m.id] === 'busy' ? 'deleting' : ''} ${deleting[m.id] === 'leaving' ? 'leaving' : ''} ${isEditing ? 'editing' : ''} ${replyingHere ? 'replying' : ''} ${flash === m.id ? 'flash' : ''}`}
                  >
                    {m.reply_to && (
                      <div className="msg-quote-row">
                        <ReplyQuote quoted={findQuoted(m.reply_to)} nameOf={nameOf} avatarOf={avatarOf} onJump={jumpTo} />
                      </div>
                    )}
                    <div className="msg-gutter">
                      {head ? <Avatar name={who.name} url={who.avatar} size={36} /> : <time className="msg-time-side">{time.format(new Date(m.created_at))}</time>}
                    </div>
                    <div className="msg-main">
                      {head && (
                        <div className="msg-meta">
                          <span className="strong">{who.name}</span>
                          {who.role && who.role !== 'member' && <span className={`chip role-${who.role}`}>{ROLE_LABEL[who.role]}</span>}
                          <time className="faint tiny">{time.format(new Date(m.created_at))}</time>
                        </div>
                      )}
                      {isEditing ? (
                        <EditBox
                          initial={plainBody(m.body, nameOf)}
                          saving={editing.saving}
                          onSave={(t) => void saveEdit(m, t)}
                          onCancel={() => {
                            setEditing(null)
                            input.current?.focus()
                          }}
                        />
                      ) : (
                        (m.body || m.edited_at) && (
                          <div className="msg-body">
                            <RichBody body={m.body} nameOf={nameOf} meId={me.userId} />
                            {m.edited_at && (
                              <span className="msg-edited" data-tip={`Editado ${longDate.format(new Date(m.edited_at))}, ${time.format(new Date(m.edited_at))}`}>
                                (editado)
                              </span>
                            )}
                          </div>
                        )
                      )}
                      {(m.attachments.length > 0 || embeds.length > 0) && (
                        <div className="msg-atts">
                          {m.attachments.map((a) => <AttachmentView key={a.path} a={a} onZoom={setZoom} />)}
                          {embeds.map((e) =>
                            e.kind === 'youtube' ? (
                              <YouTubeEmbed key={e.url} url={e.url} id={e.id} start={e.start} />
                            ) : e.kind === 'link' ? (
                              <LinkEmbed key={e.url} url={e.url} />
                            ) : e.kind === 'video' ? (
                              <div key={e.url} className="att-media video" style={{ width: 440, aspectRatio: '16 / 9' }}>
                                <video src={e.url} controls preload="metadata" />
                              </div>
                            ) : (
                              <button key={e.url} className="att-media link" onClick={() => setZoom({ src: e.url, name: e.url })} aria-label="Ver imagen">
                                <img src={e.url} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />
                              </button>
                            )
                          )}
                        </div>
                      )}
                      <ReactionBar reactions={m.reactions} meId={me.userId} nameOf={nameOf} onToggle={(k, on) => react(m, k, on)} />
                    </div>
                    {deleting[m.id] === 'busy' && (
                      <span className="msg-deleting chip" role="status">
                        <span className="spinner" /> Borrando
                      </span>
                    )}
                    {!m.pending && !deleting[m.id] && !isEditing && (
                      <div className="msg-actions">
                        <ReactionPicker reactions={m.reactions} meId={me.userId} onToggle={(k, on) => react(m, k, on)} up={index >= rows.length - 3 && index > 2} />
                        <button className="btn ghost sm" onClick={() => startReply(m)}>
                          <Reply size={13} /> Responder
                        </button>
                        {mine && (
                          <button className="btn ghost sm" onClick={() => (setReplyTo(null), setEditing({ id: m.id, saving: false }))}>
                            <Pencil size={13} /> Editar
                          </button>
                        )}
                        {canDelete && (
                          <button className="btn ghost sm" onClick={() => void remove(m)}>
                            <Trash2 size={13} /> Borrar
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                </Fragment>
              )
            })}
            {messages.length === 0 && <p className="faint small msg-first">Todavía no hay mensajes. Escribe el primero.</p>}
          </>
        )}
      </div>

      <form className="composer" onSubmit={(e) => (e.preventDefault(), void send())}>
        {replyTo && (
          <div className="composer-reply" role="status">
            <Reply size={14} className="faint" />
            <span className="tiny grow ellipsis">
              Respondiendo a <strong>{nameOf(replyTo.author_id)}</strong>
              <span className="faint"> · {snippet(replyTo, nameOf)}</span>
            </span>
            <button type="button" className="btn ghost sm" onClick={() => (setReplyTo(null), input.current?.focus())}>
              <X size={13} /> Cancelar
            </button>
          </div>
        )}
        {drafts.length > 0 && (
          <div className="composer-files">
            {drafts.map((d) => (
              <div key={d.id} className="draft-file">
                {d.preview ? <img src={d.preview} alt="" /> : <FileText size={22} className="faint" />}
                <span className="tiny ellipsis">{d.file.name}</span>
                <span className="faint tiny">{formatBytes(d.file.size)}</span>
                {!sending && (
                  <button type="button" className="icon-btn sm" aria-label={`Quitar ${d.file.name}`} data-tip="Quitar" onClick={() => removeDraft(d.id)}>
                    <X size={13} />
                  </button>
                )}
                {uploading && <span className="draft-progress" style={{ transform: `scaleX(${d.progress})` }} />}
              </div>
            ))}
          </div>
        )}
        {suggest && candidates.length > 0 && (
          <div className="mention-pop" role="listbox" aria-label="Mencionar a">
            <div className="label">Mencionar</div>
            {candidates.map((t, i) => {
              const m = members?.find((x) => x.user_id === t.id)
              return (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={i === suggest.index}
                  className={`mention-opt ${i === suggest.index ? 'on' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSuggest((s) => (s ? { ...s, index: i } : s))}
                  onClick={() => pickMention(t)}
                >
                  {t.id === 'todos' ? (
                    <span className="mention-all-icon">@</span>
                  ) : (
                    <Avatar name={t.name} url={m?.avatar_url ?? null} size={22} />
                  )}
                  <span className="ellipsis strong">{t.id === 'todos' ? 'todos' : t.name}</span>
                  {t.id === 'todos' && <span className="faint tiny">Avisa a toda la estación</span>}
                </button>
              )
            })}
          </div>
        )}
        <div className="composer-row">
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <button type="button" className="btn ghost sm" onClick={() => fileInput.current?.click()} disabled={sending || drafts.length >= MAX_FILES}>
            <Paperclip size={15} /> Adjuntar
          </button>
          <textarea
            ref={input}
            className="composer-input"
            rows={1}
            value={text}
            maxLength={MAX_BODY}
            placeholder={`Escribe en ${channel.name}`}
            onChange={(e) => {
              setText(e.target.value)
              updateSuggest(e.target)
              e.target.style.height = 'auto'
              e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`
            }}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault()
                addFiles(e.clipboardData.files)
              }
            }}
            onSelect={(e) => updateSuggest(e.currentTarget)}
            onBlur={() => setSuggest(null)}
            onKeyDown={(e) => {
              if (suggest && candidates.length > 0) {
                const n = candidates.length
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const step = e.key === 'ArrowDown' ? 1 : -1
                  return setSuggest({ ...suggest, index: (suggest.index + step + n) % n })
                }
                if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                  e.preventDefault()
                  return pickMention(candidates[Math.min(suggest.index, n - 1)])
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  return setSuggest(null)
                }
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send()
              } else if (e.key === 'Escape' && replyTo) {
                e.preventDefault()
                setReplyTo(null)
              } else if (e.key === 'ArrowUp' && !text && drafts.length === 0) {
                const last = [...(messages ?? [])].reverse().find((m) => m.author_id === me.userId && !m.pending)
                if (last) {
                  e.preventDefault()
                  setReplyTo(null)
                  setEditing({ id: last.id, saving: false })
                }
              }
            }}
          />
          <button className="btn primary sm" disabled={sending || (!text.trim() && drafts.length === 0)}>
            {sending ? <span className="spinner" /> : <Send size={14} />} {uploading ? (done > 0 ? `Subiendo ${Math.round((done / Math.max(1, total)) * 100)}%` : 'Preparando') : 'Enviar'}
          </button>
        </div>
        <div className="composer-hint faint tiny">
          <span>Enter envía · Shift+Enter nueva línea · @ menciona · Flecha arriba edita tu último mensaje</span>
          {text.length > MAX_BODY - 400 && <span className="mono">{text.length}/{MAX_BODY}</span>}
        </div>
      </form>

      {dragOver && (
        <div className="drop-hint" aria-hidden>
          <Paperclip size={22} />
          <strong>Suelta para adjuntar</strong>
          <span className="faint small">a {channel.name}</span>
        </div>
      )}
      {zoom && <Lightbox zoom={zoom} onClose={() => setZoom(null)} />}
    </section>
  )
}
