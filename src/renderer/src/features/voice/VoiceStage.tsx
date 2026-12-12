import { useEffect, useMemo, useRef, useState } from 'react'
import { Track } from 'livekit-client'
import { useTracks, type TrackReferenceOrPlaceholder } from '@livekit/components-react'
import { DemoTile, ParticipantTile } from './ParticipantTile'
import type { PresenceUser } from '@/features/presence/usePresence'

const keyOf = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`

/** Columnas para que las tarjetas 16:9 llenen el espacio disponible. */
function gridColumns(count: number): number {
  if (count <= 1) return 1
  if (count <= 4) return 2
  if (count <= 9) return 3
  if (count <= 16) return 4
  return 5
}

export function VoiceStage({ demo = [] }: { demo?: PresenceUser[] }) {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false }
    ],
    { onlySubscribed: false }
  )

  const [focusKey, setFocusKey] = useState<string | null>(null)
  const knownScreens = useRef(new Set<string>())

  // Cuando alguien empieza a compartir pantalla, se enfoca automáticamente.
  useEffect(() => {
    const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare)
    const fresh = screens.find((t) => !knownScreens.current.has(keyOf(t)) && !t.participant.isLocal)
    if (fresh) setFocusKey(keyOf(fresh))
    knownScreens.current = new Set(screens.map(keyOf))
  }, [tracks])

  const focused = useMemo(() => tracks.find((t) => keyOf(t) === focusKey) ?? null, [tracks, focusKey])
  const toggle = (t: TrackReferenceOrPlaceholder) => setFocusKey((k) => (k === keyOf(t) ? null : keyOf(t)))

  if (focused) {
    const others = tracks.filter((t) => keyOf(t) !== focusKey)
    return (
      <div className={`stage-focus ${others.length + demo.length ? '' : 'no-strip'}`}>
        <div className="stage-main">
          <ParticipantTile trackRef={focused} size="lg" focused onToggleFocus={() => setFocusKey(null)} />
        </div>
        {others.length + demo.length > 0 && (
          <div className="stage-strip">
            {others.map((t) => (
              <ParticipantTile key={keyOf(t)} trackRef={t} size="sm" onToggleFocus={() => toggle(t)} />
            ))}
            {demo.map((u) => <DemoTile key={u.userId} name={u.name} size="sm" />)}
          </div>
        )}
      </div>
    )
  }

  const count = tracks.length + demo.length
  const cols = gridColumns(count)
  const rows = Math.ceil(count / cols)
  return (
    <GridFit cols={cols} rows={rows}>
      {tracks.map((t) => (
        <ParticipantTile key={keyOf(t)} trackRef={t} size={count > 9 ? 'sm' : 'md'} onToggleFocus={() => toggle(t)} />
      ))}
      {demo.map((u) => <DemoTile key={u.userId} name={u.name} size={count > 9 ? 'sm' : 'md'} />)}
    </GridFit>
  )
}

/** Grilla que calcula el tamaño de las tarjetas 16:9 para que entren sin scroll. */
function GridFit({ cols, rows, children }: { cols: number; rows: number; children: React.ReactNode }) {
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
    </div>
  )
}
