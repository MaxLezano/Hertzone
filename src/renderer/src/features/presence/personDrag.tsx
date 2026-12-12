import { createContext, useContext, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Channel } from '@/features/channels/useChannels'

/**
 * Arrastrar a una persona (desde el panel de Gente) y soltarla en un canal de voz para moverla.
 * Sólo se puede arrastrar a quien uno puede moderar; el servidor vuelve a validarlo.
 */
type Dragged = { userId: string; name: string; fromChannelId: string }

let dragged: Dragged | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const personDrag = {
  start(d: Dragged, e: React.DragEvent) {
    dragged = d
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-hertzone-person', d.userId)
    // Diferido: cambiar el DOM en el mismo dragstart cancela el arrastre en Chromium.
    requestAnimationFrame(emit)
  },
  end() {
    dragged = null
    emit()
  }
}

export const useDraggedPerson = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => dragged
  )

type Move = (userId: string, name: string, channel: Channel) => void
const MoveContext = createContext<Move | null>(null)
export const PersonDropProvider = ({ move, children }: { move: Move; children: ReactNode }) => (
  <MoveContext.Provider value={move}>{children}</MoveContext.Provider>
)

/** Props para convertir un elemento en zona donde soltar personas sobre `channel`. */
export function usePersonDrop(channel: Channel | null) {
  const move = useContext(MoveContext)
  const d = useDraggedPerson()
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const active = !!d && !!move && !!channel && channel.type !== 'texto' && channel.id !== d.fromChannelId
  if (!active) {
    if (over) setOver(false)
    depth.current = 0
    return { active: false, over: false, props: {} }
  }
  return {
    active,
    over,
    props: {
      onDragEnter: (e: React.DragEvent) => {
        e.preventDefault()
        depth.current++
        setOver(true)
      },
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
      },
      onDragLeave: () => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault()
        depth.current = 0
        setOver(false)
        const who = dragged
        personDrag.end()
        if (who && channel) move!(who.userId, who.name, channel)
      }
    }
  }
}
