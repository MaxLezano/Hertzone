import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RemoteParticipant, RemoteTrackPublication, Track, type Participant } from 'livekit-client'
import {
  VideoTrack,
  isTrackReference,
  useConnectionQualityIndicator,
  useIsMuted,
  useIsSpeaking,
  useParticipantAttributes,
  type TrackReferenceOrPlaceholder
} from '@livekit/components-react'
import { AudioLines, Expand, Eye, EyeOff, HeadphoneOff, MicOff, Minimize2, MonitorUp, Pin, Volume2 } from 'lucide-react'
import { Avatar } from '@/shared/ui/Avatar'
import { participantVolumes } from './participantVolumes'
import { SIGNAL_LABEL, pingOf, signalLevel } from './ping'
import { useRecentSound } from '@/features/soundboard/player'
import { ScreenStats } from './ScreenStats'
import { screenWatch, useWatchingScreen } from './screenWatch'

type Props = {
  trackRef: TrackReferenceOrPlaceholder
  focused?: boolean
  onToggleFocus?: () => void
  size?: 'lg' | 'md' | 'sm'
}

const avatarOf = (p: Participant): string | null => {
  try {
    return (JSON.parse(p.metadata || '{}') as { avatarUrl?: string }).avatarUrl ?? null
  } catch {
    return null
  }
}

/** Barras de señal con la latencia de esa persona con el servidor de voz. */
export function SignalMeter({ ping, level }: { ping: number | null; level: number }) {
  const label = ping === null ? SIGNAL_LABEL[level] : `${SIGNAL_LABEL[level]}: ${ping} ms con el servidor`
  return (
    <span className={`signal q${level}`} data-tip={label} aria-label={label} role="img">
      <span className="quality">
        <i />
        <i />
        <i />
      </span>
      <span className="signal-ms mono">{ping === null ? '-- ms' : `${ping} ms`}</span>
    </span>
  )
}

function QualityBars({ participant }: { participant: Participant }) {
  const { quality } = useConnectionQualityIndicator({ participant })
  useParticipantAttributes({ participant })
  const ping = pingOf(participant)
  return <SignalMeter ping={ping} level={signalLevel(ping, quality)} />
}

function VolumeControl({ participant }: { participant: RemoteParticipant }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [volume, setVolume] = useState(() => participantVolumes.get(participant.identity))
  const popRef = useRef<HTMLDivElement>(null)
  const change = (v: number) => {
    setVolume(v)
    participant.setVolume(v)
    participantVolumes.set(participant.identity, v)
  }
  useEffect(() => {
    if (!pos) return
    const onDown = (e: MouseEvent) => !popRef.current?.contains(e.target as Node) && setPos(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setPos(null))
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [pos])
  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const width = 240
    setPos(pos ? null : { top: r.bottom + 6, left: Math.max(8, Math.min(window.innerWidth - width - 8, r.right - width)) })
  }
  return (
    <>
      <button className="btn sm" onMouseDown={(e) => pos && e.stopPropagation()} onClick={open} aria-expanded={!!pos}>
        <Volume2 size={14} /> {Math.round(volume * 100)}%
      </button>
      {pos &&
        createPortal(
          <div ref={popRef} className="volume-pop" style={pos} onDoubleClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Volumen de ${participant.name || participant.identity}`}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="label">Volumen</span>
              <span className="small mono">{Math.round(volume * 100)}%</span>
            </div>
            <input type="range" min={0} max={1} step={0.01} value={volume} autoFocus aria-label="Volumen" onChange={(e) => change(Number(e.target.value))} />
            <button className="btn ghost sm block" style={{ marginTop: 8 }} onClick={() => change(volume > 0 ? 0 : 1)}>
              {volume > 0 ? 'Silenciar para mí' : 'Restaurar volumen'}
            </button>
          </div>,
          document.body
        )}
    </>
  )
}

export function VoiceWave({ on }: { on: boolean }) {
  return (
    <span className={`wave ${on ? 'on' : ''}`} aria-hidden>
      <i /><i /><i /><i />
    </span>
  )
}

export function ParticipantTile({ trackRef, focused, onToggleFocus, size = 'md' }: Props) {
  const p = trackRef.participant
  const isScreen = trackRef.source === Track.Source.ScreenShare
  const speaking = useIsSpeaking(p)
  const micMuted = useIsMuted({
    participant: p,
    source: Track.Source.Microphone,
    publication: p.getTrackPublication(Track.Source.Microphone)
  })
  const { attributes } = useParticipantAttributes({ participant: p })
  const deafened = attributes?.deafened === '1'
  const recentSound = useRecentSound(p.identity)
  const ref = useRef<HTMLDivElement>(null)

  // Pantalla ajena: no se recibe hasta tocar "Ver" (screenWatch.ts).
  const remoteScreen =
    isScreen && isTrackReference(trackRef) && trackRef.publication instanceof RemoteTrackPublication ? trackRef.publication : null
  const watching = useWatchingScreen(remoteScreen?.trackSid)
  const gated = !!remoteScreen && !watching
  const screenLoading = !!remoteScreen && watching && !remoteScreen.track
  const hasVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted && !gated && !screenLoading
  const name = p.name || p.identity
  const avatarSize = size === 'lg' ? 112 : size === 'sm' ? 48 : 80

  // La propia pantalla se ve igual que la ven los demás, pero sin pantalla completa: si Hertzone
  // queda dentro de lo que se comparte, a pantalla completa se forma el efecto espejo infinito.
  const isOwnScreen = isScreen && p.isLocal
  const canFullscreen = hasVideo && !isOwnScreen
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void ref.current?.requestFullscreen().catch(() => undefined)
  }

  return (
    <div
      ref={ref}
      className={`tile ${isScreen ? 'screen' : ''} ${gated || screenLoading ? 'screen-idle' : ''} ${speaking && !isScreen ? 'speaking' : ''}`}
      onDoubleClick={canFullscreen ? toggleFullscreen : onToggleFocus}
    >
      {hasVideo ? (
        <VideoTrack trackRef={trackRef} />
      ) : gated ? (
        <div className="tile-watch">
          {size !== 'sm' && <span className="tile-watch-text">{name} está compartiendo pantalla</span>}
          <button className="btn primary sm" onClick={() => screenWatch.watch(remoteScreen!)} onDoubleClick={(e) => e.stopPropagation()}>
            <Eye size={14} /> {size === 'sm' ? 'Ver' : 'Ver transmisión'}
          </button>
        </div>
      ) : screenLoading ? (
        <div className="tile-watch" role="status">
          <span className="spinner" aria-hidden />
          {size !== 'sm' && <span className="tile-watch-text">Conectando a la transmisión</span>}
        </div>
      ) : (
        <div className="tile-avatar">
          <Avatar name={name} url={avatarOf(p)} size={avatarSize} />
        </div>
      )}

      <div className="tile-plate">
        {isScreen ? <MonitorUp size={14} /> : <VoiceWave on={speaking && !micMuted} />}
        <span className="ellipsis">{isScreen ? `Pantalla de ${name}` : name}</span>
        {!isScreen && micMuted && <MicOff size={14} className="off" aria-label="Micrófono apagado" />}
        {!isScreen && deafened && <HeadphoneOff size={14} className="off" aria-label="Ensordecido" />}
        {!isScreen && recentSound && (
          <span className="chip sound-chip" aria-live="polite">
            <AudioLines size={12} /> <span className="ellipsis">{recentSound}</span>
          </span>
        )}
        {!isScreen && <QualityBars participant={p} />}
        {isScreen && hasVideo && <ScreenStats track={trackRef.publication?.track} tile={ref} />}
      </div>

      <div className="tile-actions">
        {!isScreen && p instanceof RemoteParticipant && <VolumeControl participant={p} />}
        {remoteScreen && watching && (
          <button className="btn sm" onClick={() => screenWatch.stop(remoteScreen)}>
            <EyeOff size={14} /> Dejar de ver
          </button>
        )}
        {onToggleFocus && (
          <button className="btn sm" onClick={onToggleFocus}>
            {focused ? <Minimize2 size={14} /> : <Pin size={14} />} {focused ? 'Cuadrícula' : 'Enfocar'}
          </button>
        )}
        {canFullscreen && (
          <button className="btn sm" onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 size={14} /> : <Expand size={14} />} {fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          </button>
        )}
      </div>
    </div>
  )
}

/** Tarjeta de un participante de prueba (sólo desarrollo): habla de a ratos, sin audio real. */
export function DemoTile({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const [speaking, setSpeaking] = useState(false)
  const ping = demoPing(name)
  const [muted] = useState(() => Math.random() < 0.2)
  useEffect(() => {
    if (muted) return
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      setSpeaking((s) => Math.random() < (s ? 0.55 : 0.18))
      timer = setTimeout(tick, 500 + Math.random() * 1500)
    }
    timer = setTimeout(tick, Math.random() * 1500)
    return () => clearTimeout(timer)
  }, [muted])
  const avatarSize = size === 'lg' ? 112 : size === 'sm' ? 48 : 80
  return (
    <div className={`tile demo ${speaking ? 'speaking' : ''}`}>
      <div className="tile-avatar">
        <Avatar name={name} url={null} size={avatarSize} />
      </div>
      <div className="tile-plate">
        <VoiceWave on={speaking} />
        <span className="ellipsis">{name}</span>
        {muted && <MicOff size={14} className="off" aria-label="Micrófono apagado" />}
        <SignalMeter ping={ping} level={signalLevel(ping)} />
        <span className="chip demo-chip">Prueba</span>
      </div>
    </div>
  )
}

/** Latencia inventada y estable para una persona de prueba (20 a 220 ms). */
export function demoPing(seed: string): number {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0
  return 20 + (Math.abs(h) % 200)
}
