import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { Modal } from '@/shared/ui/Modal'
import { errorMessage } from '@/shared/errors'
import { StationMark } from '@/shared/ui/Avatar'
import { serverApi, type ServerPreview } from './serverApi'

type Props = { initialLink?: string; onClose: () => void; onJoined: (serverId: string) => void }

export function JoinServerDialog({ initialLink = '', onClose, onJoined }: Props) {
  const [link, setLink] = useState(initialLink)
  const [preview, setPreview] = useState<ServerPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const lookup = async (value: string) => {
    setBusy(true)
    setError(null)
    setPreview(null)
    try {
      const p = await serverApi.preview(value)
      if (!p) setError('Link inválido o la estación es privada (necesitas una invitación).')
      setPreview(p)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (initialLink) void lookup(initialLink)
  }, [initialLink])

  const join = async () => {
    if (!preview) return
    if (preview.already_member) return onJoined(preview.server_id)
    setBusy(true)
    setError(null)
    try {
      onJoined(await serverApi.joinByCode(link))
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Unirme con un link"
      subtitle="Pega un link público (hertzone://join/…) o su código."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" form="join-station" disabled={busy || !link.trim()}>
            {busy && <span className="spinner" />}
            {preview ? (preview.already_member ? 'Abrir estación' : 'Unirme') : 'Buscar'}
          </button>
        </>
      }
    >
      <form id="join-station" className="stack" onSubmit={(e) => (e.preventDefault(), void (preview ? join() : lookup(link)))}>
        <input
          className="input mono"
          autoFocus
          value={link}
          placeholder="hertzone://join/abc123"
          onChange={(e) => (setLink(e.target.value), setPreview(null))}
        />
        {preview && (
          <div className="preview-card">
            <StationMark id={preview.server_id} name={preview.name} size={40} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="strong ellipsis">{preview.name}</div>
              <div className="faint small row" style={{ gap: 4 }}>
                <Users size={13} /> {preview.member_count} miembro{preview.member_count === 1 ? '' : 's'}
              </div>
            </div>
            {preview.already_member && <span className="chip accent">Ya eres miembro</span>}
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
      </form>
    </Modal>
  )
}
