import {
  checkRateLimit,
  checkRequestOrigin,
  getClientIp,
  readJsonBody,
  sendJson,
  type VercelNodeRequest,
  type VercelNodeResponse,
} from './_lib/security.js'

const MAX_PAYLOAD_BYTES = 4_096
const MAX_TEXT_LENGTH = 500
const RATE_LIMIT_PER_MIN = 40
const ELEVENLABS_TIMEOUT_MS = 8_000
const ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5'

const ALLOWED_VOICE_IDS = new Set<string>([
  'pNInz6obpgDQGcFmaJgB', // Herr Weber (Adam)
  'ErXwobaYiN019PkySvjV', // Herr Brandt (Antoni)
  'TX3LPaxmHKxFdv7VOQHJ', // Lukas (Liam)
  'EXAVITQu4vr4xnSDxMaL', // Frau Vogel (Bella)
])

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
      console.warn('[api/tts] FORBIDDEN_ORIGIN:', req.headers.origin ?? req.headers.referer ?? 'none')
      sendJson(res, 403, { error: 'Origine non autorisée.', code: 'FORBIDDEN_ORIGIN' })
      return
    }

    const clientIp = getClientIp(req)
    const rate = checkRateLimit('tts', clientIp, RATE_LIMIT_PER_MIN)
    if (!rate.allowed) {
      sendJson(
        res,
        429,
        {
          error: 'Trop de requêtes vocales. Patientez quelques secondes.',
          code: 'RATE_LIMITED',
        },
        { 'Retry-After': String(rate.retryAfterSeconds) },
      )
      return
    }

    const apiKey = process.env.ELEVENLABS_API_KEY?.trim()
    if (!apiKey) {
      console.error('[api/tts] MISSING_ENV: process.env.ELEVENLABS_API_KEY is not configured')
      sendJson(res, 503, {
        error: 'Clé serveur ELEVENLABS_API_KEY non configurée sur Vercel.',
        code: 'MISSING_ELEVENLABS_API_KEY',
      })
      return
    }

    const bodyResult = await readJsonBody(req, MAX_PAYLOAD_BYTES)
    if (!bodyResult.ok) {
      sendJson(res, bodyResult.status, { error: bodyResult.error, code: bodyResult.code })
      return
    }
    const body = bodyResult.data

    if (typeof body.text !== 'string' || !body.text.trim()) {
      sendJson(res, 400, { error: 'Champ text requis.', code: 'INVALID_TEXT' })
      return
    }
    const cleanText = body.text.trim()
    if (cleanText.length > MAX_TEXT_LENGTH) {
      sendJson(res, 400, {
        error: `Texte TTS trop long (max ${MAX_TEXT_LENGTH} caractères).`,
        code: 'TEXT_TOO_LONG',
      })
      return
    }

    if (typeof body.voiceId !== 'string' || !ALLOWED_VOICE_IDS.has(body.voiceId)) {
      sendJson(res, 400, { error: 'voiceId non autorisé.', code: 'FORBIDDEN_VOICE_ID' })
      return
    }
    const voiceId = body.voiceId

    const rateSpeed =
      typeof body.rate === 'number' && Number.isFinite(body.rate)
        ? Math.min(1.2, Math.max(0.7, body.rate))
        : 0.9

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), ELEVENLABS_TIMEOUT_MS)

    try {
      const upstream = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: cleanText,
            model_id: ELEVENLABS_MODEL_ID,
            voice_settings: {
              stability: 0.55,
              similarity_boost: 0.78,
              speed: rateSpeed,
            },
          }),
          signal: controller.signal,
        },
      )

      if (!upstream.ok) {
        const errSnippet = await upstream.text().catch(() => '')
        console.error('[api/tts] ELEVENLABS_UPSTREAM_ERROR:', {
          status: upstream.status,
          voiceId,
          bodySnippet: errSnippet.slice(0, 240),
        })
        sendJson(res, upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502, {
          error: `ElevenLabs HTTP ${upstream.status}`,
          code: 'ELEVENLABS_UPSTREAM_ERROR',
        })
        return
      }

      const audioBuffer = Buffer.from(await upstream.arrayBuffer())
      res.statusCode = 200
      res.setHeader('Content-Type', 'audio/mpeg')
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('Content-Length', String(audioBuffer.byteLength))
      res.end(audioBuffer)
    } catch (err) {
      console.error('[api/tts] ELEVENLABS_FETCH_ERROR:', { voiceId, err })
      sendJson(res, controller.signal.aborted ? 504 : 502, {
        error: controller.signal.aborted ? 'Délai ElevenLabs dépassé.' : 'Erreur réseau ElevenLabs.',
        code: controller.signal.aborted ? 'ELEVENLABS_TIMEOUT' : 'ELEVENLABS_NETWORK_ERROR',
      })
    } finally {
      clearTimeout(timeoutId)
    }
  } catch (err) {
    console.error('[api/tts] UNHANDLED_INTERNAL_ERROR:', err)
    sendJson(res, 500, {
      error: 'Erreur interne du service vocal.',
      code: 'INTERNAL_ERROR',
    })
  }
}
