import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** Pila de capas abiertas: Escape sólo cierra la de arriba. */
const layers: symbol[] = []

export function useLayer(onClose: () => void) {
  const id = useRef(Symbol('layer')).current
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    layers.push(id)
    const previouslyFocused = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || layers[layers.length - 1] !== id) return
      e.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      layers.splice(layers.indexOf(id), 1)
      previouslyFocused?.focus?.()
    }
  }, [id])
}

/** Mantiene el foco del teclado dentro del contenedor (Tab / Shift+Tab). */
export function trapFocus(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return
  const items = e.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), select, textarea, [tabindex]:not([tabindex="-1"])'
  )
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

type Props = {
  title: string
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}

export function Modal({ title, subtitle, onClose, children, footer, wide }: Props) {
  useLayer(onClose)
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={trapFocus}>
        <div className="modal-head">
          <div className="grow">
            <h2>{title}</h2>
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          <button className="btn ghost sm" onClick={onClose} aria-label="Cerrar">
            <X size={15} /> Cerrar
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}
