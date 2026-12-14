import { useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import { useFeedback } from '@/shared/ui/feedback'
import { useUpdate } from './useUpdate'

/** Aparece en la barra superior sólo cuando hay una versión nueva descargada. */
export function UpdateButton({ inCall }: { inCall: boolean }) {
  const { state } = useUpdate()
  const { confirm } = useFeedback()
  const [installing, setInstalling] = useState(false)

  if (state.status !== 'ready') return null

  const install = async () => {
    if (inCall) {
      const ok = await confirm({
        title: 'Actualizar ahora',
        message: `Hertzone se va a cerrar para instalar la versión ${state.version} y vas a salir de la llamada. Se vuelve a abrir sola en unos segundos.`,
        confirmLabel: 'Actualizar y reiniciar'
      })
      if (!ok) return
    }
    setInstalling(true)
    await window.hertzone.update.install()
  }

  return (
    <button
      className="btn outline update-btn"
      onClick={() => void install()}
      disabled={installing}
      data-tip={installing ? undefined : `Versión ${state.version} lista: reinicia e instala. También se instala sola al cerrar Hertzone.`}
    >
      {installing ? <span className="spinner" /> : <ArrowDownToLine size={15} />}
      {installing ? 'Reiniciando…' : 'Actualizar'}
    </button>
  )
}
