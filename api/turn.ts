import {
  buildGeminiPayload,
  enforceTurnRules,
  ensureScarOnError,
  GEMINI_ENDPOINT,
  selectReinjectedScars,
  validateAndParseLLMResponse,
} from '../src/services/geminiEngine.ts'
import type {
  Act1BranchResult,
  DialogueTurnRecord,
  SceneId,
  StoredScar,
} from '../src/types/game.ts'

const MAX_PAYLOAD_BYTES = 32_768
const GEMINI_TIMEOUT_MS = 15_000
const MAX_OVERLOAD_RETRIES = 2
const OVERLOAD_RETRY_DELAY_MS = 1200
const MAX_SCHEMA_REGEN_ATTEMPTS = 1

const VALID_SCENE_IDS = new Set<SceneId>([
  'scene_1_gleis_7',
  'scene_2a_ice',
  'scene_2b_hotel',
  'scene_3_cafe',
])

const NO_STORE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: NO_STORE_HEADERS,
  })
}

function isTransientOverload(status: number, rawBody: string): boolean {
  if (status === 429 || status === 503) return true
  const lower = rawBody.toLowerCase()
  return lower.includes('high demand') || lower.includes('overloaded')
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('Aborted'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

interface TurnRequestBody {
  sceneId?: unknown
  history?: unknown
  playerText?: unknown
  activeScars?: unknown
  previousBranchResult?: unknown
  currentSuspicion?: unknown
  remainingSeconds?: unknown
  turnNumber?: unknown
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) {
    return jsonResponse(
      { error: 'GEMINI_API_KEY non configurée sur le serveur Vercel.' },
      503,
    )
  }

  const contentLength = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_PAYLOAD_BYTES) {
    return jsonResponse({ error: 'Requête trop volumineuse.' }, 413)
  }

  let rawBodyText: string
  try {
    rawBodyText = await request.text()
  } catch {
    return jsonResponse({ error: 'Impossible de lire le corps de la requête.' }, 400)
  }

  if (Buffer.byteLength(rawBodyText, 'utf8') > MAX_PAYLOAD_BYTES) {
    return jsonResponse({ error: 'Requête trop volumineuse.' }, 413)
  }

  let parsedBody: TurnRequestBody
  try {
    parsedBody = JSON.parse(rawBodyText) as TurnRequestBody
  } catch {
    return jsonResponse({ error: 'JSON invalide.' }, 400)
  }

  if (
    typeof parsedBody.sceneId !== 'string' ||
    !VALID_SCENE_IDS.has(parsedBody.sceneId as SceneId)
  ) {
    return jsonResponse({ error: 'sceneId invalide.' }, 400)
  }
  const sceneId = parsedBody.sceneId as SceneId

  if (typeof parsedBody.playerText !== 'string' || !parsedBody.playerText.trim()) {
    return jsonResponse({ error: 'playerText requis.' }, 400)
  }
  const playerText = parsedBody.playerText.trim().slice(0, 600)

  const history: DialogueTurnRecord[] = Array.isArray(parsedBody.history)
    ? (parsedBody.history.slice(-24) as DialogueTurnRecord[])
    : []

  const activeScars: StoredScar[] = Array.isArray(parsedBody.activeScars)
    ? (parsedBody.activeScars.slice(0, 12) as StoredScar[])
    : []

  const previousBranchResult: Act1BranchResult | null =
    parsedBody.previousBranchResult &&
    typeof parsedBody.previousBranchResult === 'object' &&
    !Array.isArray(parsedBody.previousBranchResult)
      ? (parsedBody.previousBranchResult as Act1BranchResult)
      : null

  const currentSuspicion =
    typeof parsedBody.currentSuspicion === 'number' && Number.isFinite(parsedBody.currentSuspicion)
      ? Math.max(0, Math.min(100, parsedBody.currentSuspicion))
      : 35

  const remainingSeconds =
    typeof parsedBody.remainingSeconds === 'number' && Number.isFinite(parsedBody.remainingSeconds)
      ? Math.max(1, Math.min(300, parsedBody.remainingSeconds))
      : 60

  const turnNumber =
    typeof parsedBody.turnNumber === 'number' && Number.isFinite(parsedBody.turnNumber)
      ? Math.max(1, Math.floor(parsedBody.turnNumber))
      : 1

  const reinjectedScars = selectReinjectedScars(activeScars, sceneId, 2)
  const allowedScarIds = new Set(reinjectedScars.map((s) => s.id))

  const geminiPayload = buildGeminiPayload({
    sceneId,
    history,
    playerInput: playerText,
    currentSuspicion,
    remainingSeconds,
    turnNumber,
    reinjectedScars,
    previousBranchResult,
  })

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS)

  try {
    const endpoint = `${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`

    for (let regenAttempt = 0; regenAttempt <= MAX_SCHEMA_REGEN_ATTEMPTS; regenAttempt++) {
      let upstream: Response | null = null
      let rawErrorBody = ''

      for (let attempt = 0; attempt <= MAX_OVERLOAD_RETRIES; attempt++) {
        try {
          upstream = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(geminiPayload),
            signal: controller.signal,
          })
        } catch {
          if (controller.signal.aborted) {
            return jsonResponse(
              { error: 'Le moteur Gemini ne répond pas (délai de 15 s dépassé).' },
              504,
            )
          }
          return jsonResponse({ error: 'Connexion impossible à Gemini.' }, 502)
        }

        if (upstream.ok) break

        rawErrorBody = await upstream.text().catch(() => '')
        const canRetry =
          attempt < MAX_OVERLOAD_RETRIES && isTransientOverload(upstream.status, rawErrorBody)

        if (canRetry) {
          try {
            await sleepWithSignal(OVERLOAD_RETRY_DELAY_MS, controller.signal)
          } catch {
            return jsonResponse(
              { error: 'Le moteur Gemini ne répond pas (délai de 15 s dépassé).' },
              504,
            )
          }
          continue
        }
        break
      }

      if (!upstream || !upstream.ok) {
        const status = upstream?.status ?? 503
        console.error('[api/turn] Gemini upstream error:', status, rawErrorBody.slice(0, 300))
        return jsonResponse(
          { error: `Erreur Gemini (${status}). Réessayez dans quelques secondes.` },
          status >= 400 && status < 600 ? status : 502,
        )
      }

      const data = (await upstream.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      const rawText = data.candidates?.[0]?.content?.parts?.find(
        (p) => typeof p.text === 'string',
      )?.text

      if (!rawText) {
        if (regenAttempt < MAX_SCHEMA_REGEN_ATTEMPTS) continue
        return jsonResponse({ error: 'Réponse vide du moteur Gemini.' }, 502)
      }

      try {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/\s*```$/, '')
        const parsed = JSON.parse(cleaned) as unknown
        const validated = validateAndParseLLMResponse(parsed, allowedScarIds)
        const ruled = enforceTurnRules(validated, turnNumber, currentSuspicion)
        const withGuaranteedScar = ensureScarOnError(ruled, playerText)
        return jsonResponse(withGuaranteedScar, 200)
      } catch (err) {
        console.warn(`[api/turn] Schema validation failed (attempt ${regenAttempt + 1}):`, err)
        if (regenAttempt < MAX_SCHEMA_REGEN_ATTEMPTS) continue
        return jsonResponse(
          { error: 'Réponse incohérente ou invalide reçue de Gemini. Réessayez.' },
          502,
        )
      }
    }

    return jsonResponse({ error: 'Impossible d’obtenir une réponse valide de Gemini.' }, 502)
  } finally {
    clearTimeout(timeoutId)
  }
}
