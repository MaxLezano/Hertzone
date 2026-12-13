import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Tip = { text: string; x: number; y: number; place: 'top' | 'bottom' }

const EDGE = 8

/**
 * Tooltip global: cualquier elemento con data-tip muestra su texto en una capa fija
 * sobre todo lo demás, así nunca lo recorta un contenedor con scroll.
 * Se mide antes de mostrarse y se corre para que entre entero en la ventana
 * (cerca de un borde no se angosta ni parte el texto en muchas líneas).
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let current: HTMLElement | null = null

    const show = (el: HTMLElement) => {
      const text = el.dataset.tip
      if (!text) return
      const r = el.getBoundingClientRect()
      const place = r.top < 48 ? 'bottom' : 'top'
      setLeft(null)
      setTip({ text, x: r.left + r.width / 2, y: place === 'top' ? r.top - 8 : r.bottom + 8, place })
    }
    const over = (e: Event) => {
      const el = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tip]') ?? null
      if (el === current) return
      current = el
      clearTimeout(timer)
      setTip(null)
      if (el) timer = setTimeout(() => show(el), e.type === 'focusin' ? 0 : 400)
    }
    const hide = () => {
      clearTimeout(timer)
      current = null
      setTip(null)
    }

    document.addEventListener('mouseover', over)
    document.addEventListener('focusin', over)
    document.addEventListener('focusout', hide)
    document.addEventListener('mousedown', hide)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', over)
      document.removeEventListener('focusin', over)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('mousedown', hide)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (!tip || !ref.current) return
    const w = ref.current.offsetWidth
    setLeft(Math.min(Math.max(tip.x - w / 2, EDGE), window.innerWidth - EDGE - w))
  }, [tip])

  if (!tip) return null
  return createPortal(
    <div
      ref={ref}
      className="tooltip"
      role="tooltip"
      style={{
        left: left ?? 0,
        top: tip.y,
        transform: tip.place === 'top' ? 'translateY(-100%)' : undefined,
        visibility: left === null ? 'hidden' : undefined
      }}
    >
      {tip.text}
    </div>,
    document.body
  )
}
