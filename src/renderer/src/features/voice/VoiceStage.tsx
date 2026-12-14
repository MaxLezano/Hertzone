import { useEffect, useMemo, useRef, useState } from 'react'
import { Track } from 'livekit-client'
import { isTrackReference, useSpeakingParticipants, useTracks, type TrackReferenceOrPlaceholder } from '@livekit/components-react'
import { LayoutGrid, UserRound } from 'lucide-react'
import { DemoTile, ParticipantTile } from './ParticipantTile'
import type { PresenceUser } from '@/features/presence/usePresence'
import { useSettings } from '@/features/settings/settingsStore'

const keyOf = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`

/** Con más tarjetas que esto, la vista automática pasa a "quien habla" (grande + tira). */
const SPEAKER_VIEW_FROM = 7
/** Tiempo mínimo en pantalla grande antes de cambiar a otra persona (evita saltos). */
const SPEAKER_HOLD_MS = 1800

/** Quién habló último, con un mínimo de permanencia para que la vista no salte a cada ruido. */
function useActiveSpeaker(): string | null {
  const speaking = useSpeakingParticipants()
  const [current, setCurrent] = useState<string | null>(null)
  const since = useRef(0)
  const loudest = speaking.find((p) => !p.isLocal)?.identity ?? null
  useEffect(() => {
    if (!loudest || loudest === current) return
    const wait = Math.max(0, since.current + SPEAKER_HOLD_MS - Date.now())
    const t = setTimeout(() => {
      since.current = Date.now()
      setCurrent(loudest)
    }, wait)
    return () => clearTimeout(t)
  }, [loudest, current])
  return current
}

/** Columnas para que las tarjetas 16:9 llenen el espacio disponible. */
function gridColumns(count: number): number {
  if (count <= 1) return 1
  if (count <= 4) return 2
  if (count <= 9) return 3
  if (count <= 16) return 4
  return 5
}

export function VoiceStage({ demo: demoAll = [] }: { demo?: PresenceUser[] }) {
  const allTracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false }
    ],
    { onlySubscribed: false }
  )
  // "Ocultar participantes": quedan sólo las pantallas y cámaras encendidas (si no hay ninguna, se ve a todos).
  const showPeople = useSettings().stageParticipants
  const withVideo = allTracks.filter((t) => isTrackReference(t) && !t.publication.isMuted)
  const onlyVideo = !showPeople && withVideo.length > 0
  const tracks = onlyVideo ? withVideo : allTracks
  const demo = onlyVideo ? [] : demoAll

  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [layout, setLayout] = useState<'auto' | 'grid'>('auto')
  const activeSpeaker = useActiveSpeaker()
  const knownScreens = useRef(new Set<string>())

  // Cuando alguien empieza a compartir pantalla, se enfoca automáticamente.
  useEffect(() => {
    const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare)
    const fresh = screens.find((t) => !knownScreens.current.has(keyOf(t)) && !t.participant.isLocal)
    if (fresh) setFocusKey(keyOf(fresh))
    knownScreens.current = new Set(screens.map(keyOf))
  }, [tracks])

  const count = tracks.length + demo.length
  const crowded = count >= SPEAKER_VIEW_FROM
  const manual = useMemo(() => tracks.find((t) => keyOf(t) === focusKey) ?? null, [tracks, focusKey])
  // Vista automática con mucha gente: en grande, la cámara de quien habla; si nadie habló todavía,
  // otra persona (real o de prueba) y, como último recurso, yo.
  const speakerView = !manual && crowded && layout === 'auto'
  const speakerTrack = speakerView
    ? (tracks.find((t) => t.source === Track.Source.Camera && t.participant.identity === activeSpeaker) ??
      tracks.find((t) => !t.participant.isLocal) ??
      null)
    : null
  const speakerDemo = speakerView && !speakerTrack ? (demo[0] ?? null) : null
  const auto = speakerView && !speakerTrack && !speakerDemo ? (tracks[0] ?? null) : speakerTrack
  const focused = manual ?? auto
  const layoutToggle = crowded && !manual && (
    <button className="btn sm stage-layout-btn" onClick={() => setLayout((l) => (l === 'auto' ? 'grid' : 'auto'))}>
      {layout === 'auto' ? <LayoutGrid size={14} /> : <UserRound size={14} />}
      {layout === 'auto' ? 'Ver grilla' : 'Ver quien habla'}
    </button>
  )
  const toggle = (t: TrackReferenceOrPlaceholder) => setFocusKey((k) => (k === keyOf(t) ? null : keyOf(t)))

  if (focused || speakerDemo) {
    const others = focused ? tracks.filter((t) => keyOf(t) !== keyOf(focused)) : tracks
    const otherDemo = speakerDemo ? demo.filter((u) => u.userId !== speakerDemo.userId) : demo
    return (
      <div className={`stage-focus ${others.length + otherDemo.length ? '' : 'no-strip'}`}>
        <div className="stage-main">
          {focused ? (
            <ParticipantTile
              trackRef={focused}
              size="lg"
              focused={!!manual}
              onToggleFocus={() => (manual ? setFocusKey(null) : toggle(focused))}
            />
          ) : (
            <DemoTile name={speakerDemo!.name} size="lg" />
          )}
          {layoutToggle}
        </div>
        {others.length + otherDemo.length > 0 && (
          <div className="stage-strip">
            {others.map((t) => (
              <ParticipantTile key={keyOf(t)} trackRef={t} size="sm" onToggleFocus={() => toggle(t)} />
            ))}
            {otherDemo.map((u) => <DemoTile key={u.userId} name={u.name} size="sm" />)}
          </div>
        )}
      </div>
    )
  }

  const cols = gridColumns(count)
  const rows = Math.ceil(count / cols)
  return (
    <GridFit cols={cols} rows={rows} overlay={layoutToggle}>
      {tracks.map((t) => (
        <ParticipantTile key={keyOf(t)} trackRef={t} size={count > 9 ? 'sm' : 'md'} onToggleFocus={() => toggle(t)} />
      ))}
      {demo.map((u) => <DemoTile key={u.userId} name={u.name} size={count > 9 ? 'sm' : 'md'} />)}
    </GridFit>
  )
}

/** Grilla que calcula el tamaño de las tarjetas 16:9 para que entren sin scroll. */
function GridFit({ cols, rows, overlay, children }: { cols: number; rows: number; overlay?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [tileW, setTileW] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const GAP = 12
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      const byWidth = (width - GAP * (cols - 1)) / cols
      const byHeight = ((height - GAP * (rows - 1)) / rows) * (16 / 9)
      setTileW(Math.max(120, Math.floor(Math.min(byWidth, byHeight))))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [cols, rows])

  return (
    <div ref={ref} className="stage-grid" style={{ gridTemplateColumns: `repeat(${cols}, ${tileW}px)` }}>
      {children}
      {overlay}
    </div>
  )
}
