export type ScreenId = 'planque' | 'arene' | 'autopsie'

export type PlayMode = 'stealth' | 'vocal'

export type SceneId = 'scene_1_gleis_7' | 'scene_2a_ice' | 'scene_2b_hotel' | 'scene_3_cafe'

export type Act1Branch = 'scene_2a_ice' | 'scene_2b_hotel'

export interface Act1JourneyState {
  branchVisited: Act1Branch | null
  scene1Outcome: 'victory' | 'defeat' | null
  branchOutcome: 'victory' | 'defeat' | null
  scene3Outcome: 'victory' | 'defeat' | null
}

export type SceneStatus = 'ongoing' | 'victory' | 'defeat'

export type DefeatReason = 'timeout' | 'suspicion' | 'npc' | null

export interface MunitionChunk {
  id: string
  tacticalTagFr: string
  chunkDe: string
  meaningFr: string
}

export interface ScarDetected {
  triggered: boolean
  player_attempt: string
  native_upgrade_de: string
  context_fr: string
}

export interface StoredScar {
  id: string
  sceneId: SceneId
  createdAt: number
  player_attempt: string
  native_upgrade_de: string
  context_fr: string
}

export interface LLMTurnResponse {
  dialogue_de: string
  pivot_word: string
  pivot_hint_fr: string
  safe_chunk_de: string
  risky_chunk_de: string
  risky_chunk_hint_fr: string
  suspicion_delta: number
  scene_status: SceneStatus
  scar_detected: ScarDetected
}

export interface DialogueTurnRecord {
  role: 'model' | 'user'
  text: string
  rawResponse?: LLMTurnResponse
}
