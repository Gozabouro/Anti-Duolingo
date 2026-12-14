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
    'Enveloppe bloquée en consigne 47. Dernier train dans 90 secondes.',
    'Herr Weber, agent de sécurité à cran, vous barre le quai.',
    'Calmez sa méfiance et passez avant la fermeture des portes.',
  ],
}

export const SCENE_1_MUNITIONS: MunitionChunk[] = [
  {
    id: 'stall',
    tacticalTagFr: 'Gagner du temps',
    chunkDe: 'Moment mal, ich schaue kurz...',
    meaningFr: 'Attendez, je regarde vite fait...',
  },
  {
    id: 'defuse',
    tacticalTagFr: 'Désamorcer',
    chunkDe: 'Kein Problem, mein Fehler.',
    meaningFr: "Pas de problème, c'est ma faute.",
  },
  {
    id: 'explain',
    tacticalTagFr: 'Expliquer',
    chunkDe: 'Ich suche nur mein Gepäck.',
    meaningFr: 'Je cherche juste mon bagage.',
  },
  {
    id: 'insist',
    tacticalTagFr: 'Insister poliment',
    chunkDe: 'Es ist wirklich wichtig.',
    meaningFr: "C'est vraiment important.",
  },
  {
    id: 'repeat',
    tacticalTagFr: 'Faire répéter',
    chunkDe: 'Können Sie das kurz wiederholen?',
    meaningFr: 'Pouvez-vous répéter vite fait ?',
  },
]

export const SCENE_1_OPENING_TURNS: LLMTurnResponse[] = [
  {
    dialogue_de: 'Halt! Was machen Sie da am Schließfach?',
    pivot_word: 'Schließfach',
    pivot_hint_fr: 'consigne automatique à bagages',
    safe_chunk_de: 'Ich suche nur mein Gepäck.',
    risky_chunk_de: 'Mein Schließfach klemmt, und mein Zug fährt gleich!',
    risky_chunk_hint_fr: 'Dire que la consigne bloque avant votre train',
    suspicion_delta: 0,
    scene_status: 'ongoing',
    scar_detected: {
      triggered: false,
      player_attempt: '',
      native_upgrade_de: '',
      context_fr: '',
    },
  },
  {
    dialogue_de: 'Stopp! Der Bereich hier ist gesperrt. Was suchen Sie?',
    pivot_word: 'gesperrt',
    pivot_hint_fr: 'fermé / interdit au public',
    safe_chunk_de: 'Kein Problem, mein Fehler.',
    risky_chunk_de: 'Entschuldigung, mein Umschlag steckt noch im Fach!',
    risky_chunk_hint_fr: "S'excuser et mentionner l'enveloppe coincée",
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
  const index = Math.floor(Math.random() * SCENE_1_OPENING_TURNS.length)
  return SCENE_1_OPENING_TURNS[index] ?? SCENE_1_OPENING_TURNS[0]
}
