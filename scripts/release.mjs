// Publica una versión nueva en GitHub Releases, de donde la toman las copias instaladas.
// Uso: subir la versión (npm version patch|minor) y después `npm run release`.
// Firma: si CSC_LINK (ruta o base64 del .pfx) y CSC_KEY_PASSWORD están definidas, electron-builder firma solo.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

// Sólo npm necesita shell en Windows (es un .cmd); git y gh se llaman directo para no romper argumentos con espacios.
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', shell: cmd === 'npm' && process.platform === 'win32' })
const read = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const fail = (msg) => {
  console.error(`\n${msg}`)
  process.exit(1)
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const tag = `v${version}`

if (read('git', ['status', '--porcelain'])) fail('Hay cambios sin commitear. Hacé commit antes de publicar.')
try {
  read('gh', ['release', 'view', tag])
  fail(`La versión ${tag} ya está publicada. Subí la versión con "npm version patch" o "npm version minor".`)
} catch {
  // No existe todavía: seguimos.
}
if (!process.env.CSC_LINK) console.warn('Aviso: CSC_LINK no está definida, el instalador va a salir sin firmar.')

run('npm', ['run', 'dist'])

const files = [`release/Hertzone-Setup-${version}.exe`, `release/Hertzone-Setup-${version}.exe.blockmap`, 'release/latest.yml']
for (const f of files) if (!existsSync(f)) fail(`Falta ${f} después del build.`)

run('git', ['push', '--follow-tags'])
run('gh', ['release', 'create', tag, ...files, '--title', `Hertzone ${version}`, '--notes', `Hertzone ${version}`])
console.log(`\nPublicada ${tag}. Las copias instaladas la descargan en las próximas horas o al tocar "Buscar actualizaciones".`)
