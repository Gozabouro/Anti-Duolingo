import { getTensionLevel } from '../../constants/ui'
import type { TensionLevel } from '../../constants/ui'

export const GLEIS7_ASSETS = {
  backdrop: '/assets/depth/gleis7/platform.webp',
  steel: '/assets/depth/gleis7/steel.webp',
  portraits: {
    calm: '/assets/depth/gleis7/weber-calm.webp',
    suspicious: '/assets/depth/gleis7/weber-suspicious.webp',
    hostile: '/assets/depth/gleis7/weber-hostile.webp',
  },
} as const

export const MOODS: TensionLevel[] = ['calm', 'suspicious', 'hostile']
export type Look = { x: number; y: number }
export type VisualMode = 'auto' | 'layered' | 'static'
export type RenderQuality = 'high' | 'balanced' | 'low'
export type RenderStats = { fps: number; quality: RenderQuality }

export interface SceneState {
  suspicion: number
  bulletTime: boolean
  speaking: boolean
  locked: boolean
}

export const CENTER: Look = { x: 0, y: 0 }
export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))
export const clampLook = (look: Look): Look => ({
  x: clamp(look.x, -1, 1),
  y: clamp(look.y, -1, 1),
})
export function shortestAngle(value: number, origin: number): number {
  return ((value - origin + 540) % 360) - 180
}

// A relative, calibrated device tilt. We never infer eye gaze or use the camera.
export function orientationLook(
  beta: number,
  gamma: number,
  base: { beta: number; gamma: number },
): Look {
  return clampLook({
    x: shortestAngle(gamma, base.gamma) / 22,
    y: shortestAngle(beta, base.beta) / 27,
  })
}

export function approach(value: number, target: number, seconds: number, speed = 9): number {
  return value + (target - value) * (1 - Math.exp(-Math.max(0, seconds) * speed))
}

export const portraitWidth = (width: number, height: number) =>
  Math.min(width * 1.36, height * 0.79)

export function moodWeights(suspicion: number): [number, number, number] {
  const mood = getTensionLevel(suspicion)
  return [mood === 'calm' ? 1 : 0, mood === 'suspicious' ? 1 : 0, mood === 'hostile' ? 1 : 0]
}

export function atmosphereTimeScale(bulletTime: boolean): number {
  return bulletTime ? 0.1 : 1
}

export const QUALITY = {
  high: { pixelRatio: 1.35, rainCount: 128, fpsCap: 60 },
  balanced: { pixelRatio: 1, rainCount: 86, fpsCap: 60 },
  low: { pixelRatio: 0.75, rainCount: 45, fpsCap: 30 },
} as const

// Downshift only after sustained pressure; no oscillating resolution during dialogue.
export class FrameMeter {
  private start = 0
  private frames = 0
  private slowWindows = 0
  private verySlowWindows = 0
  shouldFallback = false
  quality: RenderQuality = 'high'

  reset() {
    this.start = 0
    this.frames = 0
    this.slowWindows = 0
    this.verySlowWindows = 0
    this.shouldFallback = false
  }

  sample(now: number): RenderStats | null {
    if (!this.start) {
      this.start = now
      return null
    }
    this.frames += 1
    const elapsed = now - this.start
    if (elapsed < 1000) return null
    const fps = Math.round((this.frames * 1000) / elapsed)
    this.start = now
    this.frames = 0
    if (this.quality !== 'low') {
      this.slowWindows = fps < 43 ? this.slowWindows + 1 : 0
      if (this.slowWindows >= 2) {
        this.quality = this.quality === 'high' ? 'balanced' : 'low'
        this.slowWindows = 0
      }
    } else {
      this.verySlowWindows = fps < 18 ? this.verySlowWindows + 1 : 0
      this.shouldFallback = this.verySlowWindows >= 3
    }
    return { fps, quality: this.quality }
  }
}

export function readVisualMode(reducedMotion: boolean): VisualMode {
  if (reducedMotion) return 'static'
  try {
    const saved = localStorage.getItem('gleis7_visual_mode')
    if (saved === 'auto' || saved === 'layered' || saved === 'static') return saved
  } catch {
    // Private mode / storage denied: renderer remains playable.
  }
  return 'auto'
}
