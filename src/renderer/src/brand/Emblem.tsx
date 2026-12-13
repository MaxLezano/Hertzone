import { useId, type CSSProperties } from 'react'

export type EmblemMode = 'static' | 'idle' | 'live' | 'tuning'

type Props = { size?: number; mode?: EmblemMode; className?: string; title?: string }

/**
 * Isotipo de Hertzone: una H cuyo travesaño es una onda.
 * La H es la marca, la onda es la frecuencia (hertz), el espacio entre los trazos es la zona
 * donde está el grupo y el punto que viaja por la onda es cada persona conectada.
 */

/** Periodo de la onda en unidades del viewBox (también es lo que se desplaza en un ciclo). */
export const EMBLEM_PERIOD = 22
const AMPLITUDE: Record<EmblemMode, number> = { static: 12, idle: 11, live: 14, tuning: 8 }
const LEFT = 15
const RIGHT = 49

/** Onda de arcos parabólicos (q + t) con una cresta justo en x=32: en reposo el punto descansa arriba y la H queda simétrica. */
function wavePath(a: number): string {
  const half = EMBLEM_PERIOD / 2
  const start = 32 - half / 2 - 2 * EMBLEM_PERIOD
  let d = `M${start} 32 q${half / 2} ${-a} ${half} 0`
  for (let x = start + half; x < 64 + EMBLEM_PERIOD; x += half) d += ` t${half} 0`
  return d
}

export function Emblem({ size = 40, mode = 'static', className = '', title = 'Hertzone' }: Props) {
  const clipId = useId()
  const a = AMPLITUDE[mode]
  // Los arcos tienen alto a/2: es lo que sube y baja el punto.
  const vars = { '--emblem-h': `${a / 2}px` } as CSSProperties
  return (
    <svg
      className={`emblem emblem-${mode} ${className}`}
      style={vars}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={LEFT} y="0" width={RIGHT - LEFT} height="64" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path className="emblem-wave" d={wavePath(a)} fill="none" stroke="var(--accent)" strokeWidth="5.5" strokeLinecap="round" />
      </g>
      <line className="emblem-stem" x1={LEFT} y1="13" x2={LEFT} y2="51" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
      <line className="emblem-stem emblem-stem-b" x1={RIGHT} y1="13" x2={RIGHT} y2="51" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
      <circle className="emblem-dot" cx="32" cy="32" r="3.6" fill="currentColor" />
    </svg>
  )
}
