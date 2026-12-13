/** Conversión de clips de la botonera: cualquier audio que decodifique Chromium a WAV mono. */

export const MAX_CLIP_SECONDS = 6
const RATE = 24000
/** Nivel máximo (RMS) para que ningún sonido aturda: unos -16 dBFS. */
const MAX_RMS = 0.16
const MAX_INPUT_BYTES = 25 * 1024 * 1024

export async function decodeFile(file: File): Promise<AudioBuffer> {
  if (file.size > MAX_INPUT_BYTES) throw new Error('El archivo es demasiado grande (máximo 25 MB).')
  const data = await file.arrayBuffer()
  const ac = new OfflineAudioContext(1, 1, RATE)
  try {
    return await ac.decodeAudioData(data)
  } catch {
    throw new Error('No se pudo leer ese audio. Probá con MP3, OGG, WAV, M4A o WebM.')
  }
}

/** Recorta [start, start + length) segundos, lo pasa a mono 24 kHz y limita el volumen. */
export async function encodeClip(source: AudioBuffer, start: number, length: number): Promise<{ blob: Blob; durationMs: number }> {
  const seconds = Math.min(length, MAX_CLIP_SECONDS, Math.max(0, source.duration - start))
  if (seconds < 0.1) throw new Error('El recorte es demasiado corto.')
  const frames = Math.round(seconds * RATE)
  const ac = new OfflineAudioContext(1, frames, RATE)
  const node = ac.createBufferSource()
  node.buffer = source
  // Fundido corto al final para que no corte con un chasquido.
  const gain = ac.createGain()
  gain.gain.setValueAtTime(1, Math.max(0, seconds - 0.03))
  gain.gain.linearRampToValueAtTime(0, seconds)
  node.connect(gain).connect(ac.destination)
  node.start(0, start, seconds)
  const rendered = await ac.startRendering()
  const pcm = rendered.getChannelData(0)

  let sum = 0
  let peak = 0
  for (let i = 0; i < pcm.length; i++) {
    sum += pcm[i] * pcm[i]
    peak = Math.max(peak, Math.abs(pcm[i]))
  }
  const rms = Math.sqrt(sum / pcm.length)
  if (peak < 0.003) throw new Error('Ese tramo está en silencio.')
  const scale = Math.min(rms > MAX_RMS ? MAX_RMS / rms : 1, peak > 0.98 ? 0.98 / peak : 1)

  return { blob: wav(pcm, scale), durationMs: Math.round(seconds * 1000) }
}

function wav(pcm: Float32Array, scale: number): Blob {
  const bytes = pcm.length * 2
  const view = new DataView(new ArrayBuffer(44 + bytes))
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, bytes, true)
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i] * scale))
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true)
  }
  return new Blob([view.buffer], { type: 'audio/wav' })
}

/** Nombre sugerido a partir del archivo. */
export const nameFromFile = (file: File) =>
  file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 24) || 'Sonido'
