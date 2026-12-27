/**
 * Shared UI constants: tension thresholds (0–29 / 30–64 / 65–100) and centralized modal z-index hierarchy.
 */

export const SUSPICION_THRESHOLDS = {
  suspiciousMin: 30,
  hostileMin: 65,
} as const

export type TensionLevel = 'calm' | 'suspicious' | 'hostile'

export function getTensionLevel(suspicion: number): TensionLevel {
  if (suspicion < SUSPICION_THRESHOLDS.suspiciousMin) return 'calm'
  if (suspicion < SUSPICION_THRESHOLDS.hostileMin) return 'suspicious'
  return 'hostile'
}

export const Z_INDEX = {
  hud: 'z-20',
  bulletTimeOverlay: 'z-40',
  bulletTimeTrigger: 'z-50',
  sceneTransition: 'z-[60]',
  modalCicatrices: 'z-[70]',
  modalOnboarding: 'z-[80]',
  modalApiKey: 'z-[90]',
} as const
