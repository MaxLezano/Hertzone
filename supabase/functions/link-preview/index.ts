// Vista previa de links genéricos (Open Graph / Twitter Card / <title>).
// Sólo usuarios autenticados. Baja como máximo 512 KB del HTML, con tiempo límite,
// y no sigue redirecciones hacia direcciones privadas o locales.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', ...extra } })

export type Preview = {
  url: string
  siteName: string | null
  title: string | null
  description: string | null
  image: string | null
}

const MAX_BYTES = 512 * 1024
const TIMEOUT_MS = 6000
const MAX_REDIRECTS = 4

// ─── Bloqueo de direcciones internas ───────────────────────────────────────

function privateV4(ip: string): boolean {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = p
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  )
}

function privateV6(ip: string): boolean {
  const s = ip.toLowerCase().replace(/^\[|\]$/g, '')
  if (s === '::' || s === '::1') return true
  const v4 = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) return privateV4(v4[1])
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s)
}

const isIp = (h: string) => /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')

async function safeHost(host: string): Promise<boolean> {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false
  if (isIp(h)) return !(h.includes(':') ? privateV6(h) : privateV4(h))
  if (!h.includes('.')) return false
  try {
    const [a, aaaa] = await Promise.all([
      Deno.resolveDns(h, 'A').catch(() => [] as string[]),
      Deno.resolveDns(h, 'AAAA').catch(() => [] as string[])
    ])
    if (a.length + aaaa.length === 0) return false
    return !a.some(privateV4) && !aaaa.some(privateV6)
  } catch {
    return true // sin resolvedor disponible: ya se descartaron los nombres e IPs locales
  }
}

// ─── Lectura del HTML ─────────────────────────────────────────────────────

async function fetchHead(start: string): Promise<{ html: string; finalUrl: string } | null> {
  let url = start
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const u = new URL(url)
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
      if (!(await safeHost(u.hostname))) return null
      const res = await fetch(u, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          // Algunos sitios sólo devuelven etiquetas OG a rastreadores conocidos.
          'User-Agent': 'Mozilla/5.0 (compatible; HertzoneBot/1.0; +https://github.com/MaxLezano/Hertzone) facebookexternalhit/1.1',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'es-AR,es;q=0.9,en;q=0.6'
        }
      })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        await res.body?.cancel()
        if (!loc) return null
        url = new URL(loc, u).toString()
        continue
      }
      if (!res.ok || !res.body) return null
      const type = res.headers.get('content-type') ?? ''
      if (!/text\/html|application\/xhtml/i.test(type)) {
        await res.body.cancel()
        return null
      }
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      let ascii = ''
      while (size < MAX_BYTES) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        size += value.byteLength
        ascii += new TextDecoder('latin1').decode(value)
        if (/<\/head>|<body[\s>]/i.test(ascii)) break
      }
      await reader.cancel().catch(() => {})
      const bytes = new Uint8Array(size)
      let off = 0
      for (const c of chunks) bytes.set(c, off), (off += c.byteLength)
      const charset =
        type.match(/charset=([\w-]+)/i)?.[1] ??
        ascii.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
        'utf-8'
      let decoder: TextDecoder
      try {
        decoder = new TextDecoder(charset)
      } catch {
        decoder = new TextDecoder('utf-8')
      }
      return { html: decoder.decode(bytes), finalUrl: u.toString() }
    }
    return null
  } finally {
    clearTimeout(timer)
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&(\w+);/g, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim()

function parse(html: string, base: string): Preview {
  const end = html.search(/<\/head>/i)
  const head = end > 0 ? html.slice(0, end) : html
  const meta = new Map<string, string>()
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
    const key = attr('property') ?? attr('name')
    const content = attr('content')
    if (!key || !content) continue
    const k = (key[1] ?? key[2] ?? key[3]).toLowerCase()
    if (!meta.has(k)) meta.set(k, decode(content[1] ?? content[2] ?? content[3]))
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = meta.get(k)
      if (v) return v
    }
    return null
  }
  const clip = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

  let image = pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')
  if (image) {
    try {
      const u = new URL(image, base)
      if (u.protocol === 'http:') u.protocol = 'https:'
      image = u.protocol === 'https:' ? u.toString() : null
    } catch {
      image = null
    }
  }
  return {
    url: base,
    siteName: clip(pick('og:site_name', 'application-name') ?? new URL(base).hostname.replace(/^www\./, ''), 60),
    title: clip(pick('og:title', 'twitter:title') ?? (titleTag ? decode(titleTag) : null), 200),
    description: clip(pick('og:description', 'twitter:description', 'description'), 300),
    image
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'No autenticado' }, 401)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } }
  })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return json({ error: 'No autenticado' }, 401)

  const body = (await req.json().catch(() => null)) as { url?: string } | null
  let target: URL
  try {
    target = new URL(body?.url ?? '')
  } catch {
    return json({ error: 'Link inválido' }, 400)
  }
  if (target.protocol !== 'https:' || target.toString().length > 2048) return json({ error: 'Link inválido' }, 400)

  try {
    const page = await fetchHead(target.toString())
    if (!page) return json({ preview: null }, 200, { 'Cache-Control': 'private, max-age=600' })
    const preview = parse(page.html, page.finalUrl)
    if (!preview.title && !preview.description) return json({ preview: null }, 200, { 'Cache-Control': 'private, max-age=600' })
    return json({ preview: { ...preview, url: target.toString() } }, 200, { 'Cache-Control': 'private, max-age=3600' })
  } catch {
    return json({ preview: null })
  }
})
