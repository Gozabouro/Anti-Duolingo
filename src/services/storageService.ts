import type { PlayMode, StoredScar } from '../types/game'

const STORAGE_KEYS = {
  apiKey: 'gleis7_gemini_api_key',
  elevenLabsApiKey: 'elevenlabs_api_key',
  playMode: 'gleis7_play_mode',
  scars: 'gleis7_scars_v1',
} as const

export function getStoredApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.apiKey)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setStoredApiKey(key: string): void {
  try {
    const trimmed = key.trim()
    if (!trimmed) {
      localStorage.removeItem(STORAGE_KEYS.apiKey)
      return
    }
    localStorage.setItem(STORAGE_KEYS.apiKey, trimmed)
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function getStoredElevenLabsKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.elevenLabsApiKey)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setStoredElevenLabsKey(key: string): void {
  try {
    const trimmed = key.trim()
    if (!trimmed) {
      localStorage.removeItem(STORAGE_KEYS.elevenLabsApiKey)
      return
    }
    localStorage.setItem(STORAGE_KEYS.elevenLabsApiKey, trimmed)
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function getStoredPlayMode(): PlayMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.playMode)
    return raw === 'vocal' ? 'vocal' : 'stealth'
  } catch {
    return 'stealth'
  }
}

export function setStoredPlayMode(mode: PlayMode): void {
  try {
    localStorage.setItem(STORAGE_KEYS.playMode, mode)
  } catch {
    // Ignore storage failures
  }
}

export function getStoredScars(): StoredScar[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.scars)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is StoredScar =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as StoredScar).native_upgrade_de === 'string' &&
        typeof (item as StoredScar).player_attempt === 'string',
    )
  } catch {
    return []
  }
}

export function saveRunScars(newScars: StoredScar[]): StoredScar[] {
  if (newScars.length === 0) return getStoredScars()
  try {
    const existing = getStoredScars()
    const merged = [...newScars, ...existing]
    const seenUpgrades = new Set<string>()
    const deduplicated: StoredScar[] = []

    for (const scar of merged) {
      const key = scar.native_upgrade_de.trim().toLowerCase()
      if (!key || seenUpgrades.has(key)) continue
      seenUpgrades.add(key)
      deduplicated.push(scar)
      if (deduplicated.length >= 12) break
    }

    localStorage.setItem(STORAGE_KEYS.scars, JSON.stringify(deduplicated))
    return deduplicated
  } catch {
    return newScars
  }
}

export function removeStoredScar(scarId: string): StoredScar[] {
  try {
    const existing = getStoredScars()
    const filtered = existing.filter((scar) => scar.id !== scarId)
    localStorage.setItem(STORAGE_KEYS.scars, JSON.stringify(filtered))
    return filtered
  } catch {
    return []
  }
}
