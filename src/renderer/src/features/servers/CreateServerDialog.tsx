import { useState } from 'react'
import { Lock } from 'lucide-react'
import { Modal } from '@/shared/ui/Modal'
import { errorMessage } from '@/shared/errors'
import { StationMark } from '@/shared/ui/Avatar'
import { serverApi } from './serverApi'

type Props = { onClose: () => void; onCreated: (serverId: string) => void }

export function CreateServerDialog({ onClose, onCreated }: Props) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      onCreated(await serverApi.create(name))
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Crear una estación"
      subtitle="Un espacio para tu grupo, con sus propios canales de voz."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" form="create-station" disabled={busy || !name.trim()}>
            {busy && <span className="spinner" />} Crear estación
          </button>
        </>
      }
    >
      <form id="create-station" className="stack" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <div className="row" style={{ gap: 14 }}>
          <StationMark id={name || 'nueva'} name={name || '?'} size={44} />
          <label className="field grow">
            <span className="label">Nombre</span>
            <input className="input" autoFocus value={name} maxLength={50} placeholder="Ej.: Los de siempre" onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
        <p className="row faint small"><Lock size={14} /> Empieza privada: sólo entra quien tú invites.</p>
        {error && <p className="error-text">{error}</p>}
      </form>
    </Modal>
  )
}
