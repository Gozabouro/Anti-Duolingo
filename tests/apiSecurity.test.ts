import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checkRateLimit,
  isOriginAllowed,
  readJsonBody,
  resetRateLimitBuckets,
  type VercelNodeRequest,
  type VercelNodeResponse,
} from '../api/_lib/security'
import turnHandler from '../api/turn'

function createMockRes() {
  const headers = new Map<string, string>()
  let body = ''
  const res = {
    statusCode: 200,
    setHeader(key: string, value: string) {
      headers.set(key.toLowerCase(), value)
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      }
    },
  } as unknown as VercelNodeResponse

  return {
    res,
    getStatus: () => res.statusCode,
    getJson: () => (body ? (JSON.parse(body) as Record<string, unknown>) : {}),
    getHeader: (name: string) => headers.get(name.toLowerCase()),
  }
}

describe('Vercel API security helper & /api/turn validation (LE-77)', () => {
  const prevVercelEnv = process.env.VERCEL_ENV
  const prevVercelUrl = process.env.VERCEL_URL
  const prevVercelBranchUrl = process.env.VERCEL_BRANCH_URL

  beforeEach(() => {
    resetRateLimitBuckets()
    delete process.env.VERCEL_ENV
    delete process.env.VERCEL_URL
    delete process.env.VERCEL_BRANCH_URL
  })

  afterEach(() => {
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = prevVercelEnv

    if (prevVercelUrl === undefined) delete process.env.VERCEL_URL
    else process.env.VERCEL_URL = prevVercelUrl

    if (prevVercelBranchUrl === undefined) delete process.env.VERCEL_BRANCH_URL
    else process.env.VERCEL_BRANCH_URL = prevVercelBranchUrl
  })

  it('restricts Origin strictly to exact prod, exact VERCEL_URL/BRANCH_URL, and dev localhost', () => {
    expect(isOriginAllowed('https://anti-duolingo.vercel.app')).toBe(true)
    expect(isOriginAllowed('http://localhost:5173')).toBe(true)
    expect(isOriginAllowed('http://127.0.0.1:4173')).toBe(true)

    // Arbitrary wildcard *.vercel.app must be rejected unless matching exact VERCEL_URL
    expect(isOriginAllowed('https://anti-duolingo-random-attacker.vercel.app')).toBe(false)
    expect(isOriginAllowed('https://evil-site.example.com')).toBe(false)
    expect(isOriginAllowed(null)).toBe(false)

    // Exact VERCEL_URL preview is allowed
    process.env.VERCEL_URL = 'anti-duolingo-preview-123.vercel.app'
    expect(isOriginAllowed('https://anti-duolingo-preview-123.vercel.app')).toBe(true)

    // Localhost is rejected in production
    process.env.VERCEL_ENV = 'production'
    expect(isOriginAllowed('http://localhost:5173')).toBe(false)
  })

  it('enforces sliding-window IP rate limit with Retry-After seconds', () => {
    const t0 = 1_700_000_000_000
    for (let i = 0; i < 25; i++) {
      const res = checkRateLimit('turn', '203.0.113.10', 25, t0 + i * 100)
      expect(res.allowed).toBe(true)
    }

    const blocked = checkRateLimit('turn', '203.0.113.10', 25, t0 + 3000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(55)

    expect(checkRateLimit('turn', '203.0.113.11', 25, t0 + 3000).allowed).toBe(true)
    expect(checkRateLimit('turn', '203.0.113.10', 25, t0 + 61_000).allowed).toBe(true)
  })

  it('parses req.body cleanly whether pre-parsed as object or passed as JSON string', async () => {
    const objReq = {
      headers: {},
      body: { sceneId: 'scene_1_gleis_7', playerText: 'Moment, bitte!' },
    } as unknown as VercelNodeRequest
    const resObj = await readJsonBody(objReq, 4096)
    expect(resObj.ok).toBe(true)

    const strReq = {
      headers: {},
      body: JSON.stringify({ text: 'Stopp!', voiceId: 'pNInz6obpgDQGcFmaJgB' }),
    } as unknown as VercelNodeRequest
    const resStr = await readJsonBody(strReq, 4096)
    expect(resStr.ok).toBe(true)

    const oversizedReq = {
      headers: {},
      body: { text: 'a'.repeat(5000) },
    } as unknown as VercelNodeRequest
    const resBig = await readJsonBody(oversizedReq, 4096)
    expect(resBig.ok).toBe(false)
    if (!resBig.ok) {
      expect(resBig.status).toBe(413)
      expect(resBig.code).toBe('PAYLOAD_TOO_LARGE')
    }
  })

  it('returns HTTP 400 (never 500) on /api/turn when history, activeScars, or previousBranchResult is corrupted', async () => {
    const baseHeaders = {
      origin: 'https://anti-duolingo.vercel.app',
      'x-forwarded-for': '198.51.100.7',
    }

    // 1. Corrupted history entry (missing text / invalid role)
    const badHistoryMock = createMockRes()
    await turnHandler(
      {
        method: 'POST',
        headers: baseHeaders,
        body: {
          sceneId: 'scene_1_gleis_7',
          playerText: 'Moment, bitte!',
          history: [{ role: 'admin', text: 12345 }],
        },
      } as unknown as VercelNodeRequest,
      badHistoryMock.res,
    )
    expect(badHistoryMock.getStatus()).toBe(400)
    expect(badHistoryMock.getJson().code).toBe('INVALID_HISTORY')

    // 2. Corrupted activeScars entry (missing native_upgrade_de / bad sceneId)
    const badScarsMock = createMockRes()
    await turnHandler(
      {
        method: 'POST',
        headers: baseHeaders,
        body: {
          sceneId: 'scene_1_gleis_7',
          playerText: 'Moment, bitte!',
          history: [],
          activeScars: [{ id: 's1', sceneId: 'unknown', createdAt: 'nan' }],
        },
      } as unknown as VercelNodeRequest,
      badScarsMock.res,
    )
    expect(badScarsMock.getStatus()).toBe(400)
    expect(badScarsMock.getJson().code).toBe('INVALID_ACTIVE_SCARS')

    // 3. Corrupted previousBranchResult
    const badBranchMock = createMockRes()
    await turnHandler(
      {
        method: 'POST',
        headers: baseHeaders,
        body: {
          sceneId: 'scene_3_cafe',
          playerText: 'Einen Kaffee, bitte.',
          history: [],
          activeScars: [],
          previousBranchResult: { sceneId: 'scene_1_gleis_7', outcome: 'maybe' },
        },
      } as unknown as VercelNodeRequest,
      badBranchMock.res,
    )
    expect(badBranchMock.getStatus()).toBe(400)
    expect(badBranchMock.getJson().code).toBe('INVALID_BRANCH_RESULT')
  })
})
