import {
  ALLOWED_ELEVENLABS_VOICE_IDS,
  ELEVENLABS_MODEL_ID,
} from '../src/constants/voices.ts'

const MAX_PAYLOAD_BYTES = 4_096
const MAX_TEXT_LENGTH = 500
const ELEVENLABS_TIMEOUT_MS = 8_000

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: JSON_HEADERS,
  })
}

interface TtsRequestBody {
  text?: unknown
  voiceId?: unknown
  rate?: unknown
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim()
  if (!apiKey) {
    return jsonError('ELEVENLABS_API_KEY non configurée sur le serveur Vercel.', 503)
  }

  const contentLength = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_PAYLOAD_BYTES) {
    return jsonError('Requête TTS trop volumineuse.', 413)
  }

  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return jsonError('Corps de requête illisible.', 400)
  }

  if (Buffer.byteLength(rawBody, 'utf8') > MAX_PAYLOAD_BYTES) {
    return jsonError('Requête TTS trop volumineuse.', 413)
  }

  let body: TtsRequestBody
  try {
    body = JSON.parse(rawBody) as TtsRequestBody
  } catch {
    return jsonError('JSON invalide.', 400)
  }

  if (typeof body.text !== 'string' || !body.text.trim()) {
    return jsonError('Champ text requis.', 400)
  }
  const cleanText = body.text.trim()
  if (cleanText.length > MAX_TEXT_LENGTH) {
    return jsonError('Texte TTS trop long.', 400)
  }

  if (typeof body.voiceId !== 'string' || !ALLOWED_ELEVENLABS_VOICE_IDS.has(body.voiceId)) {
    return jsonError('voiceId non autorisé.', 400)
  }
  const voiceId = body.voiceId

  const rate =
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
            speed: rate,
          },
        }),
        signal: controller.signal,
      },
    )

    if (!upstream.ok) {
      const errSnippet = await upstream.text().catch(() => '')
      console.error(
        `[api/tts] ElevenLabs upstream HTTP ${upstream.status} (voiceId=${voiceId}):`,
        errSnippet.slice(0, 240),
      )
      return jsonError(`ElevenLabs HTTP ${upstream.status}`, upstream.status)
    }

    const audioBuffer = await upstream.arrayBuffer()
    return new Response(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    console.error(`[api/tts] ElevenLabs fetch error (voiceId=${voiceId}):`, err)
    return jsonError(
      controller.signal.aborted ? 'Délai ElevenLabs dépassé.' : 'Erreur réseau ElevenLabs.',
      controller.signal.aborted ? 504 : 502,
    )
  } finally {
    clearTimeout(timeoutId)
  }
}
