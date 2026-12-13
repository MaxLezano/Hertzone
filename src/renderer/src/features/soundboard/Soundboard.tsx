import { useEffect, useRef, useState } from 'react'
import { RoomEvent, type RemoteParticipant } from 'livekit-client'
import { AudioLines, Play, Plus, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react'
import { Menu } from '@/shared/ui/Menu'
import { Skeleton } from '@/shared/ui/Skeleton'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { useVoice } from '@/features/voice/VoiceSession'
import { participantVolumes } from '@/features/voice/participantVolumes'
import type { Server } from '@/features/servers/serverApi'
import { useSounds } from './useSounds'
import { soundApi, type StationSound } from './soundApi'
import { MAX_CLIP_SECONDS, decodeFile, encodeClip, nameFromFile } from './clip'
import { SOUND_COOLDOWN_MS, SOUND_TOPIC, loadClip, markSoundFrom, playClip } from './player'

const MAX_SOUNDS = 48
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
      last.set(participant.identity, now)
      markSoundFrom(participant.identity, sound.name, sound.duration_ms)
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
  const [coolUntil, setCoolUntil] = useState(0)
  const [, force] = useState(0)
  const blocked = voice.listenOnly || voice.silent
  const tip = voice.silent ? 'En modo silencio no hay botonera' : voice.listenOnly ? 'En este canal sólo escuchás' : 'Botonera de la estación'

  useEffect(() => {
    if (coolUntil <= Date.now()) return
    const t = setTimeout(() => force((n) => n + 1), coolUntil - Date.now())
    return () => clearTimeout(t)
  }, [coolUntil])
  const cooling = coolUntil > Date.now()

  const send = async (sound: StationSound) => {
    const room = voice.room
    if (!room || cooling || blocked) return
    setCoolUntil(Date.now() + SOUND_COOLDOWN_MS)
    try {
      await room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ id: sound.id })), { reliable: true, topic: SOUND_TOPIC })
      markSoundFrom(room.localParticipant.identity, sound.name, sound.duration_ms)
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
      {(close) => (
        <div className="soundboard-pop">
          <div className="row" style={{ padding: '0.25rem 0.4rem 0.5rem' }}>
            <span className="label grow">Botonera</span>
            <span className={`soundboard-cool faint tiny ${cooling ? 'on' : ''}`} aria-live="polite">{cooling ? 'Esperá un momento' : ''}</span>
          </div>
          {!loaded ? (
            <div className="soundboard-grid">
              {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={44} r={8} />)}
            </div>
          ) : error ? (
            <div className="stack" style={{ gap: 8, padding: '0 0.4rem 0.4rem' }}>
              <p className="error-text small">{error}</p>
              <button className="btn sm" onClick={() => void reload()}>Reintentar</button>
            </div>
          ) : sounds.length === 0 ? (
            <div className="soundboard-empty">
              <strong className="small">Todavía no hay sonidos</strong>
              <span className="faint small">Subí clips cortos (hasta {MAX_CLIP_SECONDS} s) y los escuchan todos en la llamada.</span>
            </div>
          ) : (
            <div className="soundboard-grid">
              {sounds.map((s) => (
                <button key={s.id} role="menuitem" className="sound-pad" disabled={cooling} onClick={() => void send(s)} title={s.name}>
                  <span className="ellipsis">{s.name}</span>
                  <span className="mono faint tiny">{seconds(s.duration_ms)}</span>
                </button>
              ))}
            </div>
          )}
          <div className="menu-sep" />
          <button role="menuitem" className="menu-item" onClick={() => (close(), serverId && onManage(serverId))}>
            {sounds.length === 0 ? <Plus size={15} /> : <SlidersHorizontal size={15} />} {sounds.length === 0 ? 'Agregar sonidos' : 'Administrar sonidos'}
          </button>
        </div>
      )}
    </Menu>
  )
}

type Draft = { file: File; buffer: AudioBuffer; name: string; start: number }

/** Configurar (estación) > Botonera: subir, escuchar y borrar sonidos. */
export function SoundboardSection({ server, myId, canManage }: { server: Server; myId: string; canManage: boolean }) {
  const { toast, confirm } = useFeedback()
  const { sounds, loaded, error, reload } = useSounds(server.id)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [draftError, setDraftError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const full = sounds.length >= MAX_SOUNDS

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy('decode')
    setDraftError(null)
    try {
      const buffer = await decodeFile(file)
      setDraft({ file, buffer, name: nameFromFile(file), start: 0 })
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const clip = (d: Draft) => encodeClip(d.buffer, d.start, MAX_CLIP_SECONDS)

  const preview = async () => {
    if (!draft) return
    setBusy('preview')
    setDraftError(null)
    try {
      const { blob } = await clip(draft)
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audio.onended = () => URL.revokeObjectURL(url)
      await audio.play()
    } catch (e) {
      setDraftError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    if (!draft || !draft.name.trim()) return
    setBusy('save')
    setDraftError(null)
    try {
      const { blob, durationMs } = await clip(draft)
      await soundApi.add(server.id, draft.name, blob, durationMs)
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
    setBusy(`play:${s.id}`)
    try {
      await playClip(s.path, { preview: true })
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const maxStart = draft ? Math.max(0, draft.buffer.duration - MAX_CLIP_SECONDS) : 0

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
          <form className="stack" style={{ gap: 10 }} onSubmit={(e) => (e.preventDefault(), void save())}>
            <div className="row">
              <label className="grow stack" style={{ gap: 4 }}>
                <span className="faint small">Nombre</span>
                <input className="input" value={draft.name} maxLength={24} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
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
                  onChange={(e) => setDraft({ ...draft, start: Number(e.target.value) })}
                />
              </label>
            ) : (
              <p className="faint small">Dura {seconds(draft.buffer.duration * 1000)}.</p>
            )}
            {draftError && <p className="error-text small">{draftError}</p>}
            <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="btn ghost" disabled={busy === 'save'} onClick={() => (setDraft(null), setDraftError(null))}>
                <X size={15} /> Cancelar
              </button>
              <button type="button" className="btn" disabled={!!busy} onClick={() => void preview()}>
                {busy === 'preview' ? <span className="spinner" /> : <Play size={15} />} Escuchar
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
          sounds.map((s) => (
            <div key={s.id} className="member">
              <AudioLines size={16} className="faint" />
              <span className="grow ellipsis strong">{s.name}</span>
              <span className="mono faint tiny">{seconds(s.duration_ms)}</span>
              <button className="btn ghost sm" disabled={!!busy} onClick={() => void listen(s)}>
                {busy === `play:${s.id}` ? <span className="spinner" /> : <Play size={14} />} Escuchar
              </button>
              {(s.created_by === myId || canManage) && (
                <button className="btn ghost sm danger" disabled={!!busy} onClick={() => void remove(s)}>
                  {busy === `del:${s.id}` ? <span className="spinner" /> : <Trash2 size={14} />} Borrar
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </>
  )
}
