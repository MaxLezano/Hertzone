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
  return h('article', { class: 'release' }, head, renderNotes(release.body, version))
}

function showDownload(latest) {
  const exe = installerOf(latest)
  const version = latest.tag_name.replace(/^v/, '')
  const meta = document.querySelector('[data-download-meta]')
  if (exe) {
    document.querySelectorAll('[data-download-link]').forEach((a) => (a.href = exe.browser_download_url))
    document.querySelector('[data-download-label]').textContent = `Descargar Hertzone ${version}`
    document.querySelectorAll('[data-file-name]').forEach((el) => (el.textContent = exe.name))
    document.querySelectorAll('[data-file-size]').forEach((el) => (el.textContent = formatSize(exe.size)))
  }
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
  } catch {
    showError()
  }
}

void loadReleases()
