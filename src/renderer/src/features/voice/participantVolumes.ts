const KEY = 'hertzone.volumes.v1'

type Volumes = Record<string, number>

const read = (): Volumes => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Volumes
  } catch {
    return {}
  }
}

/** Volumen personal por usuario (0–1), recordado entre sesiones. */
export const participantVolumes = {
  get: (identity: string): number => read()[identity] ?? 1,
  set: (identity: string, volume: number) => {
    const all = read()
    all[identity] = volume
    localStorage.setItem(KEY, JSON.stringify(all))
  }
}
