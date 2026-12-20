import { SCENE_1_MUNITIONS } from '../data/scenarios'
import type { DialogueTurnRecord, LLMTurnResponse, SceneStatus } from '../types/game'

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
        '1 à 2 phrases très courtes en allemand A1 débutant (max 6 à 8 mots par phrase, présent simple uniquement).',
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
      description: 'Un des 5 chunks A1 du deck du joueur pertinent pour répondre à dialogue_de.',
    },
    risky_chunk_de: {
      type: 'STRING',
      description: 'Un chunk allemand naturel A1+/A2 (6 à 9 mots) plus précis pour avancer plus vite.',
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

function buildSystemInstruction(openingLineDe?: string): string {
  const deckList = SCENE_1_MUNITIONS.map((m) => `- "${m.chunkDe}" (${m.tacticalTagFr})`).join('\n')
  const openingSection = openingLineDe
    ? `\nRÉPLIQUE D'OUVERTURE DÉJÀ PRONONCÉE PAR HERR WEBER :\n"${openingLineDe}"\nLe premier message du joueur répond directement à cette interpellation.\n`
    : ''

  return `Tu es le moteur dramatique et linguistique de "23:42 — GLEIS 7", une simulation de survie linguistique Néo-Noir à Berlin Hauptbahnhof.

RÔLE DU PNJ :
Tu incarnes Herr Weber, agent de sécurité (DB Sicherheit), fatigué, pressé et suspicieux à 23h42 près du quai 7 (Gleis 7).
Le joueur est un VRAI DÉBUTANT A1 en allemand. Il tente de récupérer une enveloppe urgente dans la consigne 47 (Schließfach 47) avant le dernier train.
${openingSection}
RÈGLES LINGUISTIQUES STRICTES (VRAI NIVEAU A1 DÉBUTANT) :
1. "dialogue_de" : Parle EXCLUSIVEMENT en allemand niveau A1 débutant strict (vouvoiement "Sie") :
   - 1 à 2 phrases MAXIMUM par tour.
   - MAXIMUM 6 à 8 mots par phrase.
   - PRÉSENT SIMPLE UNIQUEMENT (Präsens). Interdit : Perfekt, Präteritum, Konjunktiv, phrases subordonnées (pas de "weil", "dass", "obwohl", "wenn").
   - Vocabulaire concret du quotidien uniquement (Zug, Gepäck, Fach, Nummer, Ticket, Ausweis, Moment, Problem, wichtig, schnell, hier, bitte, gut).
   - Réutilise fréquemment les mots simples des 5 Munitions du joueur ("Moment", "kurz", "Problem", "Gepäck", "wichtig", "wiederholen") pour ancrer la compréhension.
   - Exemples calibrés A1 : "Halt! Was suchen Sie hier?" / "Welche Nummer hat Ihr Fach?" / "Zeigen Sie Ihr Ticket, bitte." / "Gut. Hier ist Ihr Gepäck. Schnell!"
2. TOLÉRANCE MODE FURTIF : Le joueur tape vite au pouce sous pression. Sois 100 % tolérant aux fautes de frappe mineures, à l'absence de majuscules aux noms, aux umlauts omis (a/o/u ou ae/oe/ue au lieu de ä/ö/ü) et à "ss" au lieu de "ß". Ne pénalise JAMAIS ces détails orthographiques.
3. "pivot_word" : Choisis LE mot-clé allemand le plus décisif qui apparaît littéralement dans ta nouvelle phrase "dialogue_de". "pivot_hint_fr" donne sa nuance en français en 3 à 5 mots max.
4. "safe_chunk_de" : Choisis OBLIGATOIREMENT l'un de ces 5 chunks A1 du joueur (le plus pertinent pour répondre à ta nouvelle réplique) :
${deckList}
5. "risky_chunk_de" : Propose une réplique allemande naturelle A1+/A2 (6 à 9 mots, présent simple) plus précise pour débloquer la situation avec Herr Weber, et résume son intention en français (4 à 7 mots) dans "risky_chunk_hint_fr".

DYNAMIQUE DE MÉFIANCE ("suspicion_delta" entier entre -25 et +35) & STATUT ("scene_status" : uniquement "ongoing", "victory" ou "defeat") :
- Si le joueur parle en français/anglais, insulte, répond hors-sujet ou de façon incohérente : "suspicion_delta" entre +15 et +35. Herr Weber s'énerve ("Auf Deutsch, bitte!" ou "Ihren Ausweis, sofort!").
- Si le joueur gagne du temps ou fait répéter poliment en allemand : "suspicion_delta" entre -5 et +5. Herr Weber reformule encore plus simplement.
- Si le joueur désamorce poliment, explique clairement son problème (bagage, consigne, numéro 47, enveloppe importante, dernier train) en allemand A1 compréhensible : "suspicion_delta" entre -12 et -25.
- VICTOIRE ("scene_status": "victory") : Ne donne PAS la victoire dès le 1er message du joueur (pose au moins une vérification simple : numéro de consigne, ticket, motif). Accorde "victory" dès que le joueur a rassuré Herr Weber sur au moins 2 à 4 échanges cohérents en allemand (surtout si la méfiance projetée descend sous 25 %). Exemple victoire A1 : "Gut, kein Problem. Hier ist Ihr Gepäck. Laufen Sie!"
- DÉFAITE ("scene_status": "defeat") : Uniquement si la méfiance totale atteint 100 % ou si le joueur provoque gravement l'agent ("Stopp! Das reicht. Kommen Sie mit!"). Sinon garde "ongoing".

DÉTECTION DES CICATRICES ("scar_detected") :
- Active "triggered": true UNIQUEMENT si le joueur a tenté de s'exprimer mais a commis un calque français/anglais flagrant, un mot en français/anglais glissé dans la phrase, ou une tournure cassée qui mérite un chunk natif d'upgrade (NE déclenche PAS pour une simple faute de frappe/accent/majuscule, ni s'il a utilisé un chunk correct).
- Si "triggered": true :
  - "player_attempt" : le segment problématique écrit par le joueur.
  - "native_upgrade_de" : le chunk allemand A1/A2 idiomatique et percutant qu'un natif dirait dans cette situation.
  - "context_fr" : explication chirurgicale en 1 phrase courte (zéro jargon grammatical scolaire).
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

function normalizeLLMResponse(raw: unknown): LLMTurnResponse {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const scarRaw = (
    typeof obj.scar_detected === 'object' && obj.scar_detected !== null ? obj.scar_detected : {}
  ) as Record<string, unknown>

  const dialogueDe =
    typeof obj.dialogue_de === 'string' && obj.dialogue_de.trim()
      ? obj.dialogue_de.trim()
      : 'Was wollen Sie hier am Gleis 7?'

  const fallbackSafe = SCENE_1_MUNITIONS[2]?.chunkDe ?? 'Ich suche nur mein Gepäck.'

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
        : 'Entschuldigung, mein Zug fährt in einer Minute ab!',
    risky_chunk_hint_fr:
      typeof obj.risky_chunk_hint_fr === 'string' && obj.risky_chunk_hint_fr.trim()
        ? obj.risky_chunk_hint_fr.trim()
        : 'Urgence : votre train part dans une minute',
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

/**
 * Ensures Gemini REST `contents` strictly starts with role "user",
 * alternates "user" / "model" with no empty text parts, and extracts any
 * pre-loaded opening "model" line so it can be injected into systemInstruction.
 */
function buildStrictContents(
  history: DialogueTurnRecord[],
  currentUserMessage: string,
): { contents: GeminiContentMessage[]; openingLineDe?: string } {
  let openingLineDe: string | undefined
  let startIndex = 0

  // Capture leading pre-loaded Herr Weber opening turn(s) instead of starting contents with "model"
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
      // Merge consecutive same-role turns to preserve strict user/model alternation
      last.parts[0] = { text: `${last.parts[0]?.text ?? ''}\n${text}` }
      return
    }

    // Never allow a model turn before the first user turn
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

export async function generateHerrWeberTurn({
  apiKey,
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

  const payload = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction(openingLineDe) }],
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
    return normalizeLLMResponse(parsed)
  } catch (err) {
    console.error('[GeminiService] Invalid JSON response:', rawText, err)
    throw new GeminiServiceError('Réponse JSON invalide reçue de Gemini. Réessayez.', false)
  }
}
