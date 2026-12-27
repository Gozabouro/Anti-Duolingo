import type { Act1BranchResult, PlayMode, SceneId, StoredScar } from '../types/game'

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

const VALID_SCENE_IDS = new Set<SceneId>([
  'scene_1_gleis_7',
  'scene_2a_ice',
  'scene_2b_hotel',
  'scene_3_cafe',
])

// In-memory fallbacks when localStorage is unavailable or throws (e.g. private browsing / quota)
let memorySfxMuted: boolean | null = null
let memoryOnboardingSeen: boolean | null = null
let memoryAct1BranchResult: Act1BranchResult | null | undefined = undefined

function isValidStoredScar(item: unknown): item is StoredScar {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
  const record = item as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    record.id.trim().length > 0 &&
    typeof record.sceneId === 'string' &&
    VALID_SCENE_IDS.has(record.sceneId as SceneId) &&
    typeof record.createdAt === 'number' &&
    Number.isFinite(record.createdAt) &&
    record.createdAt > 0 &&
    typeof record.player_attempt === 'string' &&
    typeof record.native_upgrade_de === 'string' &&
    record.native_upgrade_de.trim().length > 0 &&
    typeof record.context_fr === 'string'
  )
}

export function getStoredApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.apiKey)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setStoredApiKey(key: string): boolean {
  try {
    const trimmed = key.trim()
    if (!trimmed) {
      localStorage.removeItem(STORAGE_KEYS.apiKey)
      return true
    }
    localStorage.setItem(STORAGE_KEYS.apiKey, trimmed)
    return true
  } catch {
    return false
  }
}

export function getStoredElevenLabsKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.elevenLabsApiKey)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setStoredElevenLabsKey(key: string): boolean {
  try {
    const trimmed = key.trim()
    if (!trimmed) {
      localStorage.removeItem(STORAGE_KEYS.elevenLabsApiKey)
      return true
    }
    localStorage.setItem(STORAGE_KEYS.elevenLabsApiKey, trimmed)
    return true
  } catch {
    return false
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

export function setStoredPlayMode(mode: PlayMode): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.playMode, mode)
    return true
  } catch {
    return false
  }
}

export function getStoredScars(): StoredScar[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.scars)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isValidStoredScar)
  } catch {
    return []
  }
}

export function saveRunScars(
  newScars: StoredScar[],
  currentFallback?: StoredScar[],
): { ok: boolean; scars: StoredScar[] } {
  const existing = currentFallback ?? getStoredScars()
  const validIncoming = newScars.filter(isValidStoredScar)
  if (validIncoming.length === 0) {
    return { ok: true, scars: existing }
  }

  const merged = [...validIncoming, ...existing]
  const seenUpgrades = new Set<string>()
  const deduplicated: StoredScar[] = []

  for (const scar of merged) {
    const key = scar.native_upgrade_de.trim().toLowerCase()
    if (!key || seenUpgrades.has(key)) continue
    seenUpgrades.add(key)
    deduplicated.push(scar)
    if (deduplicated.length >= 12) break
  }

  try {
    localStorage.setItem(STORAGE_KEYS.scars, JSON.stringify(deduplicated))
    return { ok: true, scars: deduplicated }
  } catch {
    // Preserve previous state on write failure so React UI never desynchronizes
    return { ok: false, scars: existing }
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

export function removeStoredScarsByIds(
  scarIds: string[],
  currentFallback?: StoredScar[],
): { ok: boolean; scars: StoredScar[]; masteredCount: number } {
  const existing = currentFallback ?? getStoredScars()
  const prevMastered = getMasteredScarsCount()
  if (scarIds.length === 0) {
    return { ok: true, scars: existing, masteredCount: prevMastered }
  }

  const idSet = new Set(scarIds)
  const filtered = existing.filter((scar) => !idSet.has(scar.id))
  const removedCount = existing.length - filtered.length
  if (removedCount === 0) {
    return { ok: true, scars: existing, masteredCount: prevMastered }
  }

  const nextMastered = prevMastered + removedCount
  try {
    localStorage.setItem(STORAGE_KEYS.scars, JSON.stringify(filtered))
    localStorage.setItem(STORAGE_KEYS.masteredScarsCount, String(nextMastered))
    return { ok: true, scars: filtered, masteredCount: nextMastered }
  } catch {
    // Preserve previous state on storage write failure
    return { ok: false, scars: existing, masteredCount: prevMastered }
  }
}

export function removeStoredScar(
  scarId: string,
  currentFallback?: StoredScar[],
): { ok: boolean; scars: StoredScar[]; masteredCount: number } {
  return removeStoredScarsByIds([scarId], currentFallback)
}

/**
 * Atomically apply both scar additions and mastered_scar_ids removals in a single localStorage write.
 * Preserves previous React state if localStorage.setItem fails.
 */
export function updateStoredScarsAtomic({
  addScars = [],
  removeScarIds = [],
  currentFallback,
}: {
  addScars?: StoredScar[]
  removeScarIds?: string[]
  currentFallback?: StoredScar[]
}): { ok: boolean; scars: StoredScar[]; masteredCount: number } {
  const existing = currentFallback ?? getStoredScars()
  const prevMastered = getMasteredScarsCount()

  const removeSet = new Set(removeScarIds)
  const afterRemoval =
    removeSet.size > 0 ? existing.filter((scar) => !removeSet.has(scar.id)) : existing
  const removedCount = existing.length - afterRemoval.length

  const validIncoming = addScars.filter(isValidStoredScar)
  if (removedCount === 0 && validIncoming.length === 0) {
    return { ok: true, scars: existing, masteredCount: prevMastered }
  }

  const merged = [...validIncoming, ...afterRemoval]
  const seenUpgrades = new Set<string>()
  const deduplicated: StoredScar[] = []

  for (const scar of merged) {
    const key = scar.native_upgrade_de.trim().toLowerCase()
    if (!key || seenUpgrades.has(key)) continue
    seenUpgrades.add(key)
    deduplicated.push(scar)
    if (deduplicated.length >= 12) break
  }

  const nextMastered = prevMastered + removedCount
  try {
    localStorage.setItem(STORAGE_KEYS.scars, JSON.stringify(deduplicated))
    if (removedCount > 0) {
      localStorage.setItem(STORAGE_KEYS.masteredScarsCount, String(nextMastered))
    }
    return { ok: true, scars: deduplicated, masteredCount: nextMastered }
  } catch {
    return { ok: false, scars: existing, masteredCount: prevMastered }
  }
}

export function getStoredAct1BranchResult(): Act1BranchResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastAct1Branch)
    if (!raw) {
      return memoryAct1BranchResult ?? null
    }
    // Backward compatibility with legacy plain string values ('scene_2a_ice' | 'scene_2b_hotel')
    if (raw === 'scene_2a_ice' || raw === 'scene_2b_hotel') {
      return { sceneId: raw, outcome: 'victory' }
    }
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const record = parsed as Record<string, unknown>
    if (
      (record.sceneId === 'scene_2a_ice' || record.sceneId === 'scene_2b_hotel') &&
      (record.outcome === 'victory' || record.outcome === 'defeat')
    ) {
      return { sceneId: record.sceneId, outcome: record.outcome }
    }
    return null
  } catch {
    return memoryAct1BranchResult ?? null
  }
}

/**
 * Persist or explicitly clear (`null`) the Act 1 branch result.
 * Passing `null` removes the key from localStorage so full Act 1 restarts reset cleanly.
 */
export function setStoredAct1BranchResult(result: Act1BranchResult | null): boolean {
  memoryAct1BranchResult = result
  try {
    if (result === null) {
      localStorage.removeItem(STORAGE_KEYS.lastAct1Branch)
      return true
    }
    localStorage.setItem(STORAGE_KEYS.lastAct1Branch, JSON.stringify(result))
    return true
  } catch {
    return false
  }
}

export function getStoredSfxMuted(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.sfxMuted)
    if (raw === 'true') return true
    if (raw === 'false') return false
    return memorySfxMuted ?? false
  } catch {
    return memorySfxMuted ?? false
  }
}

export function setStoredSfxMuted(muted: boolean): boolean {
  memorySfxMuted = muted
  try {
    localStorage.setItem(STORAGE_KEYS.sfxMuted, muted ? 'true' : 'false')
    return true
  } catch {
    return false
  }
}

export function getOnboardingSeen(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.onboardingSeen)
    if (raw === 'true') return true
    if (raw === 'false') return false
    return memoryOnboardingSeen ?? false
  } catch {
    return memoryOnboardingSeen ?? false
  }
}

export function setOnboardingSeen(seen: boolean): boolean {
  memoryOnboardingSeen = seen
  try {
    localStorage.setItem(STORAGE_KEYS.onboardingSeen, seen ? 'true' : 'false')
    return true
  } catch {
    return false
  }
}
