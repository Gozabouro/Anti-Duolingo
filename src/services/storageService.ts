import type { Act1BranchResult, PlayMode, SceneId, StoredScar } from '../types/game'

const STORAGE_KEYS = {
  apiKey: 'gleis7_gemini_api_key',
  elevenLabsApiKey: 'elevenlabs_api_key',
  playMode: 'gleis7_play_mode',
  scarsStateV2: 'gleis7_scars_state_v2',
  // Legacy v1 keys (read-only fallback for transparent migration into scarsStateV2)
  legacyScarsV1: 'gleis7_scars_v1',
  legacyMasteredV1: 'gleis7_mastered_scars_count_v1',
  lastAct1Branch: 'gleis7_last_act1_branch_v1',
  sfxMuted: 'gleis7_sfx_muted_v1',
  onboardingSeen: 'onboarding_seen',
} as const

interface ScarsStateV2 {
  version: 2
  scars: StoredScar[]
  masteredCount: number
}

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

function readScarsStateV2(): ScarsStateV2 {
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEYS.scarsStateV2)
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as unknown
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>
        if (record.version === 2 && Array.isArray(record.scars)) {
          const validScars = record.scars.filter(isValidStoredScar)
          const masteredCount =
            typeof record.masteredCount === 'number' &&
            Number.isFinite(record.masteredCount) &&
            record.masteredCount > 0
              ? Math.floor(record.masteredCount)
              : 0
          return { version: 2, scars: validScars, masteredCount }
        }
      }
    }

    // Transparent migration from legacy v1 keys
    const rawLegacyScars = localStorage.getItem(STORAGE_KEYS.legacyScarsV1)
    const rawLegacyMastered = localStorage.getItem(STORAGE_KEYS.legacyMasteredV1)
    let migratedScars: StoredScar[] = []
    if (rawLegacyScars) {
      try {
        const parsedLegacy = JSON.parse(rawLegacyScars) as unknown
        if (Array.isArray(parsedLegacy)) {
          migratedScars = parsedLegacy.filter(isValidStoredScar)
        }
      } catch {
        migratedScars = []
      }
    }
    const parsedMastered = rawLegacyMastered ? Number.parseInt(rawLegacyMastered, 10) : 0
    const migratedMastered =
      Number.isFinite(parsedMastered) && parsedMastered > 0 ? parsedMastered : 0

    const migratedState: ScarsStateV2 = {
      version: 2,
      scars: migratedScars,
      masteredCount: migratedMastered,
    }

    if (rawLegacyScars !== null || rawLegacyMastered !== null) {
      try {
        localStorage.setItem(STORAGE_KEYS.scarsStateV2, JSON.stringify(migratedState))
      } catch {
        // Ignore migration write failure; state is still returned cleanly
      }
    }

    return migratedState
  } catch {
    return { version: 2, scars: [], masteredCount: 0 }
  }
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
  return readScarsStateV2().scars
}

export function getMasteredScarsCount(): number {
  return readScarsStateV2().masteredCount
}

/**
 * Truly atomic update of scars + masteredCount in a SINGLE versioned localStorage.setItem write.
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
  const currentState = readScarsStateV2()
  const existing = currentFallback ?? currentState.scars
  const prevMastered = currentState.masteredCount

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
  const nextState: ScarsStateV2 = {
    version: 2,
    scars: deduplicated,
    masteredCount: nextMastered,
  }

  try {
    localStorage.setItem(STORAGE_KEYS.scarsStateV2, JSON.stringify(nextState))
    return { ok: true, scars: deduplicated, masteredCount: nextMastered }
  } catch {
    return { ok: false, scars: existing, masteredCount: prevMastered }
  }
}

export function saveRunScars(
  newScars: StoredScar[],
  currentFallback?: StoredScar[],
): { ok: boolean; scars: StoredScar[] } {
  const result = updateStoredScarsAtomic({ addScars: newScars, currentFallback })
  return { ok: result.ok, scars: result.scars }
}

export function removeStoredScarsByIds(
  scarIds: string[],
  currentFallback?: StoredScar[],
): { ok: boolean; scars: StoredScar[]; masteredCount: number } {
  return updateStoredScarsAtomic({ removeScarIds: scarIds, currentFallback })
}

export function removeStoredScar(
  scarId: string,
  currentFallback?: StoredScar[],
): { ok: boolean; scars: StoredScar[]; masteredCount: number } {
  return updateStoredScarsAtomic({ removeScarIds: [scarId], currentFallback })
}

export function getStoredAct1BranchResult(): Act1BranchResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastAct1Branch)
    if (!raw) {
      return memoryAct1BranchResult ?? null
    }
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
