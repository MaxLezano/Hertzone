// Genera build/icon.png (512) y build/icon.ico (16–256) desde build/logo.svg
import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import { readFile, writeFile } from 'node:fs/promises'

const svg = await readFile('build/logo.svg')
await sharp(svg, { density: 384 }).resize(512, 512).png().toFile('build/icon.png')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs = await Promise.all(sizes.map((s) => sharp(svg, { density: 384 }).resize(s, s).png().toBuffer()))
await writeFile('build/icon.ico', await pngToIco(pngs))
console.log('iconos generados')
