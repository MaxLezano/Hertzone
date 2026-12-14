import { useEffect, useRef, useState } from 'react'
import { RoomEvent, type RemoteParticipant } from 'livekit-client'
import { AudioLines, Play, Plus, Search, SlidersHorizontal, Square, Trash2, Upload, Volume2, VolumeX, X } from 'lucide-react'
import { Menu } from '@/shared/ui/Menu'
import { Skeleton } from '@/shared/ui/Skeleton'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { useVoice } from '@/features/voice/VoiceSession'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { participantVolumes } from '@/features/voice/participantVolumes'
import type { Server } from '@/features/servers/serverApi'
import { useSounds } from './useSounds'
import { soundApi, type StationSound } from './soundApi'
import { MAX_CLIP_SECONDS, decodeFile, encodeClip, nameFromFile } from './clip'
import { SOUND_COOLDOWN_MS, SOUND_TOPIC, loadClip, markSoundFrom, playClip, soundBusy, useNowPlaying } from './player'
import { DEFAULT_SOUND_ICON, SOUND_ICONS, soundIcon } from './soundIcons'

const MAX_SOUNDS = 48
/** Tono propio y estable para cada sonido (sale de su id), así se reconocen de un vistazo. */
const PAD_HUES = [24, 200, 150, 330, 265, 48, 180, 5]
const hueOf = (id: string) => PAD_HUES[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % PAD_HUES.length]
const seconds = (ms: number) => `${(ms / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} s`

/** Escucha los sonidos que mandan los demás en la llamada y los reproduce. */
export function SoundboardReceiver() {
  const voice = useVoice()
  const room = voice.room
  const { sounds } = useSounds(room ? (voice.channel?.server_id ?? null) : null)
  const ctx = useRef({ sounds, deafened: voice.deafened, silent: voice.silent })
  ctx.current = { sounds, deafened: voice.deafened, silent: voice.silent }

  // Se bajan de antemano para que suenen sin demora.
  useEffect(() => {
    if (room) sounds.forEach((s) => void loadClip(s.path).catch(() => undefined))
  }, [room, sounds])

  useEffect(() => {
    if (!room) return
    const last = new Map<string, number>()
    const onData = (payload: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (topic !== SOUND_TOPIC || !participant) return
      const now = Date.now()
      // Tolerancia por si los relojes o la red adelantan un poco el siguiente.
      if (now - (last.get(participant.identity) ?? 0) < SOUND_COOLDOWN_MS - 300) return
      let id: unknown
      try {
        id = (JSON.parse(new TextDecoder().decode(payload)) as { id?: unknown }).id
      } catch {
        return
      }
      const sound = ctx.current.sounds.find((s) => s.id === id)
      if (!sound) return
      // Un sonido por vez: si ya suena otro (de cualquiera), éste se descarta.
      if (soundBusy()) return
      last.set(participant.identity, now)
      markSoundFrom(participant.identity, sound.name, sound.duration_ms, sound.id)
      if (ctx.current.deafened || ctx.current.silent) return
      void playClip(sound.path, { gain: participantVolumes.get(participant.identity) }).catch(() => undefined)
    }
    room.on(RoomEvent.DataReceived, onData)
    return () => void room.off(RoomEvent.DataReceived, onData)
  }, [room])

  return null
}

/** Botón de la barra inferior con la botonera de la estación de la llamada. */
export function SoundboardButton({ onManage }: { onManage: (serverId: string) => void }) {
  const voice = useVoice()
  const { toast } = useFeedback()
  const serverId = voice.channel?.server_id ?? null
  const { sounds, loaded, error, reload } = useSounds(serverId)
  const settings = useSettings()
  const [coolUntil, setCoolUntil] = useState(0)
  const [, force] = useState(0)
  const [query, setQuery] = useState('')
  const playing = useNowPlaying()
  const blocked = voice.listenOnly || voice.silent
  const tip = voice.silent ? 'En modo silencio no hay botonera' : voice.listenOnly ? 'En este canal sólo escuchás' : 'Botonera de la estación'

  useEffect(() => {
    if (coolUntil <= Date.now()) return
    const t = setTimeout(() => force((n) => n + 1), coolUntil - Date.now())
    return () => clearTimeout(t)
  }, [coolUntil])
  // Mientras suena un sonido (de cualquiera) no se puede mandar otro; además, cada uno espera un poco entre los suyos.
  const cooling = coolUntil > Date.now() || !!playing
  const waitEnd = Math.max(coolUntil, playing?.until ?? 0)
  const waitStart = playing && playing.until >= coolUntil ? playing.at : coolUntil - SOUND_COOLDOWN_MS

  const send = async (sound: StationSound) => {
    const room = voice.room
    if (!room || coolUntil > Date.now() || soundBusy() || blocked) return
    setCoolUntil(Date.now() + SOUND_COOLDOWN_MS)
    // Se marca antes de mandarlo para que un doble clic no dispare dos.
    markSoundFrom(room.localParticipant.identity, sound.name, sound.duration_ms, sound.id)
    try {
      await room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ id: sound.id })), { reliable: true, topic: SOUND_TOPIC })
      if (!voice.deafened) await playClip(sound.path)
    } catch (e) {
      toast(`No se pudo mandar el sonido: ${errorMessage(e)}`, 'error')
    }
  }

  return (
    <Menu
      placement="up"
      trigger={({ toggle, open }) => (
        <button className={`tx-btn ${open ? 'on' : ''}`} onClick={toggle} disabled={blocked} aria-haspopup="menu" aria-expanded={open} data-tip={tip}>
          <AudioLines size={17} /> Sonidos
        </button>
      )}
    >
      {(close) => {
        const q = query.trim().toLowerCase()
        const shown = q ? sounds.filter((s) => s.name.toLowerCase().includes(q)) : sounds
        const onKey = (e: React.KeyboardEvent) => {
          // 1 a 9 disparan los primeros sonidos (salvo mientras se escribe en el buscador).
          if ((e.target as HTMLElement).tagName === 'INPUT' || e.ctrlKey || e.altKey || e.metaKey) return
          const n = Number(e.key)
          if (n >= 1 && n <= 9 && shown[n - 1]) {
            e.preventDefault()
            void send(shown[n - 1])
          }
        }
        return (
          <div className="soundboard-pop" onKeyDown={onKey}>
            <div className="soundboard-head">
              <AudioLines size={15} className="faint" />
              <span className="strong small grow">Botonera</span>
              {playing ? (
                <span className="soundboard-now tiny ellipsis">Suena: {playing.name}</span>
              ) : (
                loaded && !error && sounds.length > 0 && <span className="faint tiny">{sounds.length} {sounds.length === 1 ? 'sonido' : 'sonidos'}</span>
              )}
            </div>
            {/* Avance del sonido que suena (o de la espera entre sonidos): una barra que se llena. */}
            <div className={`soundboard-cool ${cooling ? 'on' : ''}`} aria-live="polite">
              {cooling && (
                <span
                  key={`${waitStart}-${waitEnd}`}
                  style={{ animationDuration: `${Math.max(1, waitEnd - waitStart)}ms`, animationDelay: `${-(Date.now() - waitStart)}ms` }}
                />
              )}
              <span className="sr-only">{playing ? `Suena ${playing.name}. Esperá a que termine para mandar otro.` : cooling ? 'Esperá un momento para mandar otro' : ''}</span>
            </div>
            {loaded && sounds.length > 9 && (
              <div className="soundboard-search">
                <Search size={14} className="faint" />
                <input className="input sm" value={query} placeholder="Buscar sonido" aria-label="Buscar sonido" onChange={(e) => setQuery(e.target.value)} />
              </div>
            )}
            {!loaded ? (
              <div className="soundboard-grid">
                {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={68} r={10} />)}
              </div>
            ) : error ? (
              <div className="soundboard-empty">
                <p className="error-text small">{error}</p>
                <button className="btn sm" onClick={() => void reload()}>Reintentar</button>
              </div>
            ) : sounds.length === 0 ? (
              <div className="soundboard-empty">
                <span className="soundboard-empty-icon"><AudioLines size={20} /></span>
                <strong className="small">Todavía no hay sonidos</strong>
                <span className="faint small">Subí clips cortos (hasta {MAX_CLIP_SECONDS} s) y los escuchan todos en la llamada.</span>
              </div>
            ) : shown.length === 0 ? (
              <div className="soundboard-empty">
                <span className="faint small">Ningún sonido se llama así.</span>
              </div>
            ) : (
              <div className="soundboard-grid">
                {shown.map((s, i) => {
                  const on = playing?.id === s.id
                  const { Icon } = soundIcon(s.icon)
                  return (
                    <button
                      key={s.id}
                      role="menuitem"
                      className={`sound-pad ${on ? 'playing' : ''}`}
                      style={{ '--pad-hue': hueOf(s.id) } as React.CSSProperties}
                      disabled={cooling && !on}
                      onClick={() => void send(s)}
                      data-tip={`${s.name} · ${seconds(s.duration_ms)}`}
                      aria-label={`Mandar ${s.name}`}
                    >
                      {i < 9 && !q && <kbd className="sound-pad-key">{i + 1}</kbd>}
                      <span className="sound-pad-icon"><Icon size={26} strokeWidth={1.75} /></span>
                      <span className="sound-pad-name">{s.name}</span>
                    </button>
                  )
                })}
              </div>
            )}
            <div className="soundboard-foot">
              <label className="soundboard-volume" data-tip="Volumen de la botonera para vos">
                {settings.soundboardVolume === 0 ? <VolumeX size={15} className="faint" /> : <Volume2 size={15} className="faint" />}
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.soundboardVolume}
                  aria-label="Volumen de la botonera"
                  onChange={(e) => settingsStore.set({ soundboardVolume: Number(e.target.value) })}
                />
              </label>
              <button role="menuitem" className="btn ghost sm" onClick={() => (close(), serverId && onManage(serverId))}>
                {sounds.length === 0 ? <Plus size={14} /> : <SlidersHorizontal size={14} />} {sounds.length === 0 ? 'Agregar sonidos' : 'Administrar'}
              </button>
            </div>
          </div>
        )
      }}
    </Menu>
  )
}

type Draft = { file: File; buffer: AudioBuffer; name: string; start: number; icon: string }

/** Selector de ícono para un sonido: una grilla grande con buscador por nombre. */
function IconPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = q ? SOUND_ICONS.filter((i) => i.label.toLowerCase().includes(q)) : SOUND_ICONS
  return (
    <div className="icon-picker">
      <div className="icon-picker-search">
        <Search size={14} className="faint" />
        <input className="input sm" value={query} placeholder="Buscar ícono (fuego, risa, perro…)" aria-label="Buscar ícono" onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="icon-picker-grid" role="radiogroup" aria-label="Ícono del sonido">
        {shown.map(({ key, label, Icon }) => (
          <button key={key} type="button" role="radio" aria-checked={value === key} aria-label={label} data-tip={label} className={`icon-option ${value === key ? 'on' : ''}`} onClick={() => onChange(key)}>
            <Icon size={20} strokeWidth={1.75} />
          </button>
        ))}
        {shown.length === 0 && <p className="faint small icon-picker-empty">Ningún ícono se llama así.</p>}
      </div>
    </div>
  )
}

/** Escuchar con opción de cortar: un solo sonido por vez; el botón pasa a "Detener" mientras suena. */
function usePreview() {
  const [playingKey, setPlayingKey] = useState<string | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const stop = () => {
    stopRef.current?.()
    stopRef.current = null
    setPlayingKey(null)
  }
  useEffect(() => () => stopRef.current?.(), [])
  /** `start` arranca el audio y devuelve cómo cortarlo y una promesa que se cumple al terminar. */
  const play = async (key: string, start: () => Promise<{ stop: () => void; ended: Promise<void> } | null>) => {
    stop()
    const h = await start()
    if (!h) return
    stopRef.current = h.stop
    setPlayingKey(key)
    void h.ended.then(() => {
      if (stopRef.current === h.stop) {
        stopRef.current = null
        setPlayingKey(null)
      }
    })
  }
  return { playingKey, play, stop }
}

const fromSource = (src: AudioBufferSourceNode | null) =>
  src && { stop: () => src.stop(), ended: new Promise<void>((r) => src.addEventListener('ended', () => r())) }

/** Configurar (estación) > Botonera: subir, escuchar, cambiar el ícono y borrar sonidos. */
export function SoundboardSection({ server, myId, canManage }: { server: Server; myId: string; canManage: boolean }) {
  const { toast, confirm } = useFeedback()
  const { sounds, loaded, error, reload } = useSounds(server.id)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [draftError, setDraftError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const full = sounds.length >= MAX_SOUNDS
  const preview = usePreview()

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy('decode')
    setDraftError(null)
    try {
      const buffer = await decodeFile(file)
      setDraft({ file, buffer, name: nameFromFile(file), start: 0, icon: DEFAULT_SOUND_ICON })
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const clip = (d: Draft) => encodeClip(d.buffer, d.start, MAX_CLIP_SECONDS)

  const listenDraft = async () => {
    if (!draft) return
    if (preview.playingKey === 'draft') return preview.stop()
    setBusy('preview')
    setDraftError(null)
    try {
      await preview.play('draft', async () => {
        const { blob } = await clip(draft)
        const url = URL.createObjectURL(blob)
        const audio = new Audio(url)
        audio.volume = settingsStore.get().soundboardVolume
        const ended = new Promise<void>((r) => {
          const done = () => (URL.revokeObjectURL(url), r())
          audio.addEventListener('ended', done)
          audio.addEventListener('pause', done)
        })
        await audio.play()
        return { stop: () => audio.pause(), ended }
      })
    } catch (e) {
      setDraftError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    if (!draft || !draft.name.trim()) return
    preview.stop()
    setBusy('save')
    setDraftError(null)
    try {
      const { blob, durationMs } = await clip(draft)
      await soundApi.add(server.id, draft.name, draft.icon, blob, durationMs)
      toast(`"${draft.name.trim()}" se sumó a la botonera`, 'success')
      setDraft(null)
      await reload()
    } catch (e) {
      setDraftError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (s: StationSound) => {
    const ok = await confirm({ title: `Borrar "${s.name}"`, message: 'Se quita de la botonera para todos.', confirmLabel: 'Borrar', danger: true })
    if (!ok) return
    if (preview.playingKey === s.id) preview.stop()
    setBusy(`del:${s.id}`)
    try {
      await soundApi.remove(s)
      toast('Sonido borrado', 'success')
      await reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const listen = async (s: StationSound) => {
    if (preview.playingKey === s.id) return preview.stop()
    setBusy(`play:${s.id}`)
    try {
      await preview.play(s.id, async () => fromSource(await playClip(s.path, { preview: true })))
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const setIcon = async (s: StationSound, icon: string) => {
    if (icon === s.icon) return setEditing(null)
    setBusy(`icon:${s.id}`)
    try {
      await soundApi.update(s.id, { icon })
      await reload()
      setEditing(null)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const maxStart = draft ? Math.max(0, draft.buffer.duration - MAX_CLIP_SECONDS) : 0
  const DraftIcon = soundIcon(draft?.icon).Icon

  return (
    <>
      <p className="muted">Sonidos cortos que cualquiera de la llamada puede mandar. Los escuchan todos los que están en el mismo canal.</p>

      <div className="settings-card stack">
        <span className="label">Agregar un sonido</span>
        {!draft ? (
          <div className="row">
            <p className="faint small grow">
              MP3, OGG, WAV, M4A o WebM. Se usan hasta {MAX_CLIP_SECONDS} s y se baja el volumen si es muy fuerte.
            </p>
            <button className="btn" disabled={!!busy || full} onClick={() => fileInput.current?.click()} data-tip={full ? `Máximo ${MAX_SOUNDS} sonidos` : undefined}>
              {busy === 'decode' ? <span className="spinner" /> : <Upload size={16} />} Elegir audio
            </button>
          </div>
        ) : (
          <form className="stack" style={{ gap: 12 }} onSubmit={(e) => (e.preventDefault(), void save())}>
            <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
              <span className="sound-pad sound-pad-preview" aria-hidden style={{ '--pad-hue': 24 } as React.CSSProperties}>
                <span className="sound-pad-icon"><DraftIcon size={26} strokeWidth={1.75} /></span>
                <span className="sound-pad-name">{draft.name.trim() || 'Sin nombre'}</span>
              </span>
              <label className="grow stack" style={{ gap: 4 }}>
                <span className="faint small">Nombre</span>
                <input className="input" value={draft.name} maxLength={24} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <span className="faint small">Ícono</span>
              <IconPicker value={draft.icon} onChange={(icon) => setDraft({ ...draft, icon })} />
            </div>
            {maxStart > 0 ? (
              <label className="stack" style={{ gap: 4 }}>
                <span className="row faint small">
                  <span className="grow">Tramo de {MAX_CLIP_SECONDS} s (el audio dura {seconds(draft.buffer.duration * 1000)})</span>
                  <span className="mono">
                    {seconds(draft.start * 1000)} a {seconds(Math.min(draft.buffer.duration, draft.start + MAX_CLIP_SECONDS) * 1000)}
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={maxStart}
                  step={0.1}
                  value={draft.start}
                  aria-label="Inicio del tramo"
                  onChange={(e) => (preview.stop(), setDraft({ ...draft, start: Number(e.target.value) }))}
                />
              </label>
            ) : (
              <p className="faint small">Dura {seconds(draft.buffer.duration * 1000)}.</p>
            )}
            {draftError && <p className="error-text small">{draftError}</p>}
            <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="btn ghost" disabled={busy === 'save'} onClick={() => (preview.stop(), setDraft(null), setDraftError(null))}>
                <X size={15} /> Cancelar
              </button>
              <button type="button" className="btn" disabled={!!busy && busy !== 'preview'} onClick={() => void listenDraft()}>
                {busy === 'preview' ? <span className="spinner" /> : preview.playingKey === 'draft' ? <Square size={13} fill="currentColor" /> : <Play size={15} />}{' '}
                {preview.playingKey === 'draft' ? 'Detener' : 'Escuchar'}
              </button>
              <button className="btn primary" disabled={!!busy || !draft.name.trim()}>
                {busy === 'save' ? <span className="spinner" /> : <Plus size={15} />} Agregar
              </button>
            </div>
          </form>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="audio/*,video/webm"
          hidden
          onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))}
        />
      </div>

      <div className="settings-card">
        <span className="label">{loaded ? `${sounds.length} de ${MAX_SOUNDS} sonidos` : 'Sonidos'}</span>
        {!loaded ? (
          <div className="stack" style={{ gap: 10, marginTop: 8 }}>
            {[0, 1, 2].map((i) => <Skeleton key={i} h={34} r={8} />)}
          </div>
        ) : error ? (
          <div className="row" style={{ marginTop: 6 }}>
            <p className="error-text small grow">{error}</p>
            <button className="btn sm" onClick={() => void reload()}>Reintentar</button>
          </div>
        ) : sounds.length === 0 ? (
          <p className="faint small" style={{ marginTop: 6 }}>La botonera está vacía. Subí el primero.</p>
        ) : (
          sounds.map((s) => {
            const { Icon } = soundIcon(s.icon)
            const mine = s.created_by === myId || canManage
            const on = preview.playingKey === s.id
            return (
              <div key={s.id} className="sound-row">
                <div className="member">
                  <span className="sound-row-icon" style={{ '--pad-hue': hueOf(s.id) } as React.CSSProperties}><Icon size={17} strokeWidth={1.75} /></span>
                  <span className="grow ellipsis strong">{s.name}</span>
                  <span className="mono faint tiny">{seconds(s.duration_ms)}</span>
                  <button className="btn ghost sm" disabled={!!busy && busy !== `play:${s.id}`} onClick={() => void listen(s)} aria-pressed={on}>
                    {busy === `play:${s.id}` ? <span className="spinner" /> : on ? <Square size={12} fill="currentColor" /> : <Play size={14} />} {on ? 'Detener' : 'Escuchar'}
                  </button>
                  {mine && (
                    <button className="btn ghost sm" disabled={!!busy} onClick={() => setEditing((id) => (id === s.id ? null : s.id))} aria-expanded={editing === s.id}>
                      {busy === `icon:${s.id}` ? <span className="spinner" /> : <Icon size={14} />} Ícono
                    </button>
                  )}
                  {mine && (
                    <button className="btn ghost sm danger" disabled={!!busy} onClick={() => void remove(s)}>
                      {busy === `del:${s.id}` ? <span className="spinner" /> : <Trash2 size={14} />} Borrar
                    </button>
                  )}
                </div>
                {editing === s.id && <IconPicker value={s.icon} onChange={(icon) => void setIcon(s, icon)} />}
              </div>
            )
          })
        )}
      </div>
    </>
  )
}
