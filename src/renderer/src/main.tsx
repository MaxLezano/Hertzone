import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import './styles/theme.css'
import './styles/base.css'
import './styles/components.css'
import './styles/layout.css'
import './styles/voice.css'
import './styles/settings.css'
import './styles/text.css'
import { applySettingsToDocument, settingsStore } from './features/settings/settingsStore'
import { App } from './App'

// Aplicar el tema antes del primer render para evitar parpadeos.
applySettingsToDocument(settingsStore.get())

// Un archivo soltado fuera de una zona que lo acepte (el chat) haría navegar la ventana hacia él.
// Las zonas propias marcan el evento antes (React escucha en la raíz), así que sólo frenamos el resto.
window.addEventListener('dragover', (e) => {
  if (e.defaultPrevented) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'
})
window.addEventListener('drop', (e) => e.preventDefault())

// Sin StrictMode: el doble montaje de desarrollo rompe la reutilización de canales de Realtime.
createRoot(document.getElementById('root')!).render(<App />)
