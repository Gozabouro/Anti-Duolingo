import {
  checkRateLimit,
  checkRequestOrigin,
  getClientIp,
  readJsonBody,
  sendJson,
  type VercelNodeRequest,
  type VercelNodeResponse,
} from './_lib/security.js'
import {
  buildGeminiPayload,
  enforceTurnRules,
  ensureScarOnError,
  GEMINI_ENDPOINT,
  selectReinjectedScars,
  VALID_SCENE_IDS,
  validateAndParseLLMResponse,
  type Act1BranchResult,
  type DialogueTurnRecord,
  type SceneId,
  type StoredScar,
} from './_lib/turnEngine.js'

const MAX_PAYLOAD_BYTES = 32_768
const MAX_PLAYER_TEXT_LENGTH = 400
const MAX_HISTORY_ENTRIES = 20
const RATE_LIMIT_PER_MIN = 25
const GEMINI_TIMEOUT_MS = 15_000
const MAX_OVERLOAD_RETRIES = 2
const OVERLOAD_RETRY_DELAY_MS = 1200
const MAX_SCHEMA_REGEN_ATTEMPTS = 1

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

export default async function handler(
  req: VercelNodeRequest,
  res: VercelNodeResponse,
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Méthode non autorisée.', code: 'METHOD_NOT_ALLOWED' })
      return
    }

    if (!checkRequestOrigin(req)) {
      console.warn('[api/turn] FORBIDDEN_ORIGIN:', req.headers.origin ?? req.headers.referer ?? 'none')
      sendJson(res, 403, { error: 'Origine non autorisée.', code: 'FORBIDDEN_ORIGIN' })
      return
    }

    const clientIp = getClientIp(req)
    const rate = checkRateLimit('turn', clientIp, RATE_LIMIT_PER_MIN)
    if (!rate.allowed) {
      sendJson(
        res,
        429,
        {
          error: 'Trop de requêtes. Patientez quelques secondes avant de réessayer.',
          code: 'RATE_LIMITED',
        },
        { 'Retry-After': String(rate.retryAfterSeconds) },
      )
      return
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim()
    if (!apiKey) {
      console.error('[api/turn] MISSING_ENV: process.env.GEMINI_API_KEY is not configured')
      sendJson(res, 503, {
        error: 'Clé serveur GEMINI_API_KEY non configurée sur Vercel.',
        code: 'MISSING_GEMINI_API_KEY',
      })
      return
    }

    const bodyResult = await readJsonBody(req, MAX_PAYLOAD_BYTES)
    if (!bodyResult.ok) {
      sendJson(res, bodyResult.status, { error: bodyResult.error, code: bodyResult.code })
      return
    }
    const body = bodyResult.data

    if (typeof body.sceneId !== 'string' || !VALID_SCENE_IDS.has(body.sceneId as SceneId)) {
      sendJson(res, 400, { error: 'sceneId invalide.', code: 'INVALID_SCENE_ID' })
      return
    }
    const sceneId = body.sceneId as SceneId

    if (typeof body.playerText !== 'string' || !body.playerText.trim()) {
      sendJson(res, 400, { error: 'playerText requis.', code: 'INVALID_PLAYER_TEXT' })
      return
    }
    const trimmedPlayerText = body.playerText.trim()
    if (trimmedPlayerText.length > MAX_PLAYER_TEXT_LENGTH) {
      sendJson(res, 400, {
        error: `Message trop long (max ${MAX_PLAYER_TEXT_LENGTH} caractères).`,
        code: 'PLAYER_TEXT_TOO_LONG',
      })
      return
    }

    const history: DialogueTurnRecord[] = Array.isArray(body.history)
      ? (body.history.slice(-MAX_HISTORY_ENTRIES) as DialogueTurnRecord[])
      : []

    const activeScars: StoredScar[] = Array.isArray(body.activeScars)
      ? (body.activeScars.slice(0, 12) as StoredScar[])
      : []

    const previousBranchResult: Act1BranchResult | null =
      body.previousBranchResult &&
      typeof body.previousBranchResult === 'object' &&
      !Array.isArray(body.previousBranchResult)
        ? (body.previousBranchResult as Act1BranchResult)
        : null

    const currentSuspicion =
      typeof body.currentSuspicion === 'number' && Number.isFinite(body.currentSuspicion)
        ? Math.max(0, Math.min(100, body.currentSuspicion))
        : 35

    const remainingSeconds =
      typeof body.remainingSeconds === 'number' && Number.isFinite(body.remainingSeconds)
        ? Math.max(1, Math.min(300, body.remainingSeconds))
        : 60

    const turnNumber =
      typeof body.turnNumber === 'number' && Number.isFinite(body.turnNumber)
        ? Math.max(1, Math.floor(body.turnNumber))
        : 1

    const reinjectedScars = selectReinjectedScars(activeScars, sceneId, 2)
    const allowedScarIds = new Set(reinjectedScars.map((s) => s.id))

    const geminiPayload = buildGeminiPayload({
      sceneId,
      history,
      playerInput: trimmedPlayerText,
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
          } catch (err) {
            if (controller.signal.aborted) {
              sendJson(res, 504, {
                error: 'Le moteur Gemini ne répond pas (délai de 15 s dépassé).',
                code: 'GEMINI_TIMEOUT',
              })
              return
            }
            console.error('[api/turn] GEMINI_NETWORK_ERROR:', err)
            sendJson(res, 502, {
              error: 'Connexion impossible à Gemini.',
              code: 'GEMINI_NETWORK_ERROR',
            })
            return
          }

          if (upstream.ok) break

          rawErrorBody = await upstream.text().catch(() => '')
          const canRetry =
            attempt < MAX_OVERLOAD_RETRIES && isTransientOverload(upstream.status, rawErrorBody)

          if (canRetry) {
            try {
              await sleepWithSignal(OVERLOAD_RETRY_DELAY_MS, controller.signal)
            } catch {
              sendJson(res, 504, {
                error: 'Le moteur Gemini ne répond pas (délai de 15 s dépassé).',
                code: 'GEMINI_TIMEOUT',
              })
              return
            }
            continue
          }
          break
        }

        if (!upstream || !upstream.ok) {
          const status = upstream?.status ?? 503
          console.error('[api/turn] GEMINI_UPSTREAM_ERROR:', {
            status,
            sceneId,
            bodySnippet: rawErrorBody.slice(0, 300),
          })
          sendJson(res, status >= 400 && status < 600 ? status : 502, {
            error: `Erreur Gemini (${status}). Réessayez dans quelques secondes.`,
            code: 'GEMINI_UPSTREAM_ERROR',
          })
          return
        }

        const data = (await upstream.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        const rawText = data.candidates?.[0]?.content?.parts?.find(
          (p) => typeof p.text === 'string',
        )?.text

        if (!rawText) {
          if (regenAttempt < MAX_SCHEMA_REGEN_ATTEMPTS) continue
          sendJson(res, 502, {
            error: 'Réponse vide du moteur Gemini.',
            code: 'GEMINI_EMPTY_RESPONSE',
          })
          return
        }

        try {
          const cleaned = rawText
            .trim()
            .replace(/^```json\s*/i, '')
            .replace(/\s*```$/, '')
          const parsed = JSON.parse(cleaned) as unknown
          const validated = validateAndParseLLMResponse(parsed, allowedScarIds)
          const ruled = enforceTurnRules(validated, turnNumber, currentSuspicion)
          const finalTurn = ensureScarOnError(ruled, trimmedPlayerText)
          sendJson(res, 200, finalTurn as unknown as Record<string, unknown>)
          return
        } catch (err) {
          console.warn(`[api/turn] SCHEMA_INVALID (attempt ${regenAttempt + 1}):`, err)
          if (regenAttempt < MAX_SCHEMA_REGEN_ATTEMPTS) continue
          sendJson(res, 502, {
            error: 'Réponse incohérente ou invalide reçue de Gemini. Réessayez.',
            code: 'GEMINI_SCHEMA_INVALID',
          })
          return
        }
      }

      sendJson(res, 502, {
        error: 'Impossible d’obtenir une réponse valide de Gemini.',
        code: 'GEMINI_FAILED',
      })
    } finally {
      clearTimeout(timeoutId)
    }
  } catch (err) {
    console.error('[api/turn] UNHANDLED_INTERNAL_ERROR:', err)
    sendJson(res, 500, {
      error: 'Erreur interne du serveur de jeu.',
      code: 'INTERNAL_ERROR',
    })
  }
}
