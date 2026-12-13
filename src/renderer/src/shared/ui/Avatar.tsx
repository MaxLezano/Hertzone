import { useState } from 'react'
const PALETTE = [
  ['#FF8A2A', '#FF5A3C'],
  ['#2EC4B6', '#1B8F9E'],
  ['#B18CFF', '#7656F0'],
  ['#FF5E7E', '#D9366A'],
  ['#4EA8FF', '#2F6FE0'],
  ['#A3E635', '#4DAA2B'],
  ['#FFC15A', '#F08A24']
]

export function hashGradient(seed: string): string {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0
  const [a, b] = PALETTE[Math.abs(h) % PALETTE.length]
  return `linear-gradient(135deg, ${a}, ${b})`
}

export const initials = (name: string, max = 2) =>
  name
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, max)
    .toUpperCase()

type Props = {
  name: string
  url?: string | null
  size?: number
  speaking?: boolean
  online?: boolean
  className?: string
}

export function Avatar({ name, url, size = 32, speaking, online, className = '' }: Props) {
  return (
    <span
      className={`avatar ${speaking ? 'speaking' : ''} ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.38, background: url ? undefined : hashGradient(name) }}
      aria-hidden
    >
      {url ? <img src={url} alt="" referrerPolicy="no-referrer" /> : initials(name)}
      {online && <span className="status" />}
    </span>
  )
}

/** Marca cuadrada de una estación: su imagen o la inicial sobre su color. */
export function StationMark({ id, name, size = 24, icon }: { id: string; name: string; size?: number; icon?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = !!icon && failed !== icon
  return (
    <span
      className={`station-mark ${showImage ? 'has-image' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.45, background: showImage ? undefined : hashGradient(id) }}
      aria-hidden
    >
      {showImage ? <img src={icon} alt="" draggable={false} onError={() => setFailed(icon)} /> : initials(name, 1)}
    </span>
  )
}
