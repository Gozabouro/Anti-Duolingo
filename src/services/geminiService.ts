import {
  buildGeminiPayload,
  enforceTurnRules,
  ensureScarOnError,
  GEMINI_ENDPOINT,
  GEMINI_MODEL,
  MIN_VALID_TURNS_FOR_VICTORY,
  selectReinjectedScars,
  validateAndParseLLMResponse,
} from './geminiEngine'
import { getStoredAct1BranchResult, getStoredScars } from './storageService'
import type { Act1BranchResult, DialogueTurnRecord, LLMTurnResponse, SceneId } from '../types/game'

export {
  enforceTurnRules,
  ensureScarOnError,
  MIN_VALID_TURNS_FOR_VICTORY,
  selectReinjectedScars,
  validateAndParseLLMResponse,
}

const GEMINI_TOTAL_TIMEOUT_MS = 15_000
const MAX_OVERLOAD_RETRIES = 2
const OVERLOAD_RETRY_DELAY_MS = 1200
const MAX_SCHEMA_REGEN_ATTEMPTS = 1

export class GeminiServiceError extends Error {
  readonly isAuthError: boolean
  readonly isAborted: boolean

  constructor(message: string, isAuthError = false, isAborted = false) {
    super(message)
    this.name = 'GeminiServiceError'
    this.isAuthError = isAuthError
    this.isAborted = isAborted
  }
}

export interface SendTurnParams {
  apiKey?: string
  sceneId: SceneId
  previousBranchResult?: Act1BranchResult | null
  history: DialogueTurnRecord[]
  playerInput: string
  currentSuspicion: number
  remainingSeconds: number
  turnNumber: number
  signal?: AbortSignal
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function isTransientOverloadError(status: number, rawBody: string): boolean {
  if (status === 429 || status === 503) return true
  const lower = rawBody.toLowerCase()
  return lower.includes('high demand') || lower.includes('overloaded')
}

interface GoogleErrorBody {
  error?: {
    message?: string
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

async function callDirectGeminiFallback({
  apiKey,
  sceneId,
  previousBranchResult,
  history,
  playerInput,
  currentSuspicion,
  remainingSeconds,
  turnNumber,
  signal,
  wasTimedOut,
}: {
  apiKey: string
  sceneId: SceneId
  previousBranchResult: Act1BranchResult | null
  history: DialogueTurnRecord[]
  playerInput: string
  currentSuspicion: number
  remainingSeconds: number
  turnNumber: number
  signal: AbortSignal
  wasTimedOut: () => boolean
}): Promise<LLMTurnResponse> {
  const reinjectedScars = selectReinjectedScars(getStoredScars(), sceneId, 2)
  const allowedScarIds = new Set(reinjectedScars.map((s) => s.id))
  const payload = buildGeminiPayload({
    sceneId,
    history,
    playerInput,
    currentSuspicion,
    remainingSeconds,
    turnNumber,
    reinjectedScars,
    previousBranchResult,
  })

  const url = `${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`

  for (let regenAttempt = 0; regenAttempt <= MAX_SCHEMA_REGEN_ATTEMPTS; regenAttempt++) {
    let response: Response | null = null
    let rawErrorBody = ''

    for (let attempt = 0; attempt <= MAX_OVERLOAD_RETRIES; attempt++) {
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal,
        })
      } catch (err) {
        if (signal.aborted) {
          if (wasTimedOut()) {
            throw new GeminiServiceError(
              'Le moteur Gemini ne répond pas (délai de 15 s dépassé). Réessayez ou retournez à La Planque.',
              false,
              false,
            )
          }
          throw new GeminiServiceError('Requête annulée.', false, true)
        }
        console.error('[GeminiService] Direct fallback network error:', err)
        throw new GeminiServiceError(
          'Connexion impossible à Gemini. Vérifiez votre réseau et réessayez.',
          false,
          false,
        )
      }

      if (response.ok) break

      rawErrorBody = await response.text().catch(() => '')
      const canRetry =
        attempt < MAX_OVERLOAD_RETRIES && isTransientOverloadError(response.status, rawErrorBody)

      if (canRetry) {
        try {
          await sleepWithSignal(OVERLOAD_RETRY_DELAY_MS, signal)
        } catch {
          if (wasTimedOut()) {
            throw new GeminiServiceError(
              'Le moteur Gemini ne répond pas (délai de 15 s dépassé). Réessayez ou retournez à La Planque.',
              false,
              false,
            )
          }
          throw new GeminiServiceError('Requête annulée.', false, true)
        }
        continue
      }
      break
    }

    if (!response || !response.ok) {
      const status = response?.status ?? 503
      const { displayMessage, rawMessage } = formatGoogleError(status, rawErrorBody)
      console.error('[GeminiService] Direct HTTP Error', { status, model: GEMINI_MODEL, sceneId })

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
      throw new GeminiServiceError(displayMessage, false)
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const rawText = data.candidates?.[0]?.content?.parts?.find(
      (p) => typeof p.text === 'string',
    )?.text

    if (!rawText) {
      if (regenAttempt < MAX_SCHEMA_REGEN_ATTEMPTS) continue
      throw new GeminiServiceError('Réponse vide du moteur Gemini. Réessayez.', false)
    }

    try {
      const cleaned = rawText
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/\s*```$/, '')
      const parsed = JSON.parse(cleaned) as unknown
      const validated = validateAndParseLLMResponse(parsed, allowedScarIds)
      const ruled = enforceTurnRules(validated, turnNumber, currentSuspicion, sceneId, playerInput)
      return ensureScarOnError(ruled, playerInput)
    } catch (err) {
      console.warn(`[GeminiService] Strict JSON validation failed (attempt ${regenAttempt + 1}):`, err)
      if (regenAttempt < MAX_SCHEMA_REGEN_ATTEMPTS) continue
      throw new GeminiServiceError(
        'Réponse incohérente ou invalide reçue de Gemini. Réessayez.',
        false,
      )
    }
  }

  throw new GeminiServiceError('Impossible d’obtenir une réponse valide de Gemini.', false)
}

/**
 * Call the secure Vercel backend `/api/turn` by default (zero client API key required).
 * Falls back to direct Gemini REST only if `/api/turn` is unavailable (e.g. local Vite dev) AND a local key was configured.
 */
export async function generateNpcTurn({
  apiKey = '',
  sceneId,
  previousBranchResult,
  history,
  playerInput,
  currentSuspicion,
  remainingSeconds,
  turnNumber,
  signal: externalSignal,
}: SendTurnParams): Promise<LLMTurnResponse> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, GEMINI_TOTAL_TIMEOUT_MS)

  const onExternalAbort = () => {
    controller.abort()
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timeoutId)
      throw new GeminiServiceError('Requête annulée.', false, true)
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  try {
    const activeScars = getStoredScars()
    const reinjectedScars = selectReinjectedScars(activeScars, sceneId, 2)
    const allowedScarIds = new Set(reinjectedScars.map((s) => s.id))
    const resolvedBranchResult =
      previousBranchResult !== undefined ? previousBranchResult : getStoredAct1BranchResult()
    const trimmedLocalKey = apiKey.trim()
    const allowDevDirectFallback = Boolean(import.meta.env.DEV && trimmedLocalKey)

    try {
      const proxyResponse = await fetch('/api/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneId,
          history,
          playerText: playerInput.trim(),
          activeScars,
          previousBranchResult: resolvedBranchResult,
          currentSuspicion,
          remainingSeconds,
          turnNumber,
        }),
        signal: controller.signal,
      })

      if (proxyResponse.ok) {
        const parsed = (await proxyResponse.json()) as unknown
        const validated = validateAndParseLLMResponse(parsed, allowedScarIds)
        const ruled = enforceTurnRules(validated, turnNumber, currentSuspicion, sceneId, playerInput)
        return ensureScarOnError(ruled, playerInput)
      }

      // Direct client-key fallback is strictly DEV-only; production uses /api/turn exclusively
      if ((proxyResponse.status === 404 || proxyResponse.status === 503) && allowDevDirectFallback) {
        console.warn(
          `[GeminiService] /api/turn returned HTTP ${proxyResponse.status} in DEV, falling back to local API key.`,
        )
        return await callDirectGeminiFallback({
          apiKey: trimmedLocalKey,
          sceneId,
          previousBranchResult: resolvedBranchResult,
          history,
          playerInput,
          currentSuspicion,
          remainingSeconds,
          turnNumber,
          signal: controller.signal,
          wasTimedOut: () => timedOut,
        })
      }

      const errorPayload = (await proxyResponse.json().catch(() => null)) as {
        error?: string
      } | null
      const serverMessage =
        errorPayload?.error ||
        `Erreur serveur (${proxyResponse.status}). Réessayez ou vérifiez la connexion.`
      throw new GeminiServiceError(serverMessage, proxyResponse.status === 401)
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        throw err
      }
      if (controller.signal.aborted) {
        if (timedOut) {
          throw new GeminiServiceError(
            'Le moteur IA ne répond pas (délai de 15 s dépassé). Réessayez ou retournez à La Planque.',
            false,
            false,
          )
        }
        throw new GeminiServiceError('Requête annulée.', false, true)
      }
      if (allowDevDirectFallback) {
        return await callDirectGeminiFallback({
          apiKey: trimmedLocalKey,
          sceneId,
          previousBranchResult: resolvedBranchResult,
          history,
          playerInput,
          currentSuspicion,
          remainingSeconds,
          turnNumber,
          signal: controller.signal,
          wasTimedOut: () => timedOut,
        })
      }
      throw new GeminiServiceError(
        'Connexion impossible au serveur de jeu. Vérifiez votre réseau et réessayez.',
        false,
        false,
      )
    }
  } finally {
    window.clearTimeout(timeoutId)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}
