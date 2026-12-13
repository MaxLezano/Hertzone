import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, EyeOff, ListMusic, Pause, Play, Plus, Power, SkipBack, SkipForward, Square, Volume2, VolumeX, X } from 'lucide-react'
import { useFeedback } from '@/shared/ui/feedback'
import { Skeleton } from '@/shared/ui/Skeleton'
import { errorMessage } from '@/shared/errors'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { useListen } from './useListen'
import { formatTime, listenApi, youtubeId, youtubeTitle, type ListenAction } from './listenApi'
import { PlayerState, YouTubeBridge, embedUrl, type PlayerInfo } from './youtubePlayer'

const PLAYER_ERRORS: Record<number, string> = {
  2: 'El link del video no es válido.',
  5: 'El reproductor no pudo cargar este video.',
  100: 'El video no existe o es privado.',
  101: 'Su dueño no permite reproducirlo fuera de YouTube.',
  150: 'Su dueño no permite reproducirlo fuera de YouTube.'
}

/**
 * Música del canal de voz (si el canal la permite): cola de YouTube compartida. Cada uno reproduce el
 * video en su PC, sincronizado con el estado del servidor, con su propio volumen. Vive debajo del
 * panel de gente para seguir sonando aunque se cambie de vista. "Ocultar" la apaga sólo para mí
 * (se desmonta el reproductor); "Desconectar" la corta para todos.
 */
export function ListenDock({ channelId }: { channelId: string }) {
  const { toast } = useFeedback()
  const settings = useSettings()
  const { upcoming, current, state, loaded, error, reload, position } = useListen(channelId)
  const [busy, setBusy] = useState<string | null>(null)
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [queueOpen, setQueueOpen] = useState(false)
  const [info, setInfo] = useState<PlayerInfo | null>(null)
  const [seekDrag, setSeekDrag] = useState<number | null>(null)
  const [, tick] = useState(0)

  const frameRef = useRef<HTMLIFrameElement>(null)
  const bridge = useRef<YouTubeBridge | null>(null)
  const [src, setSrc] = useState<string | null>(null)
  const loadedVideo = useRef<string | null>(null)
  const advanced = useRef(new Set<string>())
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const run = async (key: string, action: ListenAction, opts?: { value?: number; item?: string }) => {
    setBusy(key)
    try {
      await listenApi.control(channelId, action, opts)
      await reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  /** Detener: pausa y vuelve al principio del tema (la cola queda igual). */
  const stop = async () => {
    setBusy('stop')
    try {
      await listenApi.control(channelId, 'pause')
      await listenApi.control(channelId, 'seek', { value: 0 })
      await reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  /** Pasar al siguiente una sola vez por video, aunque lo pidan varios a la vez. */
  const advanceFrom = (itemId: string) => {
    if (advanced.current.has(itemId)) return
    advanced.current.add(itemId)
    void listenApi.control(channelId, 'next', { item: itemId }).then(reload).catch(() => advanced.current.delete(itemId))
  }

  // Primer video: se crea el iframe ya en la posición correcta; después se cambia sin recargarlo.
  useEffect(() => {
    if (current && !src) {
      loadedVideo.current = current.video_id
      setSrc(embedUrl(current.video_id, position()))
    }
  }, [current, src, position])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame || !src) return
    const b = new YouTubeBridge(frame, setInfo)
    bridge.current = b
    return () => {
      b.destroy()
      bridge.current = null
    }
  }, [src])

  // Volumen local.
  const ready = !!info?.ready
  useEffect(() => {
    const b = bridge.current
    if (!b || !ready) return
    b.command('setVolume', settings.musicVolume)
    b.command(settings.listenMuted ? 'mute' : 'unMute')
  }, [ready, settings.musicVolume, settings.listenMuted])

  // Sincronización con el estado compartido.
  useEffect(() => {
    const sync = () => {
      tick((n) => n + 1)
      const b = bridge.current
      if (!b) return
      const pi = b.info
      if (!current || !state) {
        if (pi.state === PlayerState.Playing) b.command('pauseVideo')
        return
      }
      const want = position()
      if (loadedVideo.current !== current.video_id) {
        loadedVideo.current = current.video_id
        if (errorTimer.current) clearTimeout(errorTimer.current)
        b.load(current.video_id, want)
        return
      }
      if (!pi.ready) return
      if (pi.error !== null) {
        if (!errorTimer.current) {
          const id = current.id
          errorTimer.current = setTimeout(() => {
            errorTimer.current = null
            advanceFrom(id)
          }, 4000)
        }
        return
      }
      if (state.playing) {
        if (pi.state === PlayerState.Ended || (pi.duration > 0 && want > pi.duration + 2)) return advanceFrom(current.id)
        if (pi.state !== PlayerState.Playing && pi.state !== PlayerState.Buffering) b.command('playVideo')
        if (pi.state !== PlayerState.Buffering && Math.abs(pi.time - want) > 2.5) b.command('seekTo', want, true)
      } else {
        if (pi.state === PlayerState.Playing || pi.state === PlayerState.Buffering) b.command('pauseVideo')
        if (Math.abs(pi.time - want) > 1.5) b.command('seekTo', want, true)
      }
    }
    sync()
    const t = setInterval(sync, 1000)
    return () => clearInterval(t)
    // advanceFrom sólo usa refs y el canal: no hace falta como dependencia.
  }, [current, state, position])

  useEffect(() => () => void (errorTimer.current && clearTimeout(errorTimer.current)), [])

  const add = async () => {
    setLinkError(null)
    if (/spotify\.com|spotify:/i.test(link)) return setLinkError('Spotify no deja reproducir su música acá. Buscá el tema en YouTube y pegá ese link.')
    const id = youtubeId(link)
    if (!id) return setLinkError('Pegá un link de YouTube (por ejemplo, youtube.com/watch?v=…).')
    setBusy('add')
    try {
      const title = (await youtubeTitle(id)) ?? 'Video de YouTube'
      await listenApi.add(channelId, id, title)
      setLink('')
      await reload()
    } catch (e) {
      setLinkError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const sameVideo = !!current && loadedVideo.current === current.video_id && ready
  const now = seekDrag ?? (sameVideo && info ? info.time : position())
  const duration = sameVideo && info ? info.duration : 0
  const playerError = sameVideo && info?.error != null ? (PLAYER_ERRORS[info.error] ?? 'No se pudo reproducir este video.') : null
  const commitSeek = () => {
    if (seekDrag === null) return
    const v = seekDrag
    setSeekDrag(null)
    void run('seek', 'seek', { value: v })
  }

  const addForm = (
    <form className="listen-add" onSubmit={(e) => (e.preventDefault(), void add())}>
      <div className="row" style={{ gap: 6 }}>
        <input
          className="input sm"
          value={link}
          placeholder="Pegá un link de YouTube"
          aria-label="Link de YouTube"
          aria-invalid={!!linkError}
          onChange={(e) => (setLink(e.target.value), setLinkError(null))}
        />
        <button className="btn sm primary" disabled={!!busy || !link.trim()}>
          {busy === 'add' ? <span className="spinner" /> : <Plus size={14} />} Agregar
        </button>
      </div>
      {linkError && <p className="error-text tiny">{linkError}</p>}
    </form>
  )

  return (
    <section className={`listen-dock ${current ? 'active' : ''}`} aria-label="Escuchar juntos">
      <div className="listen-head">
        <ListMusic size={14} className={state?.playing ? 'on-air' : 'faint'} />
        <span className="label grow">Música</span>
        <button className="btn ghost xs" onClick={() => settingsStore.set({ listenHidden: true })} data-tip="Deja de sonar sólo para vos">
          <EyeOff size={13} /> Ocultar
        </button>
      </div>

      {/* Mientras está a la vista, el iframe no se desmonta: así la música no se corta al cambiar de vista.
          Sin nada sonando se colapsa (no hay video que mostrar). */}
      <div className={`listen-video ${current ? '' : 'collapsed'}`}>
        {src && (
          <iframe
            ref={frameRef}
            src={src}
            title={current?.title ?? 'Reproductor de YouTube'}
            allow="autoplay; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => bridge.current?.connect()}
            tabIndex={current ? 0 : -1}
          />
        )}
        {current && !ready && <div className="listen-video-wait"><span className="spinner" /></div>}
      </div>

      {!loaded ? (
        <div className="stack" style={{ gap: 8 }}>
          <Skeleton h={12} w="70%" />
          <Skeleton h={28} r={8} />
        </div>
      ) : error ? (
        <div className="row" style={{ gap: 6 }}>
          <p className="error-text tiny grow">{error}</p>
          <button className="btn xs" onClick={() => void reload()}>Reintentar</button>
        </div>
      ) : !current ? (
        <>
          <p className="faint tiny">Pegá un link de YouTube y lo escuchan todos los del canal, sincronizado.</p>
          {addForm}
        </>
      ) : (
        <>
          <div className="listen-now">
            <a className="strong small ellipsis" href={`https://www.youtube.com/watch?v=${current.video_id}`} target="_blank" rel="noreferrer noopener" title={current.title}>
              {current.title}
            </a>
            <span className="faint tiny ellipsis">{current.added_by_name ? `Lo puso ${current.added_by_name}` : 'En la cola del canal'}</span>
          </div>
          {playerError ? (
            <p className="error-text tiny">{playerError} Pasando al siguiente…</p>
          ) : (
            <div className="listen-progress">
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={1}
                value={duration ? Math.min(now, duration) : 0}
                disabled={!duration || !!busy}
                aria-label="Posición del video"
                onChange={(e) => setSeekDrag(Number(e.target.value))}
                onPointerUp={commitSeek}
                onKeyUp={commitSeek}
                onBlur={commitSeek}
              />
              <span className="mono tiny faint">
                {formatTime(now)} / {duration ? formatTime(duration) : '--:--'}
              </span>
            </div>
          )}
          <div className="listen-transport" role="group" aria-label="Controles de la música">
            <button className="icon-btn" disabled={!!busy} onClick={() => void run('restart', 'seek', { value: 0 })} aria-label="Anterior (volver al principio)" data-tip="Volver al principio">
              {busy === 'restart' ? <span className="spinner" /> : <SkipBack size={16} fill="currentColor" />}
            </button>
            <button
              className="icon-btn main"
              disabled={!!busy}
              onClick={() => void run('toggle', state?.playing ? 'pause' : 'play')}
              aria-label={state?.playing ? 'Pausar' : 'Reproducir'}
              data-tip={state?.playing ? 'Pausar' : 'Reproducir'}
            >
              {busy === 'toggle' ? <span className="spinner" /> : state?.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <button className="icon-btn" disabled={!!busy} onClick={() => void run('next', 'next', { item: current.id })} aria-label="Siguiente" data-tip="Siguiente">
              {busy === 'next' ? <span className="spinner" /> : <SkipForward size={16} fill="currentColor" />}
            </button>
            <button className="icon-btn" disabled={!!busy} onClick={() => void stop()} aria-label="Detener" data-tip="Detener (vuelve al principio)">
              {busy === 'stop' ? <span className="spinner" /> : <Square size={13} fill="currentColor" />}
            </button>
          </div>
          <div className="listen-volume">
            <button
              className="icon-btn"
              onClick={() => settingsStore.set({ listenMuted: !settings.listenMuted })}
              aria-pressed={settings.listenMuted}
              aria-label={settings.listenMuted ? 'Volver a escuchar' : 'Silenciar para vos'}
              data-tip={settings.listenMuted ? 'Volver a escuchar' : 'Silenciar para vos'}
            >
              {settings.listenMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={settings.musicVolume}
              disabled={settings.listenMuted}
              aria-label="Volumen de la música para vos"
              onChange={(e) => settingsStore.set({ musicVolume: Number(e.target.value) })}
            />
            <span className="mono tiny faint listen-volume-n">{settings.listenMuted ? '--' : settings.musicVolume}</span>
          </div>
          <div className="listen-foot">
            <button className="btn ghost sm" onClick={() => setQueueOpen((v) => !v)} aria-expanded={queueOpen}>
              <ListMusic size={14} /> Cola · {upcoming.length} {queueOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
            <button className="btn ghost sm danger" disabled={!!busy} onClick={() => void run('clear', 'clear')} data-tip="Corta la música y vacía la cola para todos">
              {busy === 'clear' ? <span className="spinner" /> : <Power size={14} />} Desconectar
            </button>
          </div>
          {queueOpen && (
            <div className="listen-queue">
              {addForm}
              {upcoming.length === 0 ? (
                <p className="faint tiny">No hay nada más en la cola.</p>
              ) : (
                <ol>
                  {upcoming.map((q) => (
                    <li key={q.id}>
                      <span className="grow ellipsis small" title={q.title}>{q.title}</span>
                      <button className="btn ghost xs" disabled={!!busy} onClick={() => void run(`rm:${q.id}`, 'remove', { item: q.id })}>
                        {busy === `rm:${q.id}` ? <span className="spinner" /> : <X size={12} />} Quitar
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
