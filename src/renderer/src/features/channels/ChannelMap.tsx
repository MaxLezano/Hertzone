import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Move, RotateCcw } from 'lucide-react'
import { Emblem } from '@/brand/Emblem'
import { useSettings } from '@/features/settings/settingsStore'
import type { PresenceUser } from '@/features/presence/usePresence'
import { ChannelCard } from './ChannelCard'
import { COLORS } from './channelMeta'
import type { Channel } from './useChannels'
import type { UnreadCount } from '@/features/text/useUnread'

type Pt = { x: number; y: number }
type Rect = { x: number; y: number; w: number; h: number }
type Layout = Record<string, Pt> // centros normalizados (0..1)
type Route = { pts: Pt[]; cum: number[]; total: number; hubIndex: number; to: string; start: number; duration: number }

const CARD_W = 372
const CARD_H = 150
const PAD = 14
const HUB = 76
const AMP = 7 // la forma del hilo no cambia con hover ni ocupación: así nunca se deforma bajo el punto
const COMET = 90

const storeKey = (serverId: string) => `hertzone.map.${serverId}`

function loadLayout(serverId: string): Layout {
  try {
    return JSON.parse(localStorage.getItem(storeKey(serverId)) ?? '{}') as Layout
  } catch {
    return {}
  }
}

/** Reparte las tarjetas en anillo (dos anillos si son muchas) alrededor del centro. */
function defaultLayout(ids: string[]): Layout {
  const n = ids.length
  const out: Layout = {}
  ids.forEach((id, i) => {
    const r = n <= 7 || i % 2 === 0 ? 1 : 0.55
    const a = -Math.PI / 2 + (i / Math.max(n, 1)) * Math.PI * 2
    out[id] = { x: 0.5 + Math.cos(a) * 0.36 * r, y: 0.5 + Math.sin(a) * 0.34 * r }
  })
  return out
}

/** Hilo de sonido: una onda entre a y b, anclada en los extremos. */
function wavePoints(a: Pt, b: Pt, amp: number): Pt[] {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const cycles = Math.max(1, Math.round(len / 80))
  const steps = Math.max(24, Math.round(len / 4))
  const pts: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const off = amp * Math.sin(Math.PI * t) * Math.sin(t * cycles * Math.PI * 2)
    pts.push({ x: a.x + dx * t + nx * off, y: a.y + dy * t + ny * off })
  }
  return pts
}

const toPath = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')
const lerp = (a: Pt, b: Pt, k: number): Pt => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })
const inside = (p: Pt, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h

/** Corta el hilo (centro → tarjeta) justo donde toca el borde de la tarjeta. */
function clipAtRect(pts: Pt[], r: Rect): Pt[] {
  const i = pts.findIndex((p) => inside(p, r))
  if (i <= 0) return i === 0 ? [pts[0]] : pts
  let lo = 0
  let hi = 1
  for (let k = 0; k < 10; k++) {
    const mid = (lo + hi) / 2
    if (inside(lerp(pts[i - 1], pts[i], mid), r)) hi = mid
    else lo = mid
  }
  return [...pts.slice(0, i), lerp(pts[i - 1], pts[i], lo)]
}

/** Quita el tramo que queda dentro del círculo central. */
function clipFromHub(pts: Pt[], hub: Pt, radius: number): Pt[] {
  const i = pts.findIndex((p) => Math.hypot(p.x - hub.x, p.y - hub.y) > radius)
  if (i <= 0) return pts
  const a = pts[i - 1]
  const b = pts[i]
  const da = Math.hypot(a.x - hub.x, a.y - hub.y)
  const db = Math.hypot(b.x - hub.x, b.y - hub.y)
  return [lerp(a, b, (radius - da) / (db - da || 1)), ...pts.slice(i)]
}

function measure(pts: Pt[]) {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  return { cum, total: cum[cum.length - 1] }
}

/** Índice del segmento que contiene la distancia d (búsqueda binaria). */
function segmentAt(cum: number[], d: number) {
  let lo = 1
  let hi = cum.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cum[mid] < d) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Salida suave y llegada sin rebote (aprox. cubic-bezier(0.33, 0, 0.15, 1)). */
const ease = (t: number) => 1 - Math.pow(1 - t, 3.2) * (1 - 0.35 * t * (1 - t))

const pointAt = (r: Route, dist: number) => {
  const i = segmentAt(r.cum, dist)
  return { i, at: lerp(r.pts[i - 1], r.pts[i], (dist - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1)) }
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const MemoCard = memo(ChannelCard)

type Props = {
  serverId: string
  channels: Channel[]
  occupants: (channelId: string) => PresenceUser[]
  currentId: string | null
  /** Canal de texto abierto en este momento. */
  openId?: string | null
  connectingId: string | null
  isOwner: boolean
  onJoin: (c: Channel) => void
  onEdit: (c: Channel) => void
  /** Abre el chat propio de un canal de voz. */
  onChat: (c: Channel) => void
  onTravelEnd: () => void
  unread: (channelId: string) => UnreadCount
}

export function ChannelMap(p: Props) {
  const settings = useSettings()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [saved, setSaved] = useState<Layout>(() => loadLayout(p.serverId))
  const [hover, setHover] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [arrived, setArrived] = useState<string | null>(null)
  const drag = useRef<{ id: string; sx: number; sy: number; base: Pt; moved: boolean } | null>(null)
  const nodes = useRef(new Map<string, HTMLDivElement>())

  // Capa de viaje: se anima con refs (sin re-render de React por cuadro).
  const route = useRef<Route | null>(null)
  const raf = useRef(0)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const litRef = useRef<SVGPathElement>(null)
  const cometRef = useRef<SVGPathElement>(null)
  const glowRef = useRef<SVGCircleElement>(null)
  const coreRef = useRef<SVGCircleElement>(null)
  const ringRef = useRef<SVGCircleElement>(null)
  const onTravelEnd = useRef(p.onTravelEnd)
  onTravelEnd.current = p.onTravelEnd

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measureBox = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measureBox()
    const ro = new ResizeObserver(measureBox)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const clearTimers = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current)
      clearTimers()
    },
    []
  )

  const idsKey = p.channels.map((c) => c.id).join(',')
  const defaults = useMemo(() => defaultLayout(idsKey ? idsKey.split(',') : []), [idsKey])
  const hub: Pt = useMemo(() => ({ x: size.w / 2, y: size.h / 2 }), [size.w, size.h])

  const toPx = useCallback(
    (n: Pt): Pt => ({
      x: Math.min(Math.max(n.x * size.w, CARD_W / 2 + PAD), Math.max(size.w - CARD_W / 2 - PAD, CARD_W / 2 + PAD)),
      y: Math.min(Math.max(n.y * size.h, CARD_H / 2 + PAD), Math.max(size.h - CARD_H / 2 - PAD, CARD_H / 2 + PAD))
    }),
    [size.w, size.h]
  )

  const centers = useMemo(() => {
    const out: Record<string, Pt> = {}
    for (const c of p.channels) out[c.id] = toPx(saved[c.id] ?? defaults[c.id] ?? { x: 0.5, y: 0.2 })
    return out
  }, [p.channels, saved, defaults, toPx])

  const lines = useMemo(() => {
    const out: Record<string, { pts: Pt[]; d: string }> = {}
    for (const c of p.channels) {
      const pts = wavePoints(hub, centers[c.id], AMP)
      out[c.id] = { pts, d: toPath(pts) }
    }
    return out
  }, [p.channels, centers, hub])

  /** Rectángulo real de la tarjeta (medido), en coordenadas del mapa. */
  const rectOf = (id: string): Rect | null => {
    const el = nodes.current.get(id)
    const b = box.current
    if (!el || !b) return null
    const r = el.getBoundingClientRect()
    const o = b.getBoundingClientRect()
    return { x: r.left - o.left - 1, y: r.top - o.top - 1, w: r.width + 2, h: r.height + 2 }
  }

  const layer = () => [litRef.current, cometRef.current, glowRef.current, coreRef.current]

  const hideLayer = () => {
    for (const el of layer()) {
      el?.getAnimations().forEach((a) => a.cancel())
      el?.setAttribute('opacity', '0')
    }
  }

  const finish = (to: string, end: Pt) => {
    route.current = null
    setArrived(to)
    coreRef.current?.animate([{ r: '4px', opacity: 1 }, { r: '6px', opacity: 1, offset: 0.35 }, { r: '6px', opacity: 0 }], { duration: 320, fill: 'forwards' })
    glowRef.current?.animate([{ opacity: 0.22 }, { opacity: 0 }], { duration: 320, fill: 'forwards' })
    const ring = ringRef.current
    if (ring) {
      ring.setAttribute('cx', String(end.x))
      ring.setAttribute('cy', String(end.y))
      ring.animate([{ r: '4px', opacity: 0.5 }, { r: '16px', opacity: 0 }], { duration: 380, easing: 'ease-out', fill: 'forwards' })
    }
    timers.current.push(
      setTimeout(() => onTravelEnd.current(), 250),
      setTimeout(() => setArrived((a) => (a === to ? null : a)), 1000)
    )
  }

  const run = (r: Route) => {
    const lit = litRef.current
    const comet = cometRef.current
    const glow = glowRef.current
    const core = coreRef.current
    if (!lit || !comet || !glow || !core) return
    route.current = r
    hideLayer()
    const d = toPath(r.pts)
    lit.setAttribute('d', d)
    comet.setAttribute('d', d)
    lit.style.strokeDasharray = `${r.total} ${r.total}`
    lit.style.strokeDashoffset = String(r.total)
    // Sólo el punto viaja: el hilo no se ilumina ni deja estela.
    lit.setAttribute('opacity', '0')
    comet.setAttribute('opacity', '0')

    const frame = (now: number) => {
      const t = Math.min(1, (now - r.start) / r.duration)
      const dist = ease(t) * r.total
      const { at } = pointAt(r, dist)
      const appear = Math.min(1, (now - r.start) / 120)
      core.setAttribute('cx', String(at.x))
      core.setAttribute('cy', String(at.y))
      core.setAttribute('r', String(4 * appear))
      core.setAttribute('opacity', String(appear))
      glow.setAttribute('cx', String(at.x))
      glow.setAttribute('cy', String(at.y))
      glow.setAttribute('opacity', String(0.22 * appear))
      lit.style.strokeDashoffset = String(r.total - dist)
      const seg = Math.min(COMET, dist)
      comet.style.strokeDasharray = `${seg} ${r.total + COMET}`
      comet.style.strokeDashoffset = String(-(dist - seg))
      if (t < 1) raf.current = requestAnimationFrame(frame)
      else finish(r.to, at)
    }
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(frame)
  }

  /** El punto viaja por los hilos: desde tu canal (o el centro) hasta el borde de la tarjeta destino. */
  const travel = (to: string) => {
    clearTimers()
    const reduce = settings.reduceMotion || prefersReducedMotion()
    const target = lines[to]
    const toRect = rectOf(to)
    if (reduce || !target || !toRect) {
      setArrived(to)
      timers.current.push(
        setTimeout(() => onTravelEnd.current(), 400),
        setTimeout(() => setArrived((a) => (a === to ? null : a)), 1000)
      )
      return
    }
    const outbound = clipAtRect(target.pts, toRect)

    let pts: Pt[]
    let hubIndex: number
    const prev = route.current
    const fromRect = p.currentId && p.currentId !== to ? rectOf(p.currentId) : null
    if (prev) {
      // Cambio de destino a mitad de camino: volver por el hilo actual hasta el centro, sin saltos.
      const t = Math.min(1, (performance.now() - prev.start) / prev.duration)
      const { i, at } = pointAt(prev, ease(t) * prev.total)
      const back = i <= prev.hubIndex ? prev.pts.slice(i, prev.hubIndex + 1) : prev.pts.slice(prev.hubIndex, i).reverse()
      const toHub = [at, ...back]
      pts = [...toHub, ...outbound.slice(1)]
      hubIndex = toHub.length - 1
    } else if (p.currentId && fromRect && lines[p.currentId]) {
      // Desde mi canal actual: borde de mi tarjeta → centro → tarjeta destino.
      const inbound = clipAtRect(lines[p.currentId].pts, fromRect).reverse()
      pts = [...inbound, ...outbound.slice(1)]
      hubIndex = inbound.length - 1
    } else {
      // Sin llamada: sale del borde del círculo central.
      pts = clipFromHub(outbound, hub, HUB / 2 + 2)
      hubIndex = 0
    }
    if (pts.length < 2) return
    const { cum, total } = measure(pts)
    const duration = Math.min(1400, Math.max(650, total * 1.1))
    run({ pts, cum, total, hubIndex, to, start: performance.now(), duration })
  }

  // Si la conexión falla mientras viaja el punto, se apaga en el lugar.
  useEffect(() => {
    const r = route.current
    if (!r || performance.now() - r.start < 300) return
    if (p.connectingId !== r.to && p.currentId !== r.to) {
      cancelAnimationFrame(raf.current)
      route.current = null
      for (const el of layer()) el?.animate([{ opacity: el.getAttribute('opacity') ?? '1' }, { opacity: 0 }], { duration: 220, fill: 'forwards' })
    }
  }, [p.connectingId, p.currentId])

  const join = (c: Channel) => {
    if (c.type === 'texto') return p.onJoin(c)
    if (route.current?.to === c.id) return
    travel(c.id)
    p.onJoin(c)
  }

  const onPointerDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    drag.current = { id, sx: e.clientX, sy: e.clientY, base: centers[id], moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      setDragging(d.id)
      cancelAnimationFrame(raf.current)
      route.current = null
      hideLayer()
    }
    d.moved = true
    setSaved((s) => ({ ...s, [d.id]: { x: (d.base.x + dx) / size.w, y: (d.base.y + dy) / size.h } }))
  }
  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    setDragging(null)
    if (d?.moved) setSaved((s) => (localStorage.setItem(storeKey(p.serverId), JSON.stringify(s)), s))
  }

  const resetLayout = () => {
    localStorage.removeItem(storeKey(p.serverId))
    setSaved({})
  }

  const counts = useMemo(() => {
    const out: Record<string, PresenceUser[]> = {}
    for (const c of p.channels) out[c.id] = p.occupants(c.id)
    return out
  }, [p.channels, p.occupants])
  const anyActive = p.channels.some((c) => counts[c.id].length > 0)
  const ready = size.w > 0
  const narrow = ready && size.w < CARD_W * 2 + HUB + PAD * 4

  const cardFor = (c: Channel, i: number) => (
    <MemoCard
      channel={c}
      index={i}
      occupants={counts[c.id]}
      current={c.type === 'texto' ? p.openId === c.id : p.currentId === c.id}
      connecting={p.connectingId === c.id}
      canEdit={p.isOwner}
      onJoin={() => join(c)}
      onEdit={() => p.onEdit(c)}
      onChat={() => p.onChat(c)}
      unread={p.unread(c.id)}
    />
  )

  if (narrow) {
    // Mapa muy angosto: las tarjetas se pisarían con el centro, así que se muestran en grilla.
    return (
      <div className="map" ref={box}>
        <div className="deck-grid">{p.channels.map((c, i) => <div key={c.id}>{cardFor(c, i)}</div>)}</div>
      </div>
    )
  }

  return (
    <div className="map" ref={box}>
      {ready && (
        <>
          <svg className="map-lines" width={size.w} height={size.h} aria-hidden>
            <defs>
              <filter id="hz-dot-blur" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="2.5" />
              </filter>
            </defs>
            {p.channels.map((c) => {
              const color = COLORS[c.color]?.hex ?? COLORS.amber.hex
              const active = counts[c.id].length > 0
              const lit = active || hover === c.id || p.currentId === c.id
              return (
                <g key={c.id}>
                  <path d={lines[c.id].d} className={`map-line ${lit ? 'lit' : ''} ${c.type === 'texto' ? 'text' : ''}`} stroke={color} />
                  {active && <path d={lines[c.id].d} className="map-flow" stroke={color} />}
                </g>
              )
            })}
            <path ref={litRef} className="map-travel-lit" opacity={0} />
            <path ref={cometRef} className="map-travel-comet" opacity={0} />
            <circle ref={glowRef} r={10} className="map-dot-glow" filter="url(#hz-dot-blur)" opacity={0} />
            <circle ref={coreRef} r={4} className="map-dot" opacity={0} />
            <circle ref={ringRef} r={4} className="map-ring" opacity={0} />
          </svg>

          <div className={`map-hub ${anyActive ? 'active' : ''}`} style={{ left: hub.x - HUB / 2, top: hub.y - HUB / 2, width: HUB, height: HUB }}>
            <Emblem size={40} mode={anyActive ? 'live' : 'static'} />
          </div>

          {p.channels.map((c, i) => {
            const at = centers[c.id]
            return (
              <div
                key={c.id}
                ref={(el) => {
                  if (el) nodes.current.set(c.id, el)
                  else nodes.current.delete(c.id)
                }}
                className={`map-node ${dragging === c.id ? 'dragging' : ''} ${arrived === c.id ? 'arrived' : ''}`}
                style={{ width: CARD_W, transform: `translate(${at.x - CARD_W / 2}px, ${at.y - CARD_H / 2}px)` }}
                onPointerDown={(e) => onPointerDown(e, c.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onMouseEnter={() => setHover(c.id)}
                onMouseLeave={() => setHover((h) => (h === c.id ? null : h))}
              >
                {cardFor(c, i)}
              </div>
            )
          })}

          <div className="map-tools">
            <span className="faint tiny row" style={{ gap: 6 }}>
              <Move size={13} /> Arrastrá las tarjetas para armar tu mapa (sólo lo ves vos)
            </span>
            {Object.keys(saved).length > 0 && (
              <button className="btn ghost sm" onClick={resetLayout}>
                <RotateCcw size={13} /> Ordenar
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
