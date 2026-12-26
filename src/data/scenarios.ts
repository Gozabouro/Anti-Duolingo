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
  /** Optional subtle visual tint/filter for placeholder assets (e.g. ICE 942 before art pack). */
  visualFilterClass?: string
}

export interface SceneConfig {
  id: SceneId
  shortLabel: string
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

export const SCENE_2A_MUNITIONS: MunitionChunk[] = [
  {
    id: 'ice-handy',
    tacticalTagFr: 'Gagner du temps',
    chunkDe: 'Moment, mein Handy!',
    meaningFr: 'Un instant, mon téléphone !',
  },
  {
    id: 'ice-ticket',
    tacticalTagFr: 'Montrer son billet',
    chunkDe: 'Hier ist mein Ticket.',
    meaningFr: 'Voici mon billet.',
  },
  {
    id: 'ice-battery',
    tacticalTagFr: 'Expliquer la panne',
    chunkDe: 'Ich habe keinen Akku.',
    meaningFr: "Je n'ai plus de batterie.",
  },
  {
    id: 'ice-destination',
    tacticalTagFr: 'Donner la destination',
    chunkDe: 'Ich fahre nach München.',
    meaningFr: 'Je vais à Munich.',
  },
  {
    id: 'ice-problem',
    tacticalTagFr: 'Désamorcer',
    chunkDe: 'Entschuldigung, ein Problem!',
    meaningFr: 'Excusez-moi, un problème !',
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

export const SCENE_3_MUNITIONS: MunitionChunk[] = [
  {
    id: 'cafe-coffee',
    tacticalTagFr: 'Commander',
    chunkDe: 'Einen Kaffee, bitte.',
    meaningFr: "Un café, s'il vous plaît.",
  },
  {
    id: 'cafe-price',
    tacticalTagFr: 'Demander le prix',
    chunkDe: 'Was kostet das?',
    meaningFr: 'Combien ça coûte ?',
  },
  {
    id: 'cafe-card',
    tacticalTagFr: 'Payer par carte',
    chunkDe: 'Mit Karte, bitte?',
    meaningFr: "Par carte, s'il vous plaît ?",
  },
  {
    id: 'cafe-cash',
    tacticalTagFr: 'Expliquer le blocage',
    chunkDe: 'Ich habe kein Geld.',
    meaningFr: "Je n'ai pas d'argent.",
  },
  {
    id: 'cafe-wifi',
    tacticalTagFr: 'Demander le Wi-Fi',
    chunkDe: 'Gibt es hier WLAN?',
    meaningFr: 'Y a-t-il du Wi-Fi ici ?',
  },
]

export const SCENE_1_CONFIG: SceneConfig = {
  id: 'scene_1_gleis_7',
  shortLabel: 'Gleis 7',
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

export const SCENE_2A_CONFIG: SceneConfig = {
  id: 'scene_2a_ice',
  shortLabel: 'ICE 2A',
  timeCode: '00:05',
  title: 'ICE 942 · WAGEN 4',
  location: 'VERS MUNICH · TRAIN DE NUIT',
  npcName: 'Herr Brandt',
  npcRole: 'Contrôleur DB',
  voicePersona: 'male_conductor',
  ctaLabel: 'ENTRER DANS LE WAGON 4',
  visuals: {
    backgroundUrl: '/assets/bg-gleis7.jpg',
    portraits: {
      calm: '/assets/weber-calm.jpg',
      suspicious: '/assets/weber-calm.jpg',
      hostile: '/assets/weber-calm.jpg',
    },
    hasDistinctMoodPortraits: false,
    visualFilterClass: 'hue-rotate-[18deg] saturate-[0.82] contrast-[1.08]',
  },
  durationMs: 90_000,
  initialSuspicion: 35,
  initialBulletTimeCharges: 3,
  bulletTimeSlowFactor: 0.1,
  briefLines: [
    'Vous avez attrapé le dernier train. Il est 00:05 dans le wagon 4.',
    'Herr Brandt, contrôleur strict et pressé, exige votre billet.',
    'Votre téléphone lâche : évitez l’amende avant le prochain arrêt.',
  ],
  munitions: SCENE_2A_MUNITIONS,
  openingTurn: {
    dialogue_de: 'Guten Abend! Ihr Ticket, bitte!',
    pivot_word: 'Ticket',
    pivot_hint_fr: 'billet de train',
    safe_chunk_de: 'Moment, mein Handy!',
    risky_chunk_de: 'Tut mir leid, mein Handy ist aus!',
    risky_chunk_hint_fr: 'Dire que votre téléphone est éteint',
    suspicion_delta: 0,
    scene_status: 'ongoing',
    scar_detected: {
      triggered: false,
      player_attempt: '',
      native_upgrade_de: '',
      context_fr: '',
    },
  },
  victoryHeadline: 'CONTRÔLE VALIDÉ — WAGON 4',
  victorySubheadline:
    'Herr Brandt hoche la tête, valide votre trajet vers Munich et poursuit sa ronde.',
  defeatTimeoutHeadline: '00:07 — ARRÊT D’URGENCE',
  defeatTimeoutSubheadline:
    'Sans billet vérifié à temps, Herr Brandt dresse une amende et vous fait descendre au prochain arrêt.',
  defeatNpcHeadline: 'CONTRÔLE ÉCHOUÉ — AMENDE DB',
  defeatNpcSubheadline:
    'La méfiance de Herr Brandt a explosé. Il appelle la sécurité ferroviaire du train.',
  survivalChunkDe: 'Entschuldigung, ich habe keinen Akku!',
  survivalChunkFr: "Expliquer vite que vous n'avez plus de batterie",
}

export const SCENE_2B_CONFIG: SceneConfig = {
  id: 'scene_2b_hotel',
  shortLabel: 'Hôtel 2B',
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

export const SCENE_3_CONFIG: SceneConfig = {
  id: 'scene_3_cafe',
  shortLabel: 'Café 3',
  timeCode: '07:30',
  title: 'CAFÉ MITTE',
  location: 'TORSTRASSE · MATIN BERLINOIS',
  npcName: 'Lukas',
  npcRole: 'Barista pressé',
  voicePersona: 'male_barista',
  ctaLabel: 'ENTRER AU CAFÉ MITTE',
  visuals: {
    backgroundUrl: '/assets/bg-hotel.jpg',
    portraits: {
      calm: '/assets/weber-calm.jpg',
      suspicious: '/assets/weber-calm.jpg',
      hostile: '/assets/weber-calm.jpg',
    },
    hasDistinctMoodPortraits: false,
    visualFilterClass: 'sepia-[0.28] hue-rotate-[-12deg] saturate-[1.15] brightness-[1.06]',
  },
  durationMs: 90_000,
  initialSuspicion: 30,
  initialBulletTimeCharges: 3,
  bulletTimeSlowFactor: 0.1,
  briefLines: [
    '07:30. Épuisé après votre nuit berlinoise, vous entrez au Café Mitte.',
    'Lukas, barista pressé devant la file, ne prend que du liquide (Nur Barzahlung).',
    'Commandez, gérez la carte bloquée et obtenez le Wi-Fi avant qu’il perde patience.',
  ],
  munitions: SCENE_3_MUNITIONS,
  openingTurn: {
    dialogue_de: 'Morgen! Was möchten Sie? Schnell, bitte!',
    pivot_word: 'möchten',
    pivot_hint_fr: 'voulez / désirez (poli)',
    safe_chunk_de: 'Einen Kaffee, bitte.',
    risky_chunk_de: 'Einen Kaffee und das WLAN, bitte!',
    risky_chunk_hint_fr: 'Commander un café et demander le Wi-Fi',
    suspicion_delta: 0,
    scene_status: 'ongoing',
    scar_detected: {
      triggered: false,
      player_attempt: '',
      native_upgrade_de: '',
      context_fr: '',
    },
  },
  victoryHeadline: 'CAFÉ SERVI — ACTE 1 TERMINÉ',
  victorySubheadline:
    'Lukas esquisse un sourire, pose votre tasse fumante sur le comptoir et glisse le code Wi-Fi.',
  defeatTimeoutHeadline: '07:32 — FILE IMPATIENTE',
  defeatTimeoutSubheadline:
    'La file derrière vous gronde. Lukas passe au client suivant sans vous servir.',
  defeatNpcHeadline: 'COMPTOIR BLOQUÉ — NUR BAR',
  defeatNpcSubheadline:
    'Lukas lève les yeux au ciel et vous indique la porte. Retour sur le trottoir sans café.',
  survivalChunkDe: 'Einen Kaffee, bitte. Mit Karte?',
  survivalChunkFr: 'Commander un café et demander le paiement par carte',
}

export function getSceneConfig(sceneId: SceneId): SceneConfig {
  if (sceneId === 'scene_3_cafe') return SCENE_3_CONFIG
  if (sceneId === 'scene_2a_ice') return SCENE_2A_CONFIG
  if (sceneId === 'scene_2b_hotel') return SCENE_2B_CONFIG
  return SCENE_1_CONFIG
}

export function pickOpeningTurn(sceneId: SceneId = 'scene_1_gleis_7'): LLMTurnResponse {
  return getSceneConfig(sceneId).openingTurn
}
