// Sitio de descarga de Hertzone: logo animado, cuadro de capas 3D, construcción con el scroll y versiones de GitHub.
const REPO = 'MaxLezano/Hertzone'
const RELEASES_PAGE = `https://github.com/${REPO}/releases`
const SVG_NS = 'http://www.w3.org/2000/svg'
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const finePointer = window.matchMedia('(pointer: fine)').matches
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// ─── Emblema: H con travesaño de onda (misma geometría que src/renderer/src/brand/Emblem.tsx) ───
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

const PERIOD = 22
function drawEmblem(svg, index) {
  const size = Number(svg.dataset.size || 40)
  const mode = svg.dataset.mode || 'static'
  const a = mode === 'idle' ? 11 : 12
  svg.setAttribute('viewBox', '0 0 64 64')
  svg.setAttribute('width', size)
  svg.setAttribute('height', size)
  svg.classList.add(`emblem-${mode}`)
  svg.style.setProperty('--emblem-h', `${a / 2}px`)

  const clipId = `emblem-clip-${index}`
  const defs = svgEl('defs', {})
  const clip = svgEl('clipPath', { id: clipId })
  clip.append(svgEl('rect', { x: 15, y: 0, width: 34, height: 64 }))
  defs.append(clip)
  svg.append(defs)

  const half = PERIOD / 2
  const start = 32 - half / 2 - 2 * PERIOD
  let d = `M${start} 32 q${half / 2} ${-a} ${half} 0`
  for (let x = start + half; x < 64 + PERIOD; x += half) d += ` t${half} 0`
  const g = svgEl('g', { 'clip-path': `url(#${clipId})` })
  g.append(svgEl('path', { class: 'emblem-wave', d, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 5.5, 'stroke-linecap': 'round' }))
  svg.append(g)
  for (const x of [15, 49]) {
    svg.append(svgEl('line', { x1: x, y1: 13, x2: x, y2: 51, stroke: 'currentColor', 'stroke-width': 7, 'stroke-linecap': 'round' }))
  }
  svg.append(svgEl('circle', { class: 'emblem-dot', cx: 32, cy: 32, r: 3.6, fill: 'currentColor' }))
}
document.querySelectorAll('[data-emblem]').forEach(drawEmblem)

// ─── Título palabra por palabra ───
document.querySelectorAll('[data-split]').forEach((el) => {
  const words = el.textContent.trim().split(/\s+/)
  el.setAttribute('aria-label', el.textContent.trim())
  el.replaceChildren(...words.flatMap((w, i) => {
    const span = document.createElement('span')
    span.className = 'w'
    span.setAttribute('aria-hidden', 'true')
    span.style.setProperty('--i', i)
    span.textContent = w
    return i < words.length - 1 ? [span, ' '] : [span]
  }))
})

// ─── Formas de onda periódicas (se desplazan media vista sin costuras) ───
/** Banda rellena desde una onda hasta abajo. width = 2 periodos de la vista para el desplazamiento. */
function bandPath({ w, h, y, amp, period, phase = 0, harmonic = 0 }) {
  let d = `M0 ${h} L0 ${y}`
  for (let x = 0; x <= w; x += 8) {
    const t = (x / period) * Math.PI * 2 + phase
    const yy = y + Math.sin(t) * amp + Math.sin(t * 2 + phase * 1.7) * amp * harmonic
    d += ` L${x} ${yy.toFixed(1)}`
  }
  return `${d} L${w} ${h} Z`
}
// Bandas del cuadro: las del fondo más altas, las del frente más bajas (como papel cortado en capas).
document.querySelectorAll('[data-band]').forEach((p) => {
  const i = Number(p.dataset.band)
  p.setAttribute('d', bandPath({ w: 800, h: 500, y: 150 + i * 52, amp: 26 - i * 2, period: 400 / (1 + (i % 2)), phase: i * 1.3, harmonic: 0.25 }))
})
document.querySelectorAll('[data-stratum]').forEach((p) => {
  const i = Number(p.dataset.stratum)
  p.setAttribute('d', bandPath({ w: 1600, h: 300, y: 90 + (i % 2) * 70, amp: 34 - (i % 2) * 10, period: 800 / (1 + (i % 2)), phase: i, harmonic: 0.2 }))
})

// ─── Cuadro de capas: se arma al cargar, sigue al mouse y se abre al bajar ───
const depth = document.querySelector('[data-tilt]')
const stage = depth?.querySelector('.depth-stage')
const hero = document.querySelector('.hero')
let tiltTarget = { x: 0, y: 0 }
let tilt = { x: 0, y: 0 }
let pointerInHero = false
if (stage) {
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('built')))
  if (!reduceMotion) {
    hero.addEventListener('pointermove', (e) => {
      if (!finePointer) return
      const r = depth.getBoundingClientRect()
      pointerInHero = true
      tiltTarget = { x: clamp((e.clientX - (r.left + r.width / 2)) / r.width, -1, 1), y: clamp((e.clientY - (r.top + r.height / 2)) / r.height, -1, 1) }
    })
    hero.addEventListener('pointerleave', () => (pointerInHero = false))
    const loop = (t) => {
      // Sin mouse, se balancea apenas solo para que se note la profundidad.
      const target = pointerInHero ? tiltTarget : { x: Math.sin(t / 2600) * 0.45, y: Math.cos(t / 3400) * 0.3 }
      tilt.x += (target.x - tilt.x) * 0.06
      tilt.y += (target.y - tilt.y) * 0.06
      stage.style.setProperty('--ry', `${(tilt.x * 12).toFixed(2)}deg`)
      stage.style.setProperty('--rx', `${(-tilt.y * 8 + 4).toFixed(2)}deg`)
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }
}

// ─── Scroll: progreso, barra superior, parallax, construcción de bloques y línea de los pasos ───
const topBar = document.querySelector('[data-top]')
const steps = document.querySelector('[data-steps]')
const parallax = [...document.querySelectorAll('[data-parallax]')]
let builders = [...document.querySelectorAll('[data-build]')]
let ticking = false

function onScroll() {
  ticking = false
  const vh = innerHeight
  const max = document.documentElement.scrollHeight - vh
  document.documentElement.style.setProperty('--scroll', max > 0 ? (scrollY / max).toFixed(4) : '0')
  topBar.classList.toggle('scrolled', scrollY > 8)

  if (reduceMotion) return

  // Capas de la portada: al bajar se separan (más profundidad) y se desplazan a distinta velocidad.
  if (depth) {
    const k = clamp(scrollY / vh, 0, 1.2)
    depth.style.setProperty('--spread', (1 + k * 0.9).toFixed(3))
    depth.style.setProperty('--lift', `${(-k * 1.4).toFixed(2)}rem`)
  }
  for (const el of parallax) {
    const f = Number(el.dataset.parallax)
    const host = el.closest('section') ?? document.body
    const r = host.getBoundingClientRect()
    el.style.transform = `translate3d(0, ${(-(r.top) * f).toFixed(1)}px, 0)`
  }

  // Cada bloque se arma mientras entra: de inclinado y al fondo a su lugar.
  for (const el of builders) {
    const r = el.getBoundingClientRect()
    const p = clamp((vh - r.top) / (vh * 0.42), 0, 1)
    el.style.setProperty('--p', p.toFixed(3))
    if (p > 0.6 && !el.classList.contains('is-in')) {
      el.classList.add('is-in')
      el.dispatchEvent(new CustomEvent('reveal'))
    }
  }

  if (steps) {
    const r = steps.getBoundingClientRect()
    const p = clamp((vh * 0.85 - r.top) / (r.height + vh * 0.3), 0, 1)
    steps.style.setProperty('--steps', p.toFixed(3))
  }
}
function requestScroll() {
  if (!ticking) { ticking = true; requestAnimationFrame(onScroll) }
}
addEventListener('scroll', requestScroll, { passive: true })
addEventListener('resize', requestScroll)
function registerBuilders(root) {
  const fresh = [...root.querySelectorAll('[data-build]')]
  if (reduceMotion) fresh.forEach((el) => el.classList.add('is-in'))
  builders = [...new Set([...builders, ...fresh])]
  requestScroll()
}
registerBuilders(document)
onScroll()
if (reduceMotion) {
  document.querySelectorAll('[data-build]').forEach((el) => el.classList.add('is-in'))
  if (steps) steps.style.setProperty('--steps', 1)
}

const navLinks = [...document.querySelectorAll('[data-nav]')]
const navIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) navLinks.forEach((a) => a.classList.toggle('current', a.getAttribute('href') === `#${e.target.id}`))
  }
}, { rootMargin: '-45% 0px -50% 0px' })
document.querySelectorAll('main section[id]').forEach((s) => navIO.observe(s))

// ─── Tarjetas: se inclinan hacia el mouse y sus capas internas salen en relieve ───
if (!reduceMotion && finePointer) {
  let active = null
  document.addEventListener('pointermove', (ev) => {
    const card = ev.target.closest?.('[data-card]')
    if (active && active !== card) {
      active.classList.remove('tilting')
      active.style.setProperty('--tx', '0deg')
      active.style.setProperty('--ty', '0deg')
      active = null
    }
    if (!card || !card.classList.contains('is-in')) return
    active = card
    const r = card.getBoundingClientRect()
    const x = (ev.clientX - r.left) / r.width
    const y = (ev.clientY - r.top) / r.height
    card.classList.add('tilting')
    card.style.setProperty('--mx', `${ev.clientX - r.left}px`)
    card.style.setProperty('--my', `${ev.clientY - r.top}px`)
    card.style.setProperty('--ty', `${((x - 0.5) * 9).toFixed(2)}deg`)
    card.style.setProperty('--tx', `${((0.5 - y) * 7).toFixed(2)}deg`)
  }, { passive: true })
  document.addEventListener('pointerleave', () => active?.classList.remove('tilting'))
}

// ─── Maqueta de actualización: la descarga avanza cuando la tarjeta se arma ───
const upd = document.querySelector('.mock-update')
if (upd) {
  const card = upd.closest('[data-build]')
  const pct = upd.querySelector('[data-upd-pct]')
  const run = () => {
    const finish = () => {
      upd.style.setProperty('--upd', 1)
      pct.textContent = 'Lista'
      upd.classList.add('done')
    }
    if (reduceMotion) return finish()
    const start = performance.now()
    const dur = 2600
    const tick = (now) => {
      const k = Math.min(1, (now - start) / dur)
      const eased = 1 - Math.pow(1 - k, 3)
      upd.style.setProperty('--upd', eased.toFixed(3))
      pct.textContent = `${Math.round(eased * 100)} %`
      if (k < 1) requestAnimationFrame(tick)
      else finish()
    }
    requestAnimationFrame(tick)
  }
  if (card.classList.contains('is-in')) run()
  else card.addEventListener('reveal', run, { once: true })
}

// ─── Versiones ───
const dateFmt = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })
const formatDate = (iso) => dateFmt.format(new Date(iso))
const formatSize = (bytes) => `${Math.round(bytes / 1048576)} MB`
const installerOf = (release) => release.assets.find((x) => /^Hertzone-Setup-.*\.exe$/i.test(x.name))

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v
    else el.setAttribute(k, v)
  }
  for (const c of children) if (c != null) el.append(c)
  return el
}

/** Notas en Markdown simple: líneas "- " son viñetas, el resto párrafos. Todo como texto, nunca HTML. */
function renderNotes(body, version) {
  const text = (body || '').trim()
  if (!text || text === `Hertzone ${version}`) return null
  const box = h('div', { class: 'release-notes' })
  let list = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const item = line.match(/^[-*]\s+(.*)$/)
    if (item) {
      if (!list) box.append((list = h('ul')))
      list.append(h('li', {}, item[1]))
    } else {
      list = null
      box.append(h('p', {}, line))
    }
  }
  return box
}

function renderRelease(release, isLatest) {
  const version = release.tag_name.replace(/^v/, '')
  const exe = installerOf(release)
  const head = h('div', { class: 'release-head' },
    h('h3', {}, `Versión ${version}`),
    isLatest ? h('span', { class: 'tag-latest' }, 'Última') : null,
    h('span', { class: 'release-date' }, formatDate(release.published_at)),
    exe ? h('a', { class: `btn sm${isLatest ? ' primary' : ''}`, href: exe.browser_download_url }, `Descargar (${formatSize(exe.size)})`) : null
  )
  return h('article', { class: isLatest ? 'release latest' : 'release', 'data-build': '', 'data-card': '' }, head, renderNotes(release.body, version))
}

function showDownload(latest) {
  const exe = installerOf(latest)
  const version = latest.tag_name.replace(/^v/, '')
  const meta = document.querySelector('[data-download-meta]')
  if (exe) {
    document.querySelectorAll('[data-download-link]').forEach((a) => (a.href = exe.browser_download_url))
    document.querySelector('[data-download-label]').textContent = `Descargar Hertzone ${version}`
    document.querySelectorAll('[data-download-label-alt]').forEach((el) => (el.textContent = `Descargar Hertzone ${version}`))
    document.querySelectorAll('[data-file-name]').forEach((el) => (el.textContent = exe.name))
    document.querySelectorAll('[data-file-size]').forEach((el) => (el.textContent = formatSize(exe.size)))
  }
  document.querySelector('[data-latest-pill-text]').textContent = `Versión ${version} disponible para Windows`
  meta.replaceChildren(
    `Versión ${version}`, h('span', { class: 'sep' }, '·'),
    exe ? `${formatSize(exe.size)}` : 'Instalador en GitHub', h('span', { class: 'sep' }, '·'),
    `Publicada el ${formatDate(latest.published_at)}`
  )
}

function showError() {
  const meta = document.querySelector('[data-download-meta]')
  meta.replaceChildren('No pudimos consultar la última versión. El botón te lleva a la página de descargas.')
  const box = document.querySelector('[data-releases]')
  box.setAttribute('aria-busy', 'false')
  box.replaceChildren(h('p', { class: 'notice' }, 'No pudimos cargar la lista de versiones. ',
    h('a', { href: RELEASES_PAGE }, 'Verlas en GitHub'), '.'))
}

async function loadReleases() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const releases = (await res.json()).filter((r) => !r.draft && !r.prerelease)
    const box = document.querySelector('[data-releases]')
    box.setAttribute('aria-busy', 'false')
    if (!releases.length) {
      document.querySelector('[data-download-meta]').replaceChildren('Todavía no hay versiones publicadas.')
      box.replaceChildren(h('p', { class: 'notice' }, 'Todavía no hay versiones publicadas.'))
      return
    }
    showDownload(releases[0])
    box.replaceChildren(...releases.map((r, i) => renderRelease(r, i === 0)))
    registerBuilders(box)
  } catch {
    showError()
  }
}

void loadReleases()
