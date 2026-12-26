import type { VoicePersona } from '../services/audioService'
import type { LLMTurnResponse, MunitionChunk, SceneId } from '../types/game'

export interface SceneVisuals {
  backgroundUrl: string
  portraits: {
    calm: string
    suspicious: string
    hostile: string
  }
  hasDistinctMoodPortraits: boolean
}

export interface SceneConfig {
  id: SceneId
  timeCode: string
  title: string
  location: string
  npcName: string
  npcRole: string
  voicePersona: VoicePersona
  ctaLabel: string
  visuals: SceneVisuals
  durationMs: number
  initialSuspicion: number
  initialBulletTimeCharges: number
  bulletTimeSlowFactor: number
  briefLines: string[]
  munitions: MunitionChunk[]
  openingTurn: LLMTurnResponse
  victoryHeadline: string
  victorySubheadline: string
  defeatTimeoutHeadline: string
  defeatTimeoutSubheadline: string
  defeatNpcHeadline: string
  defeatNpcSubheadline: string
  survivalChunkDe: string
  survivalChunkFr: string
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

export const SCENE_2B_MUNITIONS: MunitionChunk[] = [
  {
    id: 'hotel-greet',
    tacticalTagFr: 'Saluer / Calmer',
    chunkDe: 'Guten Abend, bitte!',
    meaningFr: "Bonsoir, s'il vous plaît !",
  },
  {
    id: 'hotel-room',
    tacticalTagFr: 'Demander une chambre',
    chunkDe: 'Ich brauche ein Zimmer.',
    meaningFr: "J'ai besoin d'une chambre.",
  },
  {
    id: 'hotel-train',
    tacticalTagFr: 'Expliquer la galère',
    chunkDe: 'Mein Zug ist weg.',
    meaningFr: 'Mon train est parti.',
  },
  {
    id: 'hotel-problem',
    tacticalTagFr: 'Signaler un souci',
    chunkDe: 'Ich habe ein Problem.',
    meaningFr: "J'ai un problème.",
  },
  {
    id: 'hotel-slow',
    tacticalTagFr: 'Faire ralentir',
    chunkDe: 'Langsam, bitte!',
    meaningFr: "Lentement, s'il vous plaît !",
  },
]

export const SCENE_1_CONFIG: SceneConfig = {
  id: 'scene_1_gleis_7',
  timeCode: '23:42',
  title: 'GLEIS 7',
  location: 'BERLIN HAUPTBAHNHOF',
  npcName: 'Herr Weber',
  npcRole: 'DB Sicherheit',
  voicePersona: 'male',
  ctaLabel: 'ENTRER SUR LE QUAI',
  visuals: {
    backgroundUrl: '/assets/bg-gleis7.jpg',
    portraits: {
      calm: '/assets/weber-calm.jpg',
      suspicious: '/assets/weber-suspicious.jpg',
      hostile: '/assets/weber-hostile.jpg',
    },
    hasDistinctMoodPortraits: true,
  },
  durationMs: 90_000,
  initialSuspicion: 35,
  initialBulletTimeCharges: 3,
  bulletTimeSlowFactor: 0.1,
  briefLines: [
    'Votre sac est bloqué près du quai 7. Dernier train dans 90 secondes.',
    'Herr Weber, agent de sécurité à cran, vous barre le passage.',
    'Calmez sa méfiance et passez avant la fermeture des portes.',
  ],
  munitions: SCENE_1_MUNITIONS,
  openingTurn: {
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
  victoryHeadline: 'ACCÈS QUAI 7 DÉBLOQUÉ',
  victorySubheadline:
    'Vous récupérez votre sac et montez dans le dernier train juste avant le coup de sifflet.',
  defeatTimeoutHeadline: '23:43 — DÉPART MANQUÉ',
  defeatTimeoutSubheadline:
    'Les portes automatiques du dernier train se verrouillent sous vos yeux. Quai désert.',
  defeatNpcHeadline: 'INTERPELLATION — POSTE DB',
  defeatNpcSubheadline:
    'La méfiance de Herr Weber a atteint le point de rupture. Il vous escorte hors du quai.',
  survivalChunkDe: 'Bitte, mein Zug fährt jetzt!',
  survivalChunkFr: "Signaler immédiatement l'urgence du départ",
}

export const SCENE_2B_CONFIG: SceneConfig = {
  id: 'scene_2b_hotel',
  timeCode: '00:15',
  title: 'HÔTEL FRIEDRICHSTRASSE',
  location: 'MITTE · RÉCEPTION DE NUIT',
  npcName: 'Frau Vogel',
  npcRole: 'Réception de nuit',
  voicePersona: 'female',
  ctaLabel: 'ENTRER À LA RÉCEPTION',
  visuals: {
    backgroundUrl: '/assets/bg-hotel.jpg',
    portraits: {
      calm: '/assets/vogel-calm.jpg',
      suspicious: '/assets/vogel-calm.jpg',
      hostile: '/assets/vogel-calm.jpg',
    },
    hasDistinctMoodPortraits: false,
  },
  durationMs: 90_000,
  initialSuspicion: 40,
  initialBulletTimeCharges: 3,
  bulletTimeSlowFactor: 0.1,
  briefLines: [
    'Vous avez raté le dernier train. Il est 00:15 dans Berlin.',
    'Frau Vogel, réceptionniste fatiguée et stricte, veut fermer.',
    'Donnez votre nom et obtenez une chambre avant la fermeture.',
  ],
  munitions: SCENE_2B_MUNITIONS,
  openingTurn: {
    dialogue_de: 'Hallo! Wir schließen! Haben Sie reserviert?',
    pivot_word: 'reserviert',
    pivot_hint_fr: 'réservé (une chambre)',
    safe_chunk_de: 'Ich brauche ein Zimmer.',
    risky_chunk_de: 'Tut mir leid, mein Zug ist weg!',
    risky_chunk_hint_fr: 'Dire que votre train est parti',
    suspicion_delta: 0,
    scene_status: 'ongoing',
    scar_detected: {
      triggered: false,
      player_attempt: '',
      native_upgrade_de: '',
      context_fr: '',
    },
  },
  victoryHeadline: 'CHAMBRE 204 OBTENUE',
  victorySubheadline:
    'Frau Vogel soupire, vous tend la clé magnétique et vous laisse enfin souffler pour la nuit.',
  defeatTimeoutHeadline: '00:17 — PORTE VERROUILLÉE',
  defeatTimeoutSubheadline:
    'Frau Vogel tire le rideau métallique de la réception. Retour dans le froid de Friedrichstraße.',
  defeatNpcHeadline: 'REFUS — RÉCEPTION FERMÉE',
  defeatNpcSubheadline:
    'Sans réponse claire en allemand, Frau Vogel refuse la chambre et vous reconduit dehors.',
  survivalChunkDe: 'Ich brauche bitte ein Zimmer!',
  survivalChunkFr: 'Demander poliment une chambre pour la nuit',
}

export function getSceneConfig(sceneId: SceneId): SceneConfig {
  return sceneId === 'scene_2b_hotel' ? SCENE_2B_CONFIG : SCENE_1_CONFIG
}

export function pickOpeningTurn(sceneId: SceneId = 'scene_1_gleis_7'): LLMTurnResponse {
  return getSceneConfig(sceneId).openingTurn
}
