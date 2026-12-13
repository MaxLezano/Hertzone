/**
 * Control mínimo del reproductor embebido de YouTube por postMessage (el mismo protocolo que usa
 * la IFrame API oficial). No se carga el script de YouTube: la CSP sólo permite scripts propios.
 */

export const PlayerState = { Unstarted: -1, Ended: 0, Playing: 1, Paused: 2, Buffering: 3, Cued: 5 } as const

export type PlayerInfo = { state: number; time: number; duration: number; error: number | null; ready: boolean }

export function embedUrl(videoId: string, start: number): string {
  const params = new URLSearchParams({
    enablejsapi: '1',
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    // Sin la barra de controles de YouTube: se maneja desde la app. El título y el logo los pone
    // YouTube y no se pueden quitar.
    controls: '0',
    disablekb: '1',
    fs: '0',
    iv_load_policy: '3',
    start: String(Math.floor(start))
  })
  if (location.origin.startsWith('http')) params.set('origin', location.origin)
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params}`
}

export class YouTubeBridge {
  info: PlayerInfo = { state: PlayerState.Unstarted, time: 0, duration: 0, error: null, ready: false }
  private handshake: ReturnType<typeof setInterval> | null = null
  private readonly onMessage: (e: MessageEvent) => void

  constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly onChange: (info: PlayerInfo) => void
  ) {
    this.onMessage = (e) => {
      if (e.source !== this.frame.contentWindow || typeof e.data !== 'string') return
      let msg: { event?: string; info?: unknown }
      try {
        msg = JSON.parse(e.data)
      } catch {
        return
      }
      const next = { ...this.info }
      if (msg.event === 'onReady') next.ready = true
      else if (msg.event === 'onError') next.error = typeof msg.info === 'number' ? msg.info : 1
      else if (msg.event === 'onStateChange' && typeof msg.info === 'number') next.state = msg.info
      else if ((msg.event === 'infoDelivery' || msg.event === 'initialDelivery') && msg.info && typeof msg.info === 'object') {
        const i = msg.info as { currentTime?: number; playerState?: number; duration?: number }
        next.ready = true
        if (typeof i.currentTime === 'number') next.time = i.currentTime
        if (typeof i.playerState === 'number') next.state = i.playerState
        if (typeof i.duration === 'number' && i.duration > 0) next.duration = i.duration
      } else return
      if (next.ready && this.handshake) {
        clearInterval(this.handshake)
        this.handshake = null
      }
      this.info = next
      this.onChange(next)
    }
    window.addEventListener('message', this.onMessage)
  }

  /** Se llama en cada carga del iframe: insiste hasta que el reproductor responde. */
  connect() {
    this.info = { ...this.info, ready: false, error: null }
    if (this.handshake) clearInterval(this.handshake)
    let tries = 0
    const send = () => {
      this.frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')
      if (++tries > 60 && this.handshake) clearInterval(this.handshake)
    }
    send()
    this.handshake = setInterval(send, 250)
  }

  command(func: string, ...args: unknown[]) {
    this.frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), '*')
  }

  load(videoId: string, start: number) {
    this.info = { ...this.info, error: null, duration: 0, time: start }
    this.command('loadVideoById', { videoId, startSeconds: Math.floor(start) })
  }

  destroy() {
    if (this.handshake) clearInterval(this.handshake)
    window.removeEventListener('message', this.onMessage)
  }
}
