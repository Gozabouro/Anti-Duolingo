import type { Act1Branch, PlayMode, StoredScar } from '../types/game'

const STORAGE_KEYS = {
  apiKey: 'gleis7_gemini_api_key',
  elevenLabsApiKey: 'elevenlabs_api_key',
  playMode: 'gleis7_play_mode',
  scars: 'gleis7_scars_v1',
  masteredScarsCount: 'gleis7_mastered_scars_count_v1',
  lastAct1Branch: 'gleis7_last_act1_branch_v1',
  sfxMuted: 'gleis7_sfx_muted_v1',
  onboardingSeen: 'onboarding_seen',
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

export function getMasteredScarsCount(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.masteredScarsCount)
    const parsed = raw ? Number.parseInt(raw, 10) : 0
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  } catch {
    return 0
  }
}

export function removeStoredScar(scarId: string): StoredScar[] {
  try {
    const existing = getStoredScars()
    const filtered = existing.filter((scar) => scar.id !== scarId)
    localStorage.setItem(STORAGE_KEYS.scars, JSON.stringify(filtered))
    if (filtered.length < existing.length) {
      const nextMastered = getMasteredScarsCount() + (existing.length - filtered.length)
      localStorage.setItem(STORAGE_KEYS.masteredScarsCount, String(nextMastered))
    }
    return filtered
  } catch {
    return []
  }
}

export function getStoredAct1Branch(): Act1Branch | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastAct1Branch)
    if (raw === 'scene_2a_ice' || raw === 'scene_2b_hotel') return raw
    return null
  } catch {
    return null
  }
}

export function setStoredAct1Branch(branch: Act1Branch): void {
  try {
    localStorage.setItem(STORAGE_KEYS.lastAct1Branch, branch)
  } catch {
    // Ignore storage failures
  }
}

export function getStoredSfxMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.sfxMuted) === 'true'
  } catch {
    return false
  }
}

export function setStoredSfxMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.sfxMuted, muted ? 'true' : 'false')
  } catch {
    // Ignore storage failures
  }
}

export function getOnboardingSeen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.onboardingSeen) === 'true'
  } catch {
    return false
  }
}

export function setOnboardingSeen(seen: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.onboardingSeen, seen ? 'true' : 'false')
  } catch {
    // Ignore storage failures
  }
}
