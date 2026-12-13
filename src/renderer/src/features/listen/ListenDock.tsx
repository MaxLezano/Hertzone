import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff, ListMusic, Pause, Play, Plus, SkipForward, Trash2, Volume2, VolumeX, X } from 'lucide-react'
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
 * Escuchar juntos: cola de YouTube compartida por el canal de voz. Cada uno reproduce el video en
 * su PC y se mantiene sincronizado con el estado del servidor. Vive debajo del panel de gente para
 * seguir sonando aunque se cambie de vista.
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
    b.command('setVolume', settings.listenVolume)
    b.command(settings.listenMuted ? 'mute' : 'unMute')
  }, [ready, settings.listenVolume, settings.listenMuted])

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
        <span className="label grow">Escuchar juntos</span>
        {current && (
          <button
            className="btn ghost xs"
            onClick={() => settingsStore.set({ listenShowVideo: !settings.listenShowVideo })}
            aria-pressed={!settings.listenShowVideo}
          >
            {settings.listenShowVideo ? <EyeOff size={13} /> : <Eye size={13} />} {settings.listenShowVideo ? 'Ocultar video' : 'Ver video'}
          </button>
        )}
      </div>

      {/* El iframe nunca se desmonta mientras dura la llamada: así la música no se corta. */}
      <div className={`listen-video ${current && settings.listenShowVideo ? '' : 'collapsed'}`}>
        {src && (
          <iframe
            ref={frameRef}
            src={src}
            title={current?.title ?? 'Reproductor de YouTube'}
            allow="autoplay; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => bridge.current?.connect()}
            tabIndex={current && settings.listenShowVideo ? 0 : -1}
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
          <p className="faint tiny">Poné música de YouTube y la escuchan todos los del canal, sincronizada.</p>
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
                value={Math.min(now, Math.max(1, duration))}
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
          <div className="listen-controls">
            {state?.playing ? (
              <button className="btn sm" disabled={!!busy} onClick={() => void run('toggle', 'pause')}>
                {busy === 'toggle' ? <span className="spinner" /> : <Pause size={14} />} Pausar
              </button>
            ) : (
              <button className="btn sm" disabled={!!busy} onClick={() => void run('toggle', 'play')}>
                {busy === 'toggle' ? <span className="spinner" /> : <Play size={14} />} Reanudar
              </button>
            )}
            <button className="btn sm" disabled={!!busy} onClick={() => void run('next', 'next', { item: current.id })}>
              {busy === 'next' ? <span className="spinner" /> : <SkipForward size={14} />} Siguiente
            </button>
            <button className="btn ghost sm" onClick={() => setQueueOpen((v) => !v)} aria-expanded={queueOpen}>
              {queueOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />} Cola · {upcoming.length}
            </button>
          </div>
          <div className="listen-volume">
            <button
              className="btn ghost xs"
              onClick={() => settingsStore.set({ listenMuted: !settings.listenMuted })}
              aria-pressed={settings.listenMuted}
            >
              {settings.listenMuted ? <VolumeX size={13} /> : <Volume2 size={13} />} {settings.listenMuted ? 'Silenciado para vos' : 'Volumen'}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={settings.listenVolume}
              disabled={settings.listenMuted}
              aria-label="Volumen de la música para vos"
              onChange={(e) => settingsStore.set({ listenVolume: Number(e.target.value) })}
            />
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
              <button className="btn ghost xs danger" disabled={!!busy} onClick={() => void run('clear', 'clear')}>
                {busy === 'clear' ? <span className="spinner" /> : <Trash2 size={12} />} Cortar la música y vaciar la cola
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
