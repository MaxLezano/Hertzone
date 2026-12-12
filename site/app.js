// Sitio de descarga de Hertzone: dibuja el emblema y trae las versiones de GitHub Releases.
const REPO = 'MaxLezano/Hertzone'
const RELEASES_PAGE = `https://github.com/${REPO}/releases`
const SVG_NS = 'http://www.w3.org/2000/svg'

// ─── Emblema (misma geometría que src/renderer/src/brand/Emblem.tsx) ───
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

function drawEmblem(svg, index) {
  const size = Number(svg.dataset.size || 40)
  const mode = svg.dataset.mode || 'static'
  const a = mode === 'idle' ? 6 : 7
  svg.setAttribute('viewBox', '0 0 64 64')
  svg.setAttribute('width', size)
  svg.setAttribute('height', size)
  svg.classList.add(`emblem-${mode}`)
  // Arcos parabólicos de alto a/2; en x=32 la onda quieta cae a 0,32a por debajo del centro.
  svg.style.setProperty('--emblem-h', `${a / 2}px`)
  svg.style.setProperty('--emblem-rest', `${0.32 * a}px`)

  const clipId = `emblem-clip-${index}`
  const defs = svgEl('defs', {})
  const clip = svgEl('clipPath', { id: clipId })
  clip.append(svgEl('circle', { cx: 32, cy: 32, r: 21 }))
  defs.append(clip)
  svg.append(defs)

  for (let i = 0; i < 24; i++) {
    const angle = (i * 15 * Math.PI) / 180
    const major = i % 6 === 0
    const [r1, r2] = major ? [29, 31.5] : [29.5, 31]
    svg.append(svgEl('line', {
      x1: 32 + r1 * Math.cos(angle), y1: 32 + r1 * Math.sin(angle),
      x2: 32 + r2 * Math.cos(angle), y2: 32 + r2 * Math.sin(angle),
      stroke: 'currentColor', 'stroke-width': 1.25, 'stroke-linecap': 'round', opacity: major ? 1 : 0.35
    }))
  }
  svg.append(svgEl('circle', { cx: 32, cy: 32, r: 27, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.5 }))

  let d = `M-20 32 q5 ${-a} 10 0`
  for (let x = -10; x < 104; x += 10) d += ' t10 0'
  const g = svgEl('g', { 'clip-path': `url(#${clipId})` })
  g.append(svgEl('path', { class: 'emblem-wave', d, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3, 'stroke-linecap': 'round' }))
  svg.append(g)
  svg.append(svgEl('circle', { class: 'emblem-dot', cx: 32, cy: 32, r: 2.5, fill: 'var(--signal)' }))
}

document.querySelectorAll('[data-emblem]').forEach(drawEmblem)

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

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

// ─── Ondas de fondo de la portada ───
const waves = [...document.querySelectorAll('.hero-waves .hw')]
const waveSpec = [
  { amp: 46, len: 360, speed: 0.00022, y: 300 },
  { amp: 30, len: 240, speed: -0.00034, y: 320 },
  { amp: 62, len: 520, speed: 0.00014, y: 280 }
]
function wavePathAt(t, { amp, len, speed, y }, sway) {
  const phase = t * speed * Math.PI * 2
  let d = ''
  for (let x = 0; x <= 1440; x += 24) {
    const env = 0.55 + 0.45 * Math.sin(x / 1440 * Math.PI)
    const yy = y + sway + Math.sin((x / len) * Math.PI * 2 + phase) * amp * env
    d += `${x === 0 ? 'M' : 'L'}${x} ${yy.toFixed(1)} `
  }
  return d
}
let heroVisible = true
function drawWaves(t) {
  const sway = Math.min(window.scrollY, 600) * 0.12
  waves.forEach((p, i) => p.setAttribute('d', wavePathAt(t, waveSpec[i], sway * (i + 1) * 0.5)))
}
if (waves.length) {
  drawWaves(0)
  if (!reduceMotion) {
    const loop = (t) => {
      if (heroVisible) drawWaves(t)
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
    new IntersectionObserver(([e]) => (heroVisible = e.isIntersecting)).observe(document.querySelector('.hero'))
  }
}

// ─── Aparición al hacer scroll (con escalonado entre hermanos) ───
const revealIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue
    e.target.classList.add('is-in')
    revealIO.unobserve(e.target)
    e.target.dispatchEvent(new CustomEvent('reveal'))
  }
}, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' })
function observeReveal(root = document) {
  root.querySelectorAll('[data-reveal]:not(.is-in)').forEach((el) => {
    const siblings = [...el.parentElement.children].filter((c) => c.hasAttribute('data-reveal'))
    const idx = siblings.indexOf(el)
    el.style.setProperty('--stagger', `${Math.min(idx, 5) * 90}ms`)
    if (reduceMotion) el.classList.add('is-in')
    else revealIO.observe(el)
  })
}
observeReveal()

// ─── Barra superior, progreso de lectura y sección actual ───
const topBar = document.querySelector('[data-top]')
const steps = document.querySelector('[data-steps]')
let ticking = false
function onScroll() {
  ticking = false
  const max = document.documentElement.scrollHeight - innerHeight
  document.documentElement.style.setProperty('--scroll', max > 0 ? (scrollY / max).toFixed(4) : '0')
  topBar.classList.toggle('scrolled', scrollY > 8)
  if (steps) {
    const r = steps.getBoundingClientRect()
    const p = Math.min(1, Math.max(0, (innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.3)))
    steps.style.setProperty('--steps', reduceMotion ? 1 : p.toFixed(3))
  }
}
addEventListener('scroll', () => {
  if (!ticking) { ticking = true; requestAnimationFrame(onScroll) }
}, { passive: true })
onScroll()

const navLinks = [...document.querySelectorAll('[data-nav]')]
const navIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) navLinks.forEach((a) => a.classList.toggle('current', a.getAttribute('href') === `#${e.target.id}`))
  }
}, { rootMargin: '-45% 0px -50% 0px' })
document.querySelectorAll('main section[id]').forEach((s) => navIO.observe(s))

// ─── Luz que sigue al mouse en las tarjetas ───
document.addEventListener('pointermove', (ev) => {
  const card = ev.target.closest?.('[data-spot]')
  if (!card) return
  const r = card.getBoundingClientRect()
  card.style.setProperty('--mx', `${ev.clientX - r.left}px`)
  card.style.setProperty('--my', `${ev.clientY - r.top}px`)
}, { passive: true })

// ─── Maqueta de actualización: la descarga avanza cuando aparece ───
const upd = document.querySelector('.mock-update')
if (upd) {
  const card = upd.closest('[data-reveal]')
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
  return h('article', { class: isLatest ? 'release latest' : 'release', 'data-reveal': '' }, head, renderNotes(release.body, version))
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
    observeReveal(box)
  } catch {
    showError()
  }
}

void loadReleases()
