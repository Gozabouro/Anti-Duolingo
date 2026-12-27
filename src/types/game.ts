export type ScreenId = 'planque' | 'arene' | 'autopsie'

export type PlayMode = 'stealth' | 'vocal'

export type SceneId = 'scene_1_gleis_7' | 'scene_2a_ice' | 'scene_2b_hotel' | 'scene_3_cafe'

export type Act1Branch = 'scene_2a_ice' | 'scene_2b_hotel'

export type SceneOutcome = 'victory' | 'defeat'

export interface Act1BranchResult {
  sceneId: Act1Branch
  outcome: SceneOutcome
}

export interface Act1JourneyState {
  branchResult: Act1BranchResult | null
  scene1Outcome: SceneOutcome | null
  scene3Outcome: SceneOutcome | null
  playedScenes: SceneId[]
}

export type SceneStatus = 'ongoing' | 'victory' | 'defeat'

export type RunEndReason = 'timeout' | 'suspicion_max' | 'npc_rejection' | 'victory'

export type MicState = 'idle' | 'starting' | 'listening' | 'stopping'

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
  objective_resolved: boolean
  correction_de?: string
  scar_detected: ScarDetected
  mastered_scar_ids?: string[]
}

export interface DialogueTurnRecord {
  role: 'model' | 'user'
  text: string
  rawResponse?: LLMTurnResponse
}
