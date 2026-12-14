import { useEffect } from 'react'
import { LoginScreen } from '@/features/auth/LoginScreen'
import { useSession } from '@/features/auth/useSession'
import { applySettingsToDocument, useSettings } from '@/features/settings/settingsStore'
import { VoiceProvider } from '@/features/voice/VoiceSession'
import { FeedbackProvider, useFeedback } from '@/shared/ui/feedback'
import { Shell } from '@/shell/Shell'
import { WindowControls } from '@/shell/WindowControls'
import { Tuning } from '@/shared/ui/Skeleton'
import { TooltipLayer } from '@/shared/ui/Tooltip'

export function App() {
  const settings = useSettings()
  useEffect(() => applySettingsToDocument(settings), [settings])
  useEffect(() => void window.hertzone.window.setCloseToTray(settings.closeToTray), [settings.closeToTray])

  return (
    <FeedbackProvider>
      <Root />
      <TooltipLayer />
    </FeedbackProvider>
  )
}

function Root() {
  const { session, loading } = useSession()
  const { toast } = useFeedback()
  if (loading) {
    return (
      <>
        <div className="login-titlebar"><WindowControls /></div>
        <Tuning label="Abriendo Hertzone" />
      </>
    )
  }
  if (!session) return <LoginScreen />
  return (
    <VoiceProvider onError={(m) => toast(m, 'error')} onNotice={(m) => toast(m, 'info')}>
      <Shell session={session} />
    </VoiceProvider>
  )
}
