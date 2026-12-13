import { Modal } from '@/shared/ui/Modal'
import { InviteSection } from './stationSections'
import type { Server } from './serverApi'

/** Invitar a la estación sin pasar por Ajustes. */
export function InviteDialog({ server, canInvite, onClose }: { server: Server; canInvite: boolean; onClose: () => void }) {
  return (
    <Modal title={`Invitar a ${server.name}`} subtitle="Tus amigos, por Gmail o con el link de la estación." onClose={onClose} wide>
      <div className="invite-dialog">
        <InviteSection server={server} isOwner={canInvite} />
      </div>
    </Modal>
  )
}
