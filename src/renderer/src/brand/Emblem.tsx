import { useId, type CSSProperties } from 'react'

export type EmblemMode = 'static' | 'idle' | 'live' | 'tuning'

type Props = { size?: number; mode?: EmblemMode; className?: string; title?: string }

const AMPLITUDE: Record<EmblemMode, number> = { static: 7, idle: 6, live: 10, tuning: 4 }

/** Onda con semiperiodo 10 (periodo 20) desde x=-20 hasta x=104, para un loop sin costuras. */
function wavePath(a: number): string {
  let d = `M-20 32 q5 ${-a} 10 0`
  for (let x = -10; x < 104; x += 10) d += ' t10 0'
  return d
}

const TICKS = Array.from({ length: 24 }, (_, i) => {
  const angle = (i * 15 * Math.PI) / 180
  const major = i % 6 === 0
  const [r1, r2] = major ? [29, 31.5] : [29.5, 31]
  return {
    x1: 32 + r1 * Math.cos(angle),
    y1: 32 + r1 * Math.sin(angle),
    x2: 32 + r2 * Math.cos(angle),
    y2: 32 + r2 * Math.sin(angle),
    major
  }
})

/** Emblema de Hertzone: un dial con una onda viva dentro. */
export function Emblem({ size = 40, mode = 'static', className = '', title = 'Hertzone' }: Props) {
  const clipId = useId()
  const a = AMPLITUDE[mode]
  // La onda son arcos parabólicos de alto a/2. En x=32, con la onda quieta, cae al 20 % de un
  // arco hacia abajo: 2a·0,2·0,8 = 0,32a. El punto descansa ahí y, animado, recorre los arcos.
  const vars = { '--emblem-h': `${a / 2}px`, '--emblem-rest': `${0.32 * a}px` } as CSSProperties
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
          <circle cx="32" cy="32" r="21" />
        </clipPath>
      </defs>
      <g className="emblem-ticks">
        {TICKS.map((t, i) => (
          <line
            key={i}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke="currentColor"
            strokeWidth={1.25}
            strokeLinecap="round"
            opacity={t.major ? 1 : 0.35}
          />
        ))}
      </g>
      <circle className="emblem-ring" cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <g clipPath={`url(#${clipId})`}>
        <path className="emblem-wave" d={wavePath(a)} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      </g>
      <circle className="emblem-dot" cx="32" cy="32" r="2.5" fill="var(--signal)" />
    </svg>
  )
}
