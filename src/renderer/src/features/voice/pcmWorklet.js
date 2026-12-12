// Reproduce PCM s16le estéreo (48 kHz) que llega por el puerto, con un pequeño colchón anti cortes.
const CAPACITY = 48000 // 1 s
const PREBUFFER = 1920 // 40 ms
const MAX_LATENCY = 7200 // 150 ms: si se acumula más, se descarta lo viejo

class HzPcmPlayer extends AudioWorkletProcessor {
  constructor() {
    super()
    this.left = new Float32Array(CAPACITY)
    this.right = new Float32Array(CAPACITY)
    this.read = 0
    this.write = 0
    this.size = 0
    this.playing = false
    this.port.onmessage = (e) => {
      const samples = new Int16Array(e.data)
      for (let i = 0; i + 1 < samples.length; i += 2) {
        this.left[this.write] = samples[i] / 32768
        this.right[this.write] = samples[i + 1] / 32768
        this.write = (this.write + 1) % CAPACITY
        if (this.size < CAPACITY) this.size++
        else this.read = (this.read + 1) % CAPACITY
      }
      const excess = this.size - MAX_LATENCY
      if (excess > 0) {
        this.read = (this.read + excess) % CAPACITY
        this.size -= excess
      }
    }
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0]
    if (!this.playing && this.size < PREBUFFER) return true
    this.playing = true
    for (let i = 0; i < left.length; i++) {
      if (this.size > 0) {
        left[i] = this.left[this.read]
        if (right) right[i] = this.right[this.read]
        this.read = (this.read + 1) % CAPACITY
        this.size--
      } else {
        left[i] = 0
        if (right) right[i] = 0
        this.playing = false
      }
    }
    return true
  }
}

registerProcessor('hz-pcm-player', HzPcmPlayer)
