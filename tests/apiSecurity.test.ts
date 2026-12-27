import { beforeEach, describe, expect, it } from 'vitest'
import {
  checkRateLimit,
  isOriginAllowed,
  readJsonBody,
  resetRateLimitBuckets,
  type VercelNodeRequest,
} from '../api/_lib/security'

describe('Vercel API security helper (LE-77)', () => {
  beforeEach(() => {
    resetRateLimitBuckets()
  })

  it('allows production, Vercel project previews, and localhost origins while rejecting third parties', () => {
    expect(isOriginAllowed('https://anti-duolingo.vercel.app')).toBe(true)
    expect(isOriginAllowed('https://anti-duolingo-git-main-gozabouro.vercel.app')).toBe(true)
    expect(isOriginAllowed('http://localhost:5173')).toBe(true)
    expect(isOriginAllowed('http://127.0.0.1:4173')).toBe(true)

    expect(isOriginAllowed('https://evil-site.example.com')).toBe(false)
    expect(isOriginAllowed('https://anti-duolingo.vercel.app.evil.com')).toBe(false)
    expect(isOriginAllowed(null)).toBe(false)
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

    // Different IP is unaffected
    expect(checkRateLimit('turn', '203.0.113.11', 25, t0 + 3000).allowed).toBe(true)

    // After 60s window passes, original IP is allowed again
    expect(checkRateLimit('turn', '203.0.113.10', 25, t0 + 61_000).allowed).toBe(true)
  })

  it('parses req.body cleanly whether pre-parsed as object or passed as JSON string', async () => {
    const objReq = {
      headers: {},
      body: { sceneId: 'scene_1_gleis_7', playerText: 'Moment, bitte!' },
    } as unknown as VercelNodeRequest
    const resObj = await readJsonBody(objReq, 4096)
    expect(resObj.ok).toBe(true)
    if (resObj.ok) {
      expect(resObj.data.playerText).toBe('Moment, bitte!')
    }

    const strReq = {
      headers: {},
      body: JSON.stringify({ text: 'Stopp!', voiceId: 'pNInz6obpgDQGcFmaJgB' }),
    } as unknown as VercelNodeRequest
    const resStr = await readJsonBody(strReq, 4096)
    expect(resStr.ok).toBe(true)
    if (resStr.ok) {
      expect(resStr.data.text).toBe('Stopp!')
    }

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
})
