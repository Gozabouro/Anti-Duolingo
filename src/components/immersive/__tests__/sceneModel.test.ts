import { describe, expect, it } from 'vitest'
import {
  approach, atmosphereTimeScale, clampLook, FrameMeter,
  moodWeights, orientationLook, portraitWidth, shortestAngle,
} from '../sceneModel'

describe('Gleis 7 visual model (no gameplay mutations)', () => {
  it('uses the existing 30/65 suspicion boundaries', () => {
    expect(moodWeights(29.99)).toEqual([1, 0, 0])
    expect(moodWeights(30)).toEqual([0, 1, 0])
    expect(moodWeights(64.99)).toEqual([0, 1, 0])
    expect(moodWeights(65)).toEqual([0, 0, 1])
  })

  it('calibrates tilt relatively, handles angular wrap and clamps excursions', () => {
    expect(orientationLook(25, -5, { beta: 25, gamma: -5 })).toEqual({ x: 0, y: 0 })
    expect(orientationLook(52, 17, { beta: 25, gamma: -5 })).toEqual({ x: 1, y: 1 })
    expect(orientationLook(-60, -80, { beta: 25, gamma: -5 })).toEqual({ x: -1, y: -1 })
    expect(shortestAngle(-179, 179)).toBe(2)
    expect(clampLook({ x: 4, y: -3 })).toEqual({ x: 1, y: -1 })
  })

  it('smooths movement without overshooting or changing game time', () => {
    expect(approach(0, 1, 0)).toBe(0)
    expect(approach(0, 1, 0.1)).toBeGreaterThan(0)
    expect(approach(0, 1, 0.1)).toBeLessThan(1)
    expect(approach(1, 0, 2)).toBeLessThan(0.001)
    expect(atmosphereTimeScale(false)).toBe(1)
    expect(atmosphereTimeScale(true)).toBe(0.1)
  })

  it('caps the portrait size on narrow and short viewports', () => {
    expect(portraitWidth(360, 800)).toBeCloseTo(489.6)
    expect(portraitWidth(430, 480)).toBeCloseTo(379.2)
  })

  it('reduces quality only after sustained low frame rates and does not oscillate', () => {
    const meter = new FrameMeter()
    let time = 100
    meter.sample(time)
    for (let i = 0; i < 31; i++) meter.sample(time += 34)
    expect(meter.quality).toBe('high')
    for (let i = 0; i < 31; i++) meter.sample(time += 34)
    expect(meter.quality).toBe('balanced')
    for (let i = 0; i < 62; i++) meter.sample(time += 34)
    expect(meter.quality).toBe('low')
    for (let i = 0; i < 240; i++) meter.sample(time += 17)
    expect(meter.quality).toBe('low')
  })

  it('requests the CSS fallback when even low quality remains too slow', () => {
    const meter = new FrameMeter()
    let time = 100
    meter.sample(time)
    for (let i = 0; i < 80; i++) meter.sample(time += 100)
    expect(meter.quality).toBe('low')
    expect(meter.shouldFallback).toBe(true)
    meter.reset()
    expect(meter.shouldFallback).toBe(false)
  })

  it('resets measurement windows on visibility change without undoing quality decisions', () => {
    const meter = new FrameMeter()
    meter.sample(100)
    for (let i = 0; i < 31; i++) meter.sample(100 + (i + 1) * 34)
    meter.reset()
    expect(meter.sample(60000)).toBeNull()
    expect(meter.quality).toBe('high')
  })
})
