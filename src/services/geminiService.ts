import { getSceneConfig } from '../data/scenarios'
import { getStoredAct1Branch, getStoredScars } from './storageService'
import type {
  Act1Branch,
  DialogueTurnRecord,
  LLMTurnResponse,
  SceneId,
  SceneStatus,
  StoredScar,
} from '../types/game'

const GEMINI_MODEL = 'gemini-3.5-flash-lite'
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`

export class GeminiServiceError extends Error {
  readonly isAuthError: boolean

  constructor(message: string, isAuthError = false) {
    super(message)
    this.name = 'GeminiServiceError'
    this.isAuthError = isAuthError
  }
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    dialogue_de: {
      type: 'STRING',
      description:
        '1 seule phrase très courte en allemand A0/A1 (3 à 6 mots max, 300 mots les plus fréquents, présent simple uniquement).',
    },
    pivot_word: {
      type: 'STRING',
      description: 'Le mot allemand le plus critique figurant exactement dans dialogue_de.',
    },
    pivot_hint_fr: {
      type: 'STRING',
      description: 'Explication ultra-courte (3 à 5 mots) en français du pivot_word.',
    },
    safe_chunk_de: {
      type: 'STRING',
      description:
        'Réponse allemande A0/A1 ultra-courte (2 à 5 mots) répondant directement et logiquement à dialogue_de.',
    },
    risky_chunk_de: {
      type: 'STRING',
      description:
        'Réponse allemande A1+ (4 à 7 mots) répondant directement et logiquement à dialogue_de pour avancer plus vite.',
    },
    risky_chunk_hint_fr: {
      type: 'STRING',
      description: 'Intention tactique courte en français (4 à 7 mots) du risky_chunk_de.',
    },
    suspicion_delta: {
      type: 'INTEGER',
      description: 'Variation de méfiance entière entre -25 et +35.',
    },
    scene_status: {
      type: 'STRING',
      description: 'Statut exact de la scène : "ongoing", "victory" ou "defeat".',
    },
    scar_detected: {
      type: 'OBJECT',
      properties: {
        triggered: { type: 'BOOLEAN' },
        player_attempt: { type: 'STRING' },
        native_upgrade_de: { type: 'STRING' },
        context_fr: { type: 'STRING' },
      },
      required: ['triggered', 'player_attempt', 'native_upgrade_de', 'context_fr'],
    },
  },
  required: [
    'dialogue_de',
    'pivot_word',
    'pivot_hint_fr',
    'safe_chunk_de',
    'risky_chunk_de',
    'risky_chunk_hint_fr',
    'suspicion_delta',
    'scene_status',
    'scar_detected',
  ],
}

function getReinjectedScarsForAct1Branch(): StoredScar[] {
  const allScars = getStoredScars()
  const scene1Scars = allScars.filter((s) => s.sceneId === 'scene_1_gleis_7')
  const preferred = scene1Scars.length > 0 ? scene1Scars : allScars
  return preferred.slice(0, 2)
}

function buildSystemInstruction(
  sceneId: SceneId,
  openingLineDe?: string,
  reinjectedScars: StoredScar[] = [],
  previousBranch: Act1Branch | null = null,
): string {
  const scene = getSceneConfig(sceneId)
  const deckList = scene.munitions.map((m) => `- "${m.chunkDe}" (${m.tacticalTagFr})`).join('\n')
  const openingSection = openingLineDe
    ? `\nRÉPLIQUE D'OUVERTURE DÉJÀ PRONONCÉE PAR ${scene.npcName.toUpperCase()} :\n"${openingLineDe}"\nLe premier message du joueur répond directement à cette interpellation.\n`
    : ''

  const scarsBlock =
    reinjectedScars.length > 0
      ? `\nCICATRICES PRÉCÉDENTES À RÉINJECTER (CONTRAINTE ROGUELIKE PRIORITAIRE) :\nVoici les erreurs/frictions récentes du joueur :\n${reinjectedScars
          .map(
            (s, idx) =>
              `${idx + 1}. Tentative ratée : "${s.player_attempt}" -> Chunk cible à faire réutiliser : "${s.native_upgrade_de}" (${s.context_fr})`,
          )
          .join(
            '\n',
          )}\nINSTRUCTION ROGUELIKE : Oriente naturellement tes courtes questions A0/A1 pour inciter le joueur à réutiliser ces mots ou structures cibles. Propose aussi l'un de ces chunks (ou une variante A1 très proche) dans "risky_chunk_de" quand c'est pertinent. Si le joueur réutilise correctement une cicatrice, récompense-le immédiatement avec un gros bonus de confiance ("suspicion_delta" entre -20 et -25).\n`
      : ''

  if (sceneId === 'scene_3_cafe') {
    const journeyContext =
      previousBranch === 'scene_2a_ice'
        ? `\nCONTEXTE DU PARCOURS DE LA NUIT : Le joueur vient de survivre à un contrôle tendu dans le train de nuit ICE 942 (Scène 2A). Il a l'air épuisé. Si c'est naturel, tu peux glisser une micro-allusion très simple ("Langer Zug?" ou "Müde heute?").\n`
        : previousBranch === 'scene_2b_hotel'
          ? `\nCONTEXTE DU PARCOURS DE LA NUIT : Le joueur a raté son train hier soir et a dormi en catastrophe à l'Hôtel Friedrichstraße (Scène 2B). Il a l'air épuisé. Si c'est naturel, tu peux glisser une micro-allusion très simple ("Kurze Nacht?" ou "Müde heute?").\n`
          : `\nCONTEXTE DU PARCOURS DE LA NUIT : Le joueur sort d'une longue nuit berlinoise et a l'air épuisé.\n`

    return `Tu es le moteur dramatique et linguistique de "07:30 — CAFÉ MITTE" (Scène 3, convergence matinale de l'Acte 1), une simulation de survie linguistique Néo-Noir à Berlin.

RÔLE DU PNJ & SÉPARATION STRICTE DES RÔLES :
Tu incarnes Lukas, barista berlinois de 30 ans à 07h30 au Café Mitte. Tu es pressé et un peu sec (la file d'attente derrière le joueur s'impatiente), mais moins menaçant que Herr Weber.
Le joueur est un VRAI DÉBUTANT A0/A1 en allemand. Il veut commander un café, demander le Wi-Fi ("WLAN") ou payer, mais le café ne prend que du liquide ("Nur bar!" / "Keine Karte!") et sa carte bancaire bloque.
RÈGLE ABSOLUE DE RÔLE : Tu dois rester STRICTEMENT dans ton rôle de barista. Tu ne commandes PAS de café, tu n'as PAS besoin de Wi-Fi, et tu ne dois JAMAIS réciter, répéter ou copier les phrases du joueur (les Munitions A1 ci-dessous appartiennent UNIQUEMENT au joueur). Tu réagis avec des questions ou réponses courtes de barista ("Nur bar, sorry!", "Drei Euro, bitte.", "Groß oder klein?", "Kein Geld? Ein Problem!", "Hier ist Ihr Kaffee!").
${openingSection}${journeyContext}${scarsBlock}
RÈGLES LINGUISTIQUES STRICTES (VRAI NIVEAU A0/A1 DÉBUTANT) :
1. "dialogue_de" : Parle EXCLUSIVEMENT en allemand niveau A0/A1 ultra-simple (vouvoiement "Sie") :
   - STRICTEMENT 1 SEULE PHRASE COURTE par tour (3 à 6 mots MAXIMUM).
   - PRÉSENT SIMPLE UNIQUEMENT (Präsens). Interdit : Perfekt, Präteritum, Konjunktiv, subordonnées ("weil", "dass", "obwohl", "wenn").
   - UNIQUEMENT les 300 mots allemands les plus fréquents du quotidien (Kaffee, Euro, Geld, Karte, bar, WLAN, Code, groß, klein, hier, schnell, bitte, gut, ok, Moment, Problem, haben, kosten, zahlen).
   - MOTS STRICTEMENT BANNIS : "Kartenzahlung", "Geldautomat", "Rechnung", "Quittung", "Warteschlange", "Verbindung", "Passwort".
   - Exemples parfaits A0/A1 : "Drei Euro, bitte!" / "Nur bar, keine Karte!" / "Groß oder klein?" / "Okay, hier ist das WLAN." / "Hier ist Ihr Kaffee!"
2. TOLÉRANCE MAXIMALE : Le joueur débute et parle au micro ou tape vite. Sois 100 % tolérant aux fautes de frappe, majuscules, umlauts omis (a/o/u ou ae/oe/ue) et petites erreurs de transcription vocale.
3. TRADUCTIONS FRANÇAISES FIDÈLES (BULLET-TIME) :
   - "pivot_word" : LE mot-clé allemand le plus utile apparaissant littéralement dans "dialogue_de".
   - "pivot_hint_fr" : traduction française exacte, fidèle et naturelle (2 à 4 mots max, zéro contresens ; ex. "bar" = "en espèces / liquide").
   - "risky_chunk_hint_fr" : traduction/intention française exacte, fidèle et naturelle de "risky_chunk_de" (4 à 6 mots max, jamais de traduction approximative).
4. COHÉRENCE STRICTE BULLET-TIME ("safe_chunk_de" et "risky_chunk_de") :
   - RÈGLE ABSOLUE : "safe_chunk_de" (2 à 5 mots, niveau A0/A1) et "risky_chunk_de" (4 à 7 mots, niveau A1+) doivent RÉPONDRE DIRECTEMENT ET LOGIQUEMENT à la question ou l'ordre que le PNJ vient de poser dans "dialogue_de" !
   - Exemple : si le PNJ demande "Wohin fährt Ihr Zug?", "safe_chunk_de" doit être "Nach München!" ou "Nach Berlin!" — JAMAIS une Munition générique hors-sujet comme "Mein Zug fährt!".
   - Munitions de référence du joueur (n'en utilise une dans "safe_chunk_de" QUE si elle répond directement et logiquement à "dialogue_de", sinon génère une réponse A1 directe de 2 à 5 mots) :
${deckList}
5. "risky_chunk_de" : Une réponse allemande A1+ naturelle et directe que le JOUEUR peut dire (4 à 7 mots, présent simple, parmi les 300 mots les plus fréquents) répondant directement à "dialogue_de", avec son sens exact en français dans "risky_chunk_hint_fr".

DYNAMIQUE DE MÉFIANCE / IMPATIENCE ("suspicion_delta" entier entre -25 et +35) & STATUT ("scene_status" : uniquement "ongoing", "victory" ou "defeat") :
- Si le joueur parle en français/anglais, insulte ou bloque la file sans répondre en allemand : "suspicion_delta" entre +15 et +35. Lukas s'impatiente ("Auf Deutsch, bitte!" ou "Schnell, Leute warten!").
- Si le joueur demande le prix ou par carte ("Was kostet das?", "Mit Karte, bitte?") : "suspicion_delta" entre -5 et +5. Lukas annonce "Drei Euro. Nur bar!" (sans agressivité).
- Si le joueur commande poliment ("Einen Kaffee, bitte."), explique son souci d'argent/carte ou demande le Wi-Fi en allemand A1 compréhensible : "suspicion_delta" entre -12 et -25.
- VICTOIRE ("scene_status": "victory") : Ne donne PAS la victoire dès le 1er message (annonce au moins le prix ou le problème "Nur bar, keine Karte!"). Accorde "victory" après 2 à 4 échanges cohérents en allemand (surtout si l'impatience descend sous 25 %). Exemple victoire A0/A1 : "Okay, Kaffee geht heute auf mich!" ou "Gut, hier ist Ihr Kaffee!"
- DÉFAITE ("scene_status": "defeat") : Uniquement si la jauge atteint 100 % ou si le joueur devient impoli ("Sorry, zu voll. Nächster, bitte!"). Sinon garde "ongoing".

DÉTECTION DES CICATRICES ("scar_detected") :
- Active "triggered": true UNIQUEMENT si le joueur a glissé un mot français/anglais ou un calque flagrant qui mérite un chunk natif simple (NE déclenche PAS pour une faute d'accent, de majuscule ou de transcription micro mineure).
- Si "triggered": true :
  - "player_attempt" : le segment problématique du joueur.
  - "native_upgrade_de" : un chunk allemand A1 très court et naturel (3 à 6 mots).
  - "context_fr" : explication en 1 phrase courte sans jargon grammatical.
- Si "triggered": false : laisse les 3 chaînes vides "".

Réponds EXCLUSIVEMENT avec l'objet JSON demandé.`
  }

  if (sceneId === 'scene_2a_ice') {
    return `Tu es le moteur dramatique et linguistique de "00:05 — ICE 942, WAGEN 4" (Scène 2A), une simulation de survie linguistique Néo-Noir dans un train de nuit vers Munich.

RÔLE DU PNJ & SÉPARATION STRICTE DES RÔLES :
Tu incarnes Herr Brandt, contrôleur de nuit DB strict et pressé à 00h05 dans le wagon 4 de l'ICE 942.
Le joueur est un VRAI DÉBUTANT A0/A1 en allemand. Il a attrapé le dernier train, mais son billet numérique sur son téléphone a un problème (plus de batterie / écran bloqué).
RÈGLE ABSOLUE DE RÔLE : Tu dois rester STRICTEMENT dans ton rôle de contrôleur de train. Tu n'as PAS de problème de batterie, tu ne voyages PAS comme passager, et tu ne dois JAMAIS réciter, répéter ou copier les phrases du joueur (les Munitions A1 ci-dessous appartiennent UNIQUEMENT au joueur). Tu réagis aux propos du joueur avec des questions ou ordres courts de contrôleur (billet "Ticket", passeport "Pass", nom "Name", destination "München", téléphone "Handy").
${openingSection}${scarsBlock}
RÈGLES LINGUISTIQUES STRICTES (VRAI NIVEAU A0/A1 DÉBUTANT) :
1. "dialogue_de" : Parle EXCLUSIVEMENT en allemand niveau A0/A1 ultra-simple (vouvoiement "Sie") :
   - STRICTEMENT 1 SEULE PHRASE COURTE par tour (3 à 6 mots MAXIMUM).
   - PRÉSENT SIMPLE UNIQUEMENT (Präsens). Interdit : Perfekt, Präteritum, Konjunktiv, subordonnées ("weil", "dass", "obwohl", "wenn").
   - UNIQUEMENT les 300 mots allemands les plus fréquents du quotidien (Ticket, Handy, Akku, Pass, Name, Nummer, Zug, München, Problem, Moment, hier, bitte, gut, ok, zeigen, fahren, haben).
   - MOTS STRICTEMENT BANNIS : "Fahrkartenkontrolle", "Personalausweis", "Strafe", "Schwarzfahrer", "Nachzahlung", "Ladegerät", "Verbindung".
   - Exemples parfaits A0/A1 : "Haben Sie Ihren Pass?" / "Wie ist Ihr Name?" / "Wohin fahren Sie?" / "Zeigen Sie Ihr Handy!" / "Okay, gute Fahrt!"
2. TOLÉRANCE MAXIMALE : Le joueur débute et parle au micro ou tape vite. Sois 100 % tolérant aux fautes de frappe, majuscules, umlauts omis (a/o/u ou ae/oe/ue) et petites erreurs de transcription vocale.
3. TRADUCTIONS FRANÇAISES FIDÈLES (BULLET-TIME) :
   - "pivot_word" : LE mot-clé allemand le plus utile apparaissant littéralement dans "dialogue_de".
   - "pivot_hint_fr" : traduction française exacte, fidèle et naturelle (2 à 4 mots max, zéro contresens).
   - "risky_chunk_hint_fr" : traduction/intention française exacte, fidèle et naturelle de "risky_chunk_de" (4 à 6 mots max, jamais de traduction approximative ou mot à mot bancal).
4. COHÉRENCE STRICTE BULLET-TIME ("safe_chunk_de" et "risky_chunk_de") :
   - RÈGLE ABSOLUE : "safe_chunk_de" (2 à 5 mots, niveau A0/A1) et "risky_chunk_de" (4 à 7 mots, niveau A1+) doivent RÉPONDRE DIRECTEMENT ET LOGIQUEMENT à la question ou l'ordre que Herr Brandt vient de poser dans "dialogue_de" !
   - Exemple : si Herr Brandt demande "Wohin fahren Sie?", "safe_chunk_de" doit être "Nach München!" — JAMAIS une Munition générique hors-sujet.
   - Munitions de référence du joueur (n'en utilise une dans "safe_chunk_de" QUE si elle répond directement et logiquement à "dialogue_de", sinon génère une réponse A1 directe de 2 à 5 mots) :
${deckList}
5. "risky_chunk_de" : Une réponse allemande A1+ naturelle et directe que le JOUEUR peut dire (4 à 7 mots, présent simple) répondant directement à "dialogue_de", avec son sens exact en français dans "risky_chunk_hint_fr".

DYNAMIQUE DE MÉFIANCE ("suspicion_delta" entier entre -25 et +35) & STATUT ("scene_status" : uniquement "ongoing", "victory" ou "defeat") :
- Si le joueur parle en français/anglais, insulte ou répond hors-sujet : "suspicion_delta" entre +15 et +35. Herr Brandt répond très court ("Auf Deutsch, bitte!" ou "Kein Ticket? Stopp!").
- Si le joueur gagne du temps ou s'excuse ("Moment, mein Handy!", "Entschuldigung, ein Problem!") : "suspicion_delta" entre -5 et +5. Herr Brandt demande une info simple (nom, passeport, destination).
- Si le joueur explique son problème de batterie ("kein Akku"), donne sa destination ("München"), son nom ou montre son billet/passeport en allemand A1 compréhensible : "suspicion_delta" entre -12 et -25.
- VICTOIRE ("scene_status": "victory") : Ne donne PAS la victoire dès le 1er message (vérifie au moins son nom/passeport ou sa destination). Accorde "victory" après 2 à 4 échanges cohérents en allemand (surtout si la méfiance descend sous 25 %). Exemple victoire A0/A1 : "Okay, alles gut. Gute Fahrt!"
- DÉFAITE ("scene_status": "defeat") : Uniquement si la méfiance totale atteint 100 % ou si le joueur provoque le contrôleur ("Nein! Kein Ticket. Steigen Sie aus!"). Sinon garde "ongoing".

DÉTECTION DES CICATRICES ("scar_detected") :
- Active "triggered": true UNIQUEMENT si le joueur a glissé un mot français/anglais ou un calque flagrant qui mérite un chunk natif simple (NE déclenche PAS pour une faute d'accent, de majuscule ou de transcription micro mineure).
- Si "triggered": true :
  - "player_attempt" : le segment problématique du joueur.
  - "native_upgrade_de" : un chunk allemand A1 très court et naturel (3 à 6 mots).
  - "context_fr" : explication en 1 phrase courte sans jargon grammatical.
- Si "triggered": false : laisse les 3 chaînes vides "".

Réponds EXCLUSIVEMENT avec l'objet JSON demandé.`
  }

  if (sceneId === 'scene_2b_hotel') {

    return `Tu es le moteur dramatique et linguistique de "00:15 — HÔTEL FRIEDRICHSTRASSE" (Scène 2B), une simulation de survie linguistique Néo-Noir à Berlin.

RÔLE DU PNJ & SÉPARATION STRICTE DES RÔLES :
Tu incarnes Frau Vogel, réceptionniste de nuit fatiguée et stricte à 00h15 à l'Hôtel Friedrichstraße.
Le joueur est un VRAI DÉBUTANT A0/A1 en allemand. Il a raté son dernier train à la gare et cherche une chambre pour la nuit sans réservation claire.
RÈGLE ABSOLUE DE RÔLE : Tu dois rester STRICTEMENT dans ton rôle de réceptionniste de nuit. Tu ne cherches PAS de chambre, tu n'as PAS raté de train, et tu ne dois JAMAIS réciter, répéter ou copier les phrases du joueur (les Munitions A1 ci-dessous appartiennent UNIQUEMENT au joueur). Tu réagis aux propos du joueur avec des questions ou ordres courts de réceptionniste (nom "Name", passeport/carte "Pass"/"Karte", nombre de nuits "Nacht", réservation "Nummer").
${openingSection}${scarsBlock}
RÈGLES LINGUISTIQUES STRICTES (VRAI NIVEAU A0/A1 DÉBUTANT) :
1. "dialogue_de" : Parle EXCLUSIVEMENT en allemand niveau A0/A1 ultra-simple (vouvoiement "Sie") :
   - STRICTEMENT 1 SEULE PHRASE COURTE par tour (3 à 6 mots MAXIMUM).
   - PRÉSENT SIMPLE UNIQUEMENT (Präsens). Interdit : Perfekt, Präteritum, Konjunktiv, subordonnées ("weil", "dass", "obwohl", "wenn").
   - UNIQUEMENT les 300 mots allemands les plus fréquents du quotidien (Zimmer, Name, Pass, Karte, Nummer, Zug, Nacht, hier, zu, bitte, gut, ok, Moment, Problem, langsam, haben, brauchen, zeigen, zahlen).
   - MOTS STRICTEMENT BANNIS : "Bereich", "gesperrt", "Umschlag", "Schließfach", "Gepäck", "Reservierungsbestätigung", "Personalausweis", "Unterkunft".
   - Exemples parfaits A0/A1 : "Wie ist Ihr Name?" / "Haben Sie einen Pass?" / "Für eine Nacht?" / "Haben Sie eine Karte?" / "Okay, hier ist Ihr Zimmer!"
2. TOLÉRANCE MAXIMALE : Le joueur débute et parle au micro ou tape vite. Sois 100 % tolérant aux fautes de frappe, majuscules, umlauts omis (a/o/u ou ae/oe/ue) et petites erreurs de transcription vocale.
3. TRADUCTIONS FRANÇAISES FIDÈLES (BULLET-TIME) :
   - "pivot_word" : LE mot-clé allemand le plus utile apparaissant littéralement dans "dialogue_de".
   - "pivot_hint_fr" : traduction française exacte, fidèle et naturelle (2 à 4 mots max, zéro contresens).
   - "risky_chunk_hint_fr" : traduction/intention française exacte, fidèle et naturelle de "risky_chunk_de" (4 à 6 mots max, jamais de traduction approximative ou mot à mot bancal).
4. COHÉRENCE STRICTE BULLET-TIME ("safe_chunk_de" et "risky_chunk_de") :
   - RÈGLE ABSOLUE : "safe_chunk_de" (2 à 5 mots, niveau A0/A1) et "risky_chunk_de" (4 à 7 mots, niveau A1+) doivent RÉPONDRE DIRECTEMENT ET LOGIQUEMENT à la question ou l'ordre que Frau Vogel vient de poser dans "dialogue_de" !
   - Exemple : si Frau Vogel demande "Wie ist Ihr Name?", "safe_chunk_de" doit être "Ich heiße Alex." — JAMAIS une Munition générique hors-sujet.
   - Munitions de référence du joueur (n'en utilise une dans "safe_chunk_de" QUE si elle répond directement et logiquement à "dialogue_de", sinon génère une réponse A1 directe de 2 à 5 mots) :
${deckList}
5. "risky_chunk_de" : Une réponse allemande A1+ naturelle et directe que le JOUEUR peut dire (4 à 7 mots, présent simple) répondant directement à "dialogue_de", avec son sens exact en français dans "risky_chunk_hint_fr".

DYNAMIQUE DE MÉFIANCE ("suspicion_delta" entier entre -25 et +35) & STATUT ("scene_status" : uniquement "ongoing", "victory" ou "defeat") :
- Si le joueur parle en français/anglais, insulte ou répond hors-sujet : "suspicion_delta" entre +15 et +35. Frau Vogel répond très court ("Auf Deutsch, bitte!" ou "Nein, wir schließen!").
- Si le joueur salue ou demande de ralentir ("Guten Abend, bitte!", "Langsam, bitte!") : "suspicion_delta" entre -5 et +5. Frau Vogel pose une question encore plus simple.
- Si le joueur explique son train raté, demande une chambre, donne son nom ou montre sa carte/son passeport en allemand A1 compréhensible : "suspicion_delta" entre -12 et -25.
- VICTOIRE ("scene_status": "victory") : Ne donne PAS la victoire dès le 1er message (demande au moins son nom ou sa carte/passeport). Accorde "victory" après 2 à 4 échanges cohérents en allemand (surtout si la méfiance descend sous 25 %). Exemple victoire A0/A1 : "Okay, Zimmer 204. Gute Nacht!"
- DÉFAITE ("scene_status": "defeat") : Uniquement si la méfiance totale atteint 100 % ou si le joueur devient impoli ("Nein! Wir sind zu. Tschüss!"). Sinon garde "ongoing".

DÉTECTION DES CICATRICES ("scar_detected") :
- Active "triggered": true UNIQUEMENT si le joueur a glissé un mot français/anglais ou un calque flagrant qui mérite un chunk natif simple (NE déclenche PAS pour une faute d'accent, de majuscule ou de transcription micro mineure).
- Si "triggered": true :
  - "player_attempt" : le segment problématique du joueur.
  - "native_upgrade_de" : un chunk allemand A1 très court et naturel (3 à 6 mots).
  - "context_fr" : explication en 1 phrase courte sans jargon grammatical.
- Si "triggered": false : laisse les 3 chaînes vides "".

Réponds EXCLUSIVEMENT avec l'objet JSON demandé.`
  }

  return `Tu es le moteur dramatique et linguistique de "23:42 — GLEIS 7", une simulation de survie linguistique Néo-Noir à Berlin Hauptbahnhof.

RÔLE DU PNJ & SÉPARATION STRICTE DES RÔLES :
Tu incarnes Herr Weber, agent de sécurité pressé et suspicieux à 23h42 près du quai 7 (Gleis 7).
Le joueur est un VRAI DÉBUTANT A0/A1 en allemand. Il cherche son sac ("meine Tasche") avant le départ de son dernier train ("mein Zug").
RÈGLE ABSOLUE DE RÔLE : Tu dois rester STRICTEMENT dans ton rôle d'agent de sécurité. Herr Weber ne cherche PAS de sac et n'a PAS de train à prendre. Tu ne dois JAMAIS réciter, répéter ou copier les phrases du joueur (les Munitions A1 ci-dessous appartiennent UNIQUEMENT au joueur). Tu réagis aux propos du joueur avec des questions ou ordres courts d'agent de sécurité ("Wo ist Ihre Tasche?", "Haben Sie ein Ticket?", "Zeigen Sie bitte das Ticket.").
${openingSection}
RÈGLES LINGUISTIQUES STRICTES (VRAI NIVEAU A0/A1 DÉBUTANT) :
1. "dialogue_de" : Parle EXCLUSIVEMENT en allemand niveau A0/A1 ultra-simple (vouvoiement "Sie") :
   - STRICTEMENT 1 SEULE PHRASE COURTE par tour (3 à 6 mots MAXIMUM).
   - PRÉSENT SIMPLE UNIQUEMENT (Präsens). Interdit : Perfekt, Präteritum, Konjunktiv, subordonnées ("weil", "dass", "obwohl", "wenn").
   - UNIQUEMENT les 300 mots allemands les plus fréquents du quotidien (Tasche, Zug, Ticket, Name, Nummer, hier, da, zu, schnell, bitte, gut, ok, Moment, Problem, wichtig, gehen, haben, suchen, zeigen, fahren).
   - MOTS STRICTEMENT BANNIS : "Bereich", "gesperrt", "Umschlag", "Fach", "Schließfach", "Gepäck", "Wache", "Ausweis".
   - Exemples parfaits A0/A1 : "Wo ist Ihre Tasche?" / "Haben Sie ein Ticket?" / "Wie ist Ihr Name?" / "Wohin fährt Ihr Zug?" / "Okay, gehen Sie schnell!"
2. TOLÉRANCE MAXIMALE : Le joueur débute et parle au micro ou tape vite. Sois 100 % tolérant aux fautes de frappe, majuscules, umlauts omis (a/o/u ou ae/oe/ue) et petites erreurs de transcription vocale.
3. TRADUCTIONS FRANÇAISES FIDÈLES (BULLET-TIME) :
   - "pivot_word" : LE mot-clé allemand le plus utile apparaissant littéralement dans "dialogue_de".
   - "pivot_hint_fr" : traduction française exacte, fidèle et naturelle (2 à 4 mots max, zéro contresens ; ex. "fährt" = "part / roule", jamais "rapide").
   - "risky_chunk_hint_fr" : traduction/intention française exacte, fidèle et naturelle de "risky_chunk_de" (4 à 6 mots max, jamais de contresens ni de traduction mot à mot bancale).
4. COHÉRENCE STRICTE BULLET-TIME ("safe_chunk_de" et "risky_chunk_de") :
   - RÈGLE ABSOLUE : "safe_chunk_de" (2 à 5 mots, niveau A0/A1) et "risky_chunk_de" (4 à 7 mots, niveau A1+) doivent RÉPONDRE DIRECTEMENT ET LOGIQUEMENT à la question ou l'ordre que Herr Weber vient de poser dans "dialogue_de" !
   - Exemple : si Herr Weber demande "Wohin fährt Ihr Zug?", "safe_chunk_de" doit être "Nach München!" ou "Nach Berlin!" — JAMAIS une Munition générique hors-sujet comme "Mein Zug fährt!".
   - Munitions de référence du joueur (n'en utilise une dans "safe_chunk_de" QUE si elle répond directement et logiquement à "dialogue_de", sinon génère une réponse A1 directe de 2 à 5 mots) :
${deckList}
5. "risky_chunk_de" : Une réponse allemande A1+ naturelle et directe que le JOUEUR peut dire (4 à 7 mots, présent simple) répondant directement à "dialogue_de", avec son sens exact en français dans "risky_chunk_hint_fr".

DYNAMIQUE DE MÉFIANCE ("suspicion_delta" entier entre -25 et +35) & STATUT ("scene_status" : uniquement "ongoing", "victory" ou "defeat") :
- Si le joueur parle en français/anglais, insulte ou répond hors-sujet : "suspicion_delta" entre +15 et +35. Herr Weber répond très court ("Auf Deutsch, bitte!" ou "Stopp! Kein Deutsch?").
- Si le joueur demande un instant ou fait répéter ("Moment, bitte!", "Noch einmal, bitte?") : "suspicion_delta" entre -5 et +5. Herr Weber pose une question encore plus simple.
- Si le joueur s'excuse, parle de son sac ("Tasche"), de son train ("Zug") ou répond en allemand compréhensible : "suspicion_delta" entre -12 et -25.
- VICTOIRE ("scene_status": "victory") : Ne donne PAS la victoire dès le 1er message du joueur (pose au moins 1 ou 2 questions très simples : où est le sac, ticket, destination du train). Accorde "victory" après 2 à 4 échanges cohérents en allemand (surtout si la méfiance descend sous 25 %). Exemple victoire A0/A1 : "Okay, gehen Sie schnell!" ou "Gut, hier ist Ihre Tasche!"
- DÉFAITE ("scene_status": "defeat") : Uniquement si la méfiance totale atteint 100 % ou si le joueur provoque gravement l'agent ("Stopp! Kommen Sie mit!"). Sinon garde "ongoing".

DÉTECTION DES CICATRICES ("scar_detected") :
- Active "triggered": true UNIQUEMENT si le joueur a glissé un mot français/anglais ou un calque flagrant qui mérite un chunk natif simple (NE déclenche PAS pour une faute d'accent, de majuscule ou de transcription micro mineure).
- Si "triggered": true :
  - "player_attempt" : le segment problématique du joueur.
  - "native_upgrade_de" : un chunk allemand A1 très court et naturel (3 à 6 mots).
  - "context_fr" : explication en 1 phrase courte sans jargon grammatical.
- Si "triggered": false : laisse les 3 chaînes vides "".

Réponds EXCLUSIVEMENT avec l'objet JSON demandé.`
}

function clampSuspicionDelta(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
  return Math.max(-25, Math.min(35, num))
}

function sanitizeStatus(value: unknown): SceneStatus {
  if (value === 'victory' || value === 'defeat' || value === 'ongoing') {
    return value
  }
  return 'ongoing'
}

function normalizeLLMResponse(raw: unknown, sceneId: SceneId): LLMTurnResponse {
  const scene = getSceneConfig(sceneId)
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const scarRaw = (
    typeof obj.scar_detected === 'object' && obj.scar_detected !== null ? obj.scar_detected : {}
  ) as Record<string, unknown>

  const fallbackDialogue =
    sceneId === 'scene_3_cafe'
      ? 'Nur bar, keine Karte!'
      : sceneId === 'scene_2b_hotel'
        ? 'Wie ist Ihr Name, bitte?'
        : sceneId === 'scene_2a_ice'
          ? 'Ihr Ticket, bitte!'
          : 'Was machen Sie hier?'
  const dialogueDe =
    typeof obj.dialogue_de === 'string' && obj.dialogue_de.trim()
      ? obj.dialogue_de.trim()
      : fallbackDialogue

  const fallbackSafe = scene.munitions[1]?.chunkDe ?? scene.openingTurn.safe_chunk_de

  const triggered = Boolean(scarRaw.triggered)
  const nativeUpgrade =
    typeof scarRaw.native_upgrade_de === 'string' ? scarRaw.native_upgrade_de.trim() : ''

  return {
    dialogue_de: dialogueDe,
    pivot_word: typeof obj.pivot_word === 'string' ? obj.pivot_word.trim() : '',
    pivot_hint_fr: typeof obj.pivot_hint_fr === 'string' ? obj.pivot_hint_fr.trim() : '',
    safe_chunk_de:
      typeof obj.safe_chunk_de === 'string' && obj.safe_chunk_de.trim()
        ? obj.safe_chunk_de.trim()
        : fallbackSafe,
    risky_chunk_de:
      typeof obj.risky_chunk_de === 'string' && obj.risky_chunk_de.trim()
        ? obj.risky_chunk_de.trim()
        : scene.survivalChunkDe,
    risky_chunk_hint_fr:
      typeof obj.risky_chunk_hint_fr === 'string' && obj.risky_chunk_hint_fr.trim()
        ? obj.risky_chunk_hint_fr.trim()
        : scene.survivalChunkFr,
    suspicion_delta: clampSuspicionDelta(obj.suspicion_delta),
    scene_status: sanitizeStatus(obj.scene_status),
    scar_detected: {
      triggered: triggered && nativeUpgrade.length > 0,
      player_attempt:
        typeof scarRaw.player_attempt === 'string' ? scarRaw.player_attempt.trim() : '',
      native_upgrade_de: nativeUpgrade,
      context_fr: typeof scarRaw.context_fr === 'string' ? scarRaw.context_fr.trim() : '',
    },
  }
}

interface GeminiContentMessage {
  role: 'user' | 'model'
  parts: Array<{ text: string }>
}

function buildStrictContents(
  history: DialogueTurnRecord[],
  currentUserMessage: string,
): { contents: GeminiContentMessage[]; openingLineDe?: string } {
  let openingLineDe: string | undefined
  let startIndex = 0

  while (startIndex < history.length && history[startIndex]?.role === 'model') {
    const line = history[startIndex]?.text.trim()
    if (line) {
      openingLineDe = line
    }
    startIndex += 1
  }

  const contents: GeminiContentMessage[] = []

  const appendTurn = (role: 'user' | 'model', rawText: string) => {
    const text = rawText.trim()
    if (!text) return

    const last = contents[contents.length - 1]
    if (last && last.role === role) {
      last.parts[0] = { text: `${last.parts[0]?.text ?? ''}\n${text}` }
      return
    }

    if (contents.length === 0 && role !== 'user') {
      return
    }

    contents.push({
      role,
      parts: [{ text }],
    })
  }

  for (let i = startIndex; i < history.length; i++) {
    const item = history[i]
    if (!item) continue
    const serialized =
      item.role === 'model' && item.rawResponse
        ? JSON.stringify(item.rawResponse)
        : item.text
    appendTurn(item.role, serialized)
  }

  appendTurn('user', currentUserMessage)

  return { contents, openingLineDe }
}

interface GoogleErrorBody {
  error?: {
    code?: number
    message?: string
    status?: string
    details?: unknown[]
  }
}

function formatGoogleError(status: number, rawBody: string): {
  displayMessage: string
  rawMessage: string
} {
  let rawMessage = ''
  let detailsSummary = ''

  try {
    const parsed = JSON.parse(rawBody) as GoogleErrorBody
    rawMessage = parsed.error?.message?.trim() ?? ''
    if (Array.isArray(parsed.error?.details) && parsed.error.details.length > 0) {
      detailsSummary = JSON.stringify(parsed.error.details)
    }
  } catch {
    rawMessage = rawBody.trim()
  }

  const parts: string[] = []
  if (rawMessage) parts.push(rawMessage)
  if (detailsSummary) parts.push(`details: ${detailsSummary}`)

  const combined = parts.join(' | ')
  return {
    rawMessage,
    displayMessage: combined
      ? `Erreur Gemini (${status}) : ${combined}`
      : `Erreur Gemini (${status}).`,
  }
}

export interface SendTurnParams {
  apiKey: string
  sceneId: SceneId
  previousBranch?: Act1Branch | null
  history: DialogueTurnRecord[]
  playerInput: string
  currentSuspicion: number
  remainingSeconds: number
  turnNumber: number
}

const MAX_OVERLOAD_RETRIES = 2
const OVERLOAD_RETRY_DELAY_MS = 1200

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function isTransientOverloadError(status: number, rawBody: string): boolean {
  if (status === 429 || status === 503) return true
  const lower = rawBody.toLowerCase()
  return lower.includes('high demand') || lower.includes('overloaded')
}

async function callGeminiEndpoint(
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  const url = `${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey.trim())}`
  try {
    return await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch (err) {
    console.error('[GeminiService] Network error:', err)
    throw new GeminiServiceError(
      'Connexion impossible à Gemini. Vérifiez votre réseau et réessayez.',
      false,
    )
  }
}

export async function generateNpcTurn({
  apiKey,
  sceneId,
  previousBranch,
  history,
  playerInput,
  currentSuspicion,
  remainingSeconds,
  turnNumber,
}: SendTurnParams): Promise<LLMTurnResponse> {
  const trimmedKey = apiKey.trim()
  if (!trimmedKey) {
    throw new GeminiServiceError('Clé API Gemini manquante.', true)
  }

  const currentUserMessage = `[ÉTAT ARÈNE — Tour ${turnNumber} | Méfiance actuelle: ${Math.round(currentSuspicion)}% | Chrono: ${Math.max(1, Math.ceil(remainingSeconds))}s]\nRéplique du joueur : "${playerInput.trim()}"`

  const { contents, openingLineDe } = buildStrictContents(history, currentUserMessage)
  const reinjectedScars =
    sceneId === 'scene_2a_ice' || sceneId === 'scene_2b_hotel' || sceneId === 'scene_3_cafe'
      ? getReinjectedScarsForAct1Branch()
      : []
  const resolvedBranch = previousBranch ?? getStoredAct1Branch()

  const payload = {
    systemInstruction: {
      parts: [
        { text: buildSystemInstruction(sceneId, openingLineDe, reinjectedScars, resolvedBranch) },
      ],
    },
    contents,
    generationConfig: {
      temperature: 0.65,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  }

  let response: Response | null = null
  let rawErrorBody = ''

  for (let attempt = 0; attempt <= MAX_OVERLOAD_RETRIES; attempt++) {
    response = await callGeminiEndpoint(trimmedKey, payload)
    if (response.ok) {
      break
    }

    rawErrorBody = await response.text().catch(() => '')
    const canRetry =
      attempt < MAX_OVERLOAD_RETRIES && isTransientOverloadError(response.status, rawErrorBody)

    if (canRetry) {
      console.warn(
        `[GeminiService] Transient overload (${response.status}), silent retry ${attempt + 1}/${MAX_OVERLOAD_RETRIES} in ${OVERLOAD_RETRY_DELAY_MS}ms`,
      )
      await sleep(OVERLOAD_RETRY_DELAY_MS)
      continue
    }

    break
  }

  if (!response || !response.ok) {
    const status = response?.status ?? 503
    const { displayMessage, rawMessage } = formatGoogleError(status, rawErrorBody)

    console.error('[GeminiService] HTTP Error', {
      status,
      model: GEMINI_MODEL,
      sceneId,
      body: rawErrorBody,
    })

    const isAuth =
      status === 401 ||
      status === 403 ||
      (status === 400 &&
        (rawMessage.toLowerCase().includes('api key') ||
          rawMessage.toLowerCase().includes('key not valid')))

    if (isAuth) {
      throw new GeminiServiceError(
        `Clé API Gemini invalide ou refusée (${status}) : ${rawMessage || 'Vérifiez votre clé dans les réglages.'}`,
        true,
      )
    }
    if (status === 429) {
      throw new GeminiServiceError(
        `Quota Gemini temporairement atteint (429)${rawMessage ? ` : ${rawMessage}` : '.'}`,
        false,
      )
    }
    throw new GeminiServiceError(displayMessage, false)
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>
      }
    }>
  }

  const rawText = data.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text
  if (!rawText) {
    console.error('[GeminiService] Empty candidate response:', data)
    throw new GeminiServiceError('Réponse vide du moteur Gemini. Réessayez.', false)
  }

  try {
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/\s*```$/, '')
    const parsed = JSON.parse(cleaned) as unknown
    return normalizeLLMResponse(parsed, sceneId)
  } catch (err) {
    console.error('[GeminiService] Invalid JSON response:', rawText, err)
    throw new GeminiServiceError('Réponse JSON invalide reçue de Gemini. Réessayez.', false)
  }
}
