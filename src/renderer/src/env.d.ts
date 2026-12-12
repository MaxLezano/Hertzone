/// <reference types="vite/client" />
import type { HertzoneApi } from '../../preload'

declare global {
  interface Window {
    hertzone: HertzoneApi
  }
}
