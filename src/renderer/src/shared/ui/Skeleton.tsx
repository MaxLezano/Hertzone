import type { CSSProperties, ReactNode } from 'react'
import { Emblem } from '@/brand/Emblem'

export function Skeleton({ w = '100%', h = 14, r, style }: { w?: number | string; h?: number | string; r?: number; style?: CSSProperties }) {
  return <span className="skeleton" style={{ display: 'block', width: w, height: h, borderRadius: r, ...style }} aria-hidden />
}

export function EmptyState({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty enter">
      <Emblem size={56} className="faint" />
      <h3>{title}</h3>
      {text && <p className="small">{text}</p>}
      {children && <div className="row" style={{ marginTop: 4 }}>{children}</div>}
    </div>
  )
}

/** Indicador de carga a pantalla parcial con el emblema sintonizando. */
export function Tuning({ label }: { label: string }) {
  return (
    <div className="center enter">
      <div className="stack" style={{ alignItems: 'center', gap: 14 }}>
        <Emblem size={64} mode="tuning" />
        <span className="mono faint">{label}</span>
      </div>
    </div>
  )
}
