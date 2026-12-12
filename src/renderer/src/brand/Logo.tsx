import { Emblem, type EmblemMode } from './Emblem'

type Props = { size?: number; mode?: EmblemMode; className?: string }

/** Isotipo de Hertzone (el dial). */
export function Logo({ size = 32, mode = 'static', className }: Props) {
  return <Emblem size={size} mode={mode} className={className} />
}

/** "hertzone" en minúsculas con la z en el color de acento. */
export function Wordmark() {
  return (
    <span className="wordmark">
      hert<span className="wordmark-accent">z</span>one
    </span>
  )
}
