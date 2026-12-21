import type { LLMTurnResponse, MunitionChunk } from '../types/game'

export const SCENE_1_CONFIG = {
  id: 'scene_1_gleis_7' as const,
  timeCode: '23:42',
  title: 'GLEIS 7',
  location: 'BERLIN HAUPTBAHNHOF',
  npcName: 'Herr Weber',
  npcRole: 'DB Sicherheit',
  durationMs: 90_000,
  initialSuspicion: 35,
  initialBulletTimeCharges: 3,
  bulletTimeSlowFactor: 0.1,
  briefLines: [
    'Votre sac est bloqué près du quai 7. Dernier train dans 90 secondes.',
    'Herr Weber, agent de sécurité à cran, vous barre le passage.',
    'Calmez sa méfiance et passez avant la fermeture des portes.',
  ],
}

export const SCENE_1_MUNITIONS: MunitionChunk[] = [
  {
    id: 'stall',
    tacticalTagFr: 'Gagner du temps',
    chunkDe: 'Moment, bitte!',
    meaningFr: "Un instant, s'il vous plaît !",
  },
  {
    id: 'defuse',
    tacticalTagFr: 'Désamorcer',
    chunkDe: 'Tut mir leid!',
    meaningFr: 'Je suis désolé(e) !',
  },
  {
    id: 'explain',
    tacticalTagFr: 'Expliquer',
    chunkDe: 'Ich suche meine Tasche.',
    meaningFr: 'Je cherche mon sac.',
  },
  {
    id: 'insist',
    tacticalTagFr: 'Insister poliment',
    chunkDe: 'Mein Zug fährt!',
    meaningFr: 'Mon train part !',
  },
  {
    id: 'repeat',
    tacticalTagFr: 'Faire répéter',
    chunkDe: 'Noch einmal, bitte?',
    meaningFr: "Encore une fois, s'il vous plaît ?",
  },
]

export const SCENE_1_OPENING_TURNS: LLMTurnResponse[] = [
  {
    dialogue_de: 'Stopp! Hier ist zu! Was machen Sie hier?',
    pivot_word: 'zu',
    pivot_hint_fr: 'fermé / accès interdit',
    safe_chunk_de: 'Tut mir leid!',
    risky_chunk_de: 'Bitte, ich suche meine Tasche hier!',
    risky_chunk_hint_fr: 'Dire poliment que vous cherchez votre sac',
    suspicion_delta: 0,
    scene_status: 'ongoing',
    scar_detected: {
      triggered: false,
      player_attempt: '',
      native_upgrade_de: '',
      context_fr: '',
    },
  },
]

export function pickOpeningTurn(): LLMTurnResponse {
  return SCENE_1_OPENING_TURNS[0]
}
