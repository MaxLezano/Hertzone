import { useState } from 'react'
import { Modal } from '@/shared/ui/Modal'
import { StationMark } from '@/shared/ui/Avatar'
import { EmptyState, Skeleton } from '@/shared/ui/Skeleton'
import { errorMessage } from '@/shared/errors'
import type { Invitation } from './useInvitations'

type Props = {
  invitations: Invitation[]
  loaded: boolean
  onRespond: (id: string, accept: boolean) => Promise<void>
  onClose: () => void
}

export function InvitationsDialog({ invitations, loaded, onRespond, onClose }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<{ id: string; accept: boolean } | null>(null)

  const respond = async (id: string, accept: boolean) => {
    setBusy({ id, accept })
    setError(null)
    try {
      await onRespond(id, accept)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal title="Invitaciones" subtitle="Estaciones a las que te invitaron." onClose={onClose}>
      {!loaded ? (
        <div className="stack" style={{ gap: 8 }}>
          {[0, 1].map((i) => <Skeleton key={i} h={60} r={10} />)}
        </div>
      ) : invitations.length === 0 ? (
        <EmptyState title="Sin invitaciones" text="Cuando alguien te invite a su estación, aparece acá." />
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {invitations.map((inv, i) => (
            <div key={inv.id} className="invite-item" style={{ animationDelay: `${i * 40}ms` }}>
              <StationMark id={inv.server_id} name={inv.server_name} size={40} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis">{inv.server_name}</div>
                <div className="faint small ellipsis">Te invitó {inv.invited_by_name ?? 'alguien'}</div>
              </div>
              <button className="btn ghost sm" disabled={!!busy} onClick={() => void respond(inv.id, false)}>
                {busy?.id === inv.id && !busy.accept && <span className="spinner" />} Rechazar
              </button>
              <button className="btn primary sm" disabled={!!busy} onClick={() => void respond(inv.id, true)}>
                {busy?.id === inv.id && busy.accept && <span className="spinner" />} Aceptar
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p className="error-text" style={{ marginTop: 12 }}>{error}</p>}
    </Modal>
  )
}
