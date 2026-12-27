import type { IncomingMessage, ServerResponse } from 'node:http'

export interface VercelNodeRequest extends IncomingMessage {
  body?: unknown
}

export type VercelNodeResponse = ServerResponse

export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds: number
  remaining: number
}

const RATE_WINDOW_MS = 60_000
const ipBuckets = new Map<string, number[]>()

const ALLOWED_LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i
const ALLOWED_PROD_ORIGIN = 'https://anti-duolingo.vercel.app'
const ALLOWED_PREVIEW_ORIGIN_RE =
  /^https:\/\/anti-duolingo-[a-z0-9-]+(?:-gozabouro[a-z0-9-]*)?\.vercel\.app$/i
const ALLOWED_PROJECT_TEAM_PREVIEW_RE = /^https:\/\/[a-z0-9-]+-gozabouro[a-z0-9-]*\.vercel\.app$/i

export function sendJson(
  res: VercelNodeResponse,
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'private, no-store')
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      res.setHeader(key, value)
    }
  }
  res.end(JSON.stringify(body))
}

function parseOriginHeader(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = new URL(raw)
    return parsed.origin
  } catch {
    return null
  }
}

export function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return false
  if (origin === ALLOWED_PROD_ORIGIN) return true
  if (ALLOWED_LOCAL_ORIGIN_RE.test(origin)) return true
  if (ALLOWED_PREVIEW_ORIGIN_RE.test(origin)) return true
  if (ALLOWED_PROJECT_TEAM_PREVIEW_RE.test(origin)) return true

  // Also dynamically allow the current Vercel deployment host (preview/branch deployments)
  const vercelUrl = process.env.VERCEL_URL?.trim()
  if (vercelUrl && origin === `https://${vercelUrl}`) return true
  const vercelBranchUrl = process.env.VERCEL_BRANCH_URL?.trim()
  if (vercelBranchUrl && origin === `https://${vercelBranchUrl}`) return true

  return false
}

export function checkRequestOrigin(req: VercelNodeRequest): boolean {
  const originHeader = Array.isArray(req.headers.origin)
    ? req.headers.origin[0]
    : req.headers.origin
  const refererHeader = Array.isArray(req.headers.referer)
    ? req.headers.referer[0]
    : req.headers.referer

  const candidateOrigin = parseOriginHeader(originHeader) ?? parseOriginHeader(refererHeader)
  return isOriginAllowed(candidateOrigin)
}

export function getClientIp(req: VercelNodeRequest): string {
  const forwarded = req.headers['x-forwarded-for']
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded
  if (rawForwarded) {
    const firstIp = rawForwarded.split(',')[0]?.trim()
    if (firstIp) return firstIp
  }

  const realIp = req.headers['x-real-ip']
  const rawRealIp = Array.isArray(realIp) ? realIp[0] : realIp
  if (rawRealIp?.trim()) return rawRealIp.trim()

  return req.socket?.remoteAddress?.trim() || 'unknown'
}

/**
 * In-memory sliding-window IP rate limiter (per route bucket).
 */
export function checkRateLimit(
  routeKey: string,
  ip: string,
  maxRequestsPerMinute: number,
  nowMs = Date.now(),
): RateLimitResult {
  const bucketKey = `${routeKey}:${ip}`
  const cutoff = nowMs - RATE_WINDOW_MS
  const existing = ipBuckets.get(bucketKey) ?? []
  const recent = existing.filter((ts) => ts > cutoff)

  if (recent.length >= maxRequestsPerMinute) {
    const oldestInWindow = recent[0] ?? nowMs
    const retryAfterMs = Math.max(1000, oldestInWindow + RATE_WINDOW_MS - nowMs)
    ipBuckets.set(bucketKey, recent)
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      remaining: 0,
    }
  }

  recent.push(nowMs)
  ipBuckets.set(bucketKey, recent)

  // Opportunistic cleanup so memory stays bounded across warm serverless invocations
  if (ipBuckets.size > 500) {
    for (const [key, timestamps] of ipBuckets.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        ipBuckets.delete(key)
      }
    }
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, maxRequestsPerMinute - recent.length),
  }
}

export function resetRateLimitBuckets(): void {
  ipBuckets.clear()
}

export type BodyParseResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; code: string; error: string }

/**
 * Safely parse JSON body whether Vercel already parsed req.body (object),
 * passed a raw string/Buffer, or left the Node IncomingMessage stream unread.
 */
export async function readJsonBody(
  req: VercelNodeRequest,
  maxBytes: number,
): Promise<BodyParseResult> {
  const contentLength = Number(req.headers['content-length'] ?? '0')
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Requête trop volumineuse.',
    }
  }

  // Case 1: Vercel Node runtime already parsed req.body into an object
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      if (Array.isArray(req.body)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_JSON',
          error: 'Corps JSON attendu sous forme d’objet.',
        }
      }
      const serializedSize = Buffer.byteLength(JSON.stringify(req.body), 'utf8')
      if (serializedSize > maxBytes) {
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: 'Requête trop volumineuse.',
        }
      }
      return { ok: true, data: req.body as Record<string, unknown> }
    }

    const rawText = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body)
    if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Requête trop volumineuse.',
      }
    }
    try {
      const parsed = JSON.parse(rawText) as unknown
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_JSON',
          error: 'Corps JSON attendu sous forme d’objet.',
        }
      }
      return { ok: true, data: parsed as Record<string, unknown> }
    } catch {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_JSON',
        error: 'JSON invalide.',
      }
    }
  }

  // Case 2: Read raw IncomingMessage stream with strict byte cap
  try {
    const chunks: Buffer[] = []
    let totalBytes = 0
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buf.byteLength
      if (totalBytes > maxBytes) {
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: 'Requête trop volumineuse.',
        }
      }
      chunks.push(buf)
    }

    const rawText = Buffer.concat(chunks).toString('utf8').trim()
    if (!rawText) {
      return {
        ok: false,
        status: 400,
        code: 'EMPTY_BODY',
        error: 'Corps de requête vide.',
      }
    }

    const parsed = JSON.parse(rawText) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_JSON',
        error: 'Corps JSON attendu sous forme d’objet.',
      }
    }
    return { ok: true, data: parsed as Record<string, unknown> }
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Impossible de lire ou parser le JSON.',
    }
  }
}
