import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, ExternalLink, Minus, Play, Plus, Scan, X } from 'lucide-react'
import { supabase } from '@/shared/supabase'

// ─── Detección de links embebibles ──────────────────────────────────────────

export type Embed =
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string }
  | { kind: 'youtube'; url: string; id: string; start: number }
  | { kind: 'link'; url: string }

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi
const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i
const VIDEO_RE = /\.(mp4|webm|mov)(\?.*)?$/i

/** "265", "265s", "4m25s", "1h2m3s" → segundos. */
const seconds = (t: string | null) => {
  if (!t) return 0
  if (/^\d+s?$/.test(t)) return parseInt(t, 10)
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/)
  return m ? (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0)) : 0
}

function youtube(raw: string): { id: string; start: number } | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '')
  let id: string | null = null
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0]
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v')
    else {
      const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)
      id = m?.[1] ?? null
    }
  }
  if (!id || !/^[\w-]{11}$/.test(id)) return null
  return { id, start: seconds(u.searchParams.get('t') ?? u.searchParams.get('start')) }
}

export function findEmbeds(text: string): Embed[] {
  const out: Embed[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0]
    if (seen.has(url) || !url.startsWith('https://')) continue
    seen.add(url)
    const yt = youtube(url)
    if (yt) out.push({ kind: 'youtube', url, ...yt })
    else if (IMAGE_RE.test(url)) out.push({ kind: 'image', url })
    else if (VIDEO_RE.test(url)) out.push({ kind: 'video', url })
    else out.push({ kind: 'link', url })
    if (out.length >= 3) break
  }
  return out
}

// ─── YouTube ────────────────────────────────────────────────────────────────

type OEmbed = { title?: string; author_name?: string }
const oembedCache = new Map<string, Promise<OEmbed | null>>()
const oembed = (url: string) => {
  let p = oembedCache.get(url)
  if (!p) {
    p = fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`)
      .then((r) => (r.ok ? (r.json() as Promise<OEmbed>) : null))
      .catch(() => null)
    oembedCache.set(url, p)
  }
  return p
}

/** Tarjeta con miniatura y título; al darle a reproducir se carga el reproductor ahí mismo. */
export function YouTubeEmbed({ url, id, start }: { url: string; id: string; start: number }) {
  const [playing, setPlaying] = useState(false)
  const [info, setInfo] = useState<OEmbed | null>(null)
  useEffect(() => {
    let alive = true
    void oembed(url).then((d) => alive && setInfo(d))
    return () => {
      alive = false
    }
  }, [url])

  const params = new URLSearchParams({ autoplay: '1', rel: '0', modestbranding: '1', ...(start ? { start: String(start) } : {}) })
  return (
    <div className="embed-yt">
      <div className="embed-yt-meta">
        <span className="embed-source">YouTube{info?.author_name ? ` · ${info.author_name}` : ''}</span>
        <a href={url} target="_blank" rel="noreferrer noopener" className="embed-title ellipsis">
          {info?.title ?? 'Ver en YouTube'}
        </a>
      </div>
      <div className="embed-yt-frame">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}?${params}`}
            title={info?.title ?? 'Video de YouTube'}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button className="embed-yt-poster" onClick={() => setPlaying(true)} aria-label={`Reproducir ${info?.title ?? 'video'}`}>
            <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" draggable={false} />
            <span className="embed-play">
              <Play size={22} fill="currentColor" /> Reproducir
            </span>
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Links genéricos (Open Graph) ──────────────────────────────────────────

type Preview = { url: string; siteName: string | null; title: string | null; description: string | null; image: string | null }
const previewCache = new Map<string, Promise<Preview | null>>()
const fetchPreview = (url: string) => {
  let p = previewCache.get(url)
  if (!p) {
    p = supabase.functions
      .invoke<{ preview: Preview | null }>('link-preview', { body: { url } })
      .then(({ data, error }) => {
        // Si falló la red o la función, se permite reintentar en el próximo render.
        if (error) previewCache.delete(url)
        return data?.preview ?? null
      })
      .catch(() => (previewCache.delete(url), null))
    previewCache.set(url, p)
  }
  return p
}

/** Tarjeta con sitio, título, descripción y miniatura. Si el sitio no da datos, no se muestra nada. */
export function LinkEmbed({ url }: { url: string }) {
  const [state, setState] = useState<{ loading: boolean; data: Preview | null }>({ loading: true, data: null })
  const [imgOk, setImgOk] = useState(true)
  useEffect(() => {
    let alive = true
    setState({ loading: true, data: null })
    setImgOk(true)
    void fetchPreview(url).then((data) => alive && setState({ loading: false, data }))
    return () => {
      alive = false
    }
  }, [url])

  if (state.loading) {
    return (
      <div className="embed-link loading" role="status" aria-label="Cargando vista previa del link">
        <div className="embed-link-text">
          <span className="skeleton" style={{ width: '30%', height: 10 }} />
          <span className="skeleton" style={{ width: '80%', height: 14 }} />
          <span className="skeleton" style={{ width: '95%', height: 10 }} />
        </div>
        <span className="embed-link-thumb skeleton" />
      </div>
    )
  }
  const p = state.data
  if (!p) return null
  return (
    <div className="embed-link">
      <div className="embed-link-text">
        {p.siteName && <span className="embed-source ellipsis">{p.siteName}</span>}
        <a href={url} target="_blank" rel="noreferrer noopener" className="embed-title clamp-2">
          {p.title ?? url}
        </a>
        {p.description && <p className="embed-desc clamp-3">{p.description}</p>}
      </div>
      {p.image && imgOk && (
        <a href={url} target="_blank" rel="noreferrer noopener" className="embed-link-thumb" tabIndex={-1} aria-hidden>
          <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setImgOk(false)} />
        </a>
      )}
    </div>
  )
}

// ─── Visor de imágenes ──────────────────────────────────────────────────────

export type Zoom = { src: string; name: string; size?: string; onDownload?: () => void }

type View = { scale: number; x: number; y: number }
const MIN_SCALE = 0.1
const MAX_SCALE = 10
const PAD = 32
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/**
 * Visor: abre la imagen completa (a tamaño real si entra, achicada si no).
 * Rueda del mouse = zoom hacia el cursor, arrastrar = mover, doble clic = acercar / ver completa.
 */
export function Lightbox({ zoom, onClose }: { zoom: Zoom; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [panning, setPanning] = useState(false)
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null)

  const fitView = useCallback((): View | null => {
    const el = stage.current
    if (!el || !dims) return null
    const { width, height } = el.getBoundingClientRect()
    const scale = Math.min(1, (width - PAD * 2) / dims.w, (height - PAD * 2) / dims.h)
    return { scale, x: (width - dims.w * scale) / 2, y: (height - dims.h * scale) / 2 }
  }, [dims])

  const fit = useCallback(() => setView(fitView()), [fitView])
  useEffect(fit, [fit])

  /** Cambia el zoom manteniendo fijo el punto (cx, cy) de la pantalla. */
  const zoomAt = useCallback((next: number, cx?: number, cy?: number) => {
    setView((v) => {
      const el = stage.current
      if (!v || !el) return v
      const r = el.getBoundingClientRect()
      const px = cx === undefined ? r.width / 2 : cx - r.left
      const py = cy === undefined ? r.height / 2 : cy - r.top
      const scale = clamp(next, MIN_SCALE, MAX_SCALE)
      const k = scale / v.scale
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
    })
  }, [])

  // Rueda: listener no pasivo para poder evitar el scroll de la página.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))
      setView((v) => {
        if (!v) return v
        const r = el.getBoundingClientRect()
        const px = e.clientX - r.left
        const py = e.clientY - r.top
        const scale = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE)
        const k = scale / v.scale
        return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return e.stopPropagation(), onClose()
      if (e.key === '+' || e.key === '=') zoomAt((view?.scale ?? 1) * 1.25)
      else if (e.key === '-') zoomAt((view?.scale ?? 1) / 1.25)
      else if (e.key === '0') fit()
      else if (e.key === '1') zoomAt(1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, zoomAt, fit, view?.scale])

  useEffect(() => {
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [fit])

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !view) return
    drag.current = { sx: e.clientX, sy: e.clientY, x: view.x, y: view.y, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (!d.moved && Math.hypot(dx, dy) < 3) return
    if (!d.moved) setPanning(true)
    d.moved = true
    setView((v) => (v ? { ...v, x: d.x + dx, y: d.y + dy } : v))
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    setPanning(false)
    // Clic (sin arrastrar) fuera de la imagen: cerrar.
    if (d && !d.moved && view && dims) {
      const r = stage.current!.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const inside = x >= view.x && y >= view.y && x <= view.x + dims.w * view.scale && y <= view.y + dims.h * view.scale
      if (!inside) onClose()
    }
  }
  const onDoubleClick = (e: React.MouseEvent) => {
    const f = fitView()
    if (!view || !f) return
    if (Math.abs(view.scale - f.scale) < 0.01) zoomAt(Math.max(f.scale * 2.5, 1), e.clientX, e.clientY)
    else setView(f)
  }

  const pct = view ? Math.round(view.scale * 100) : 100

  return createPortal(
    <div className="lightbox" role="dialog" aria-label={zoom.name}>
      <div className="lightbox-bar">
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="strong small ellipsis">{zoom.name}</div>
          <div className="faint tiny">{[dims && `${dims.w} × ${dims.h}`, zoom.size].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="zoom-group" role="group" aria-label="Zoom">
          <button className="icon-btn sm" onClick={() => zoomAt((view?.scale ?? 1) / 1.25)} aria-label="Alejar" data-tip="Alejar (-)">
            <Minus size={15} />
          </button>
          <button className="zoom-value mono" onClick={() => zoomAt(1)} data-tip="Tamaño real (1)">{pct}%</button>
          <button className="icon-btn sm" onClick={() => zoomAt((view?.scale ?? 1) * 1.25)} aria-label="Acercar" data-tip="Acercar (+)">
            <Plus size={15} />
          </button>
        </div>
        <button className="btn sm" onClick={fit}>
          <Scan size={14} /> Ver completa
        </button>
        {zoom.onDownload ? (
          <button className="btn sm" onClick={zoom.onDownload}>
            <Download size={14} /> Descargar
          </button>
        ) : (
          <button className="btn sm" onClick={() => window.open(zoom.src, '_blank')}>
            <ExternalLink size={14} /> Abrir en el navegador
          </button>
        )}
        <button className="btn sm" onClick={onClose}>
          <X size={14} /> Cerrar
        </button>
      </div>
      <div
        ref={stage}
        className={`lightbox-stage ${panning ? 'panning' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => ((drag.current = null), setPanning(false))}
        onDoubleClick={onDoubleClick}
      >
        <img
          src={zoom.src}
          alt={zoom.name}
          draggable={false}
          onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={
            view && dims
              ? { width: dims.w, height: dims.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, opacity: 1 }
              : { opacity: 0 }
          }
        />
      </div>
      <div className="lightbox-hint faint tiny">Rueda para hacer zoom · arrastra para mover · doble clic para acercar o ver completa</div>
    </div>,
    document.body
  )
}
