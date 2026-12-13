import { Check, CircleHelp, Eye, Flame, Heart, Laugh, SmilePlus, ThumbsUp, type LucideIcon } from 'lucide-react'
import { Menu } from '@/shared/ui/Menu'
import type { Reaction, ReactionKind } from './messagesApi'

/** Conjunto fijo de reacciones (iconos propios, sin emojis). El orden es el del menú. */
export const REACTIONS: { kind: ReactionKind; label: string; Icon: LucideIcon }[] = [
  { kind: 'mas_uno', label: 'De acuerdo', Icon: ThumbsUp },
  { kind: 'corazon', label: 'Me encanta', Icon: Heart },
  { kind: 'risa', label: 'Me hizo reír', Icon: Laugh },
  { kind: 'fuego', label: 'Tremendo', Icon: Flame },
  { kind: 'listo', label: 'Hecho', Icon: Check },
  { kind: 'visto', label: 'Visto', Icon: Eye },
  { kind: 'duda', label: 'Tengo una duda', Icon: CircleHelp }
]
const META = Object.fromEntries(REACTIONS.map((r) => [r.kind, r])) as Record<ReactionKind, (typeof REACTIONS)[number]>

type Toggle = (kind: ReactionKind, on: boolean) => void

/** Botón "Reaccionar" de la barra de acciones del mensaje. */
export function ReactionPicker({ reactions, meId, onToggle, up }: { reactions: Reaction[]; meId: string; onToggle: Toggle; up: boolean }) {
  return (
    <Menu
      placement={up ? 'up' : 'down'}
      trigger={({ open, toggle }) => (
        <button className="btn ghost sm" onClick={toggle} aria-expanded={open} aria-haspopup="menu">
          <SmilePlus size={13} /> Reaccionar
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="menu-title label">Reaccionar</div>
          {REACTIONS.map(({ kind, label, Icon }) => {
            const on = reactions.some((r) => r.kind === kind && r.user_id === meId)
            return (
              <button
                key={kind}
                role="menuitem"
                className={`menu-item react-item react-${kind} ${on ? 'checked' : ''}`}
                onClick={() => {
                  close()
                  onToggle(kind, !on)
                }}
              >
                <Icon size={15} /> {label}
                {on && <span className="check tiny">Quitar</span>}
              </button>
            )
          })}
        </>
      )}
    </Menu>
  )
}

/** Reacciones debajo del mensaje: una pastilla por tipo con el total; clic para sumarse o salirse. */
export function ReactionBar({ reactions, meId, nameOf, onToggle }: { reactions: Reaction[]; meId: string; nameOf: (id: string) => string; onToggle: Toggle }) {
  if (!reactions.length) return null
  const groups = REACTIONS.map((r) => ({ ...r, who: reactions.filter((x) => x.kind === r.kind).map((x) => x.user_id) })).filter((g) => g.who.length)
  return (
    <div className="reactions">
      {groups.map(({ kind, label, Icon, who }) => {
        const on = who.includes(meId)
        const names = who.map((id) => (id === meId ? 'Vos' : nameOf(id)))
        const tip = `${META[kind].label}: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` y ${names.length - 8} más` : ''}`
        return (
          <button
            key={kind}
            className={`reaction react-${kind} ${on ? 'on' : ''}`}
            aria-pressed={on}
            aria-label={`${label}, ${who.length}. ${on ? 'Quitar la tuya' : 'Sumarte'}`}
            data-tip={tip}
            onClick={() => onToggle(kind, !on)}
          >
            <Icon size={13} />
            <span className="mono">{who.length}</span>
          </button>
        )
      })}
    </div>
  )
}
