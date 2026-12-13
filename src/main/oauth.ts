import { createServer, type Server } from 'node:http'

// Debe estar en Supabase > Authentication > URL Configuration > Redirect URLs
const PORT = 47821
export const OAUTH_REDIRECT_URL = `http://127.0.0.1:${PORT}/callback`
const TIMEOUT_MS = 5 * 60 * 1000

type Pending = { server: Server; reject: (e: Error) => void }
let pending: Pending | null = null

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const page = (title: string, msg: string): string =>
  `<!doctype html><meta charset="utf-8"><title>Hertzone</title>
<body style="font-family:system-ui,sans-serif;background:#0C0B0A;color:#F4EFE8;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px"><h1 style="margin:0 0 8px">${escapeHtml(title)}</h1>
<p style="color:#B9B1A7">${escapeHtml(msg)}</p></div></body>`

/**
 * Levanta un servidor local de un solo uso que recibe el ?code= del flujo PKCE.
 * `ready` resuelve cuando el puerto está escuchando (antes de abrir el navegador).
 */
export function startOAuthCallbackServer(): { ready: Promise<void>; code: Promise<string> } {
  pending?.server.close()
  pending?.reject(new Error('Se inició otro login'))
  pending = null

  let resolveReady!: () => void
  let rejectReady!: (e: Error) => void
  const ready = new Promise<void>((res, rej) => ((resolveReady = res), (rejectReady = rej)))

  const code = new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', OAUTH_REDIRECT_URL)
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const value = url.searchParams.get('code')
      const error = url.searchParams.get('error_description') ?? url.searchParams.get('error')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" })
      res.end(
        value
          ? page('Listo', 'Ya puedes cerrar esta pestaña y volver a Hertzone.')
          : page('No se pudo iniciar sesión', error ?? 'Falta el código de autorización.')
      )
      finish(value ? null : new Error(error ?? 'Login cancelado'), value)
    })

    const timer = setTimeout(() => finish(new Error('Tiempo de login agotado')), TIMEOUT_MS)
    const finish = (err: Error | null, value?: string | null): void => {
      clearTimeout(timer)
      server.close()
      if (pending?.server === server) pending = null
      if (err || !value) reject(err ?? new Error('Sin código'))
      else resolve(value)
    }

    server.on('error', (e: NodeJS.ErrnoException) => {
      const err =
        e.code === 'EADDRINUSE'
          ? new Error(`El puerto ${PORT} está ocupado por otro programa. Ciérralo e inténtalo de nuevo.`)
          : e
      rejectReady(err)
      finish(err)
    })
    server.listen(PORT, '127.0.0.1', () => resolveReady())
    pending = { server, reject: (e) => finish(e) }
  })

  code.catch(() => undefined)
  return { ready, code }
}
