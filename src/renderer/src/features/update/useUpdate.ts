import { useEffect, useState } from 'react'
import type { UpdateState } from '../../../../preload'

export type { UpdateState }

/** Estado de la autoactualización (sólo activa en la versión instalada). */
export function useUpdate(): { state: UpdateState; version: string | null } {
  const [state, setState] = useState<UpdateState>({ status: 'disabled' })
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void window.hertzone.update.getState().then((s) => alive && setState(s))
    void window.hertzone.update.version().then((v) => alive && setVersion(v))
    const off = window.hertzone.update.onState(setState)
    return () => {
      alive = false
      off()
    }
  }, [])

  return { state, version }
}
