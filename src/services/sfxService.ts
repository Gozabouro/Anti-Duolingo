/**
 * Procedural Neo-Noir Web Audio SFX Service (zero external audio files).
 *
 * Uses short, restrained, one-shot Web Audio oscillators & filters so it
 * unlocks cleanly on Android Chrome user gestures without ever interfering
 * with ElevenLabs playback or Web Speech API recognition.
 */

import { getStoredSfxMuted, setStoredSfxMuted } from './storageService'

class ProceduralSfxEngine {
  private ctx: AudioContext | null = null
  private muted: boolean = getStoredSfxMuted()

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return null

    if (!this.ctx) {
      this.ctx = new AudioCtx()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay policy will unlock on next tap
      })
    }
    return this.ctx
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    setStoredSfxMuted(muted)
  }

  /** Dry, discreet mechanical UI tick for buttons & scene switcher. */
  playUiTap(): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(1050, now)
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.028)

    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(1200, now)
    filter.Q.setValueAtTime(1.4, now)

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.065, now + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + 0.042)
  }

  /** Muted low sub-thump + brief minor-2nd dissonance when NPC suspicion rises. */
  playTensionHit(): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime

    // Low sub thump
    const subOsc = ctx.createOscillator()
    const subGain = ctx.createGain()
    subOsc.type = 'sine'
    subOsc.frequency.setValueAtTime(92, now)
    subOsc.frequency.exponentialRampToValueAtTime(46, now + 0.28)

    subGain.gain.setValueAtTime(0.0001, now)
    subGain.gain.linearRampToValueAtTime(0.16, now + 0.014)
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32)

    subOsc.connect(subGain)
    subGain.connect(ctx.destination)
    subOsc.start(now)
    subOsc.stop(now + 0.34)

    // Subtle dark minor-second dissonance (D3 + Eb3) low-passed
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(420, now)
    filter.Q.setValueAtTime(1.2, now)

    const dissGain = ctx.createGain()
    dissGain.gain.setValueAtTime(0.0001, now)
    dissGain.gain.linearRampToValueAtTime(0.045, now + 0.02)
    dissGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)

    filter.connect(dissGain)
    dissGain.connect(ctx.destination)

    for (const freq of [146.83, 155.56]) {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now)
      osc.connect(filter)
      osc.start(now)
      osc.stop(now + 0.3)
    }
  }

  /** Descending low-pass time-slow whoosh entering Bullet-Time. */
  playBulletTimeIn(): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(380, now)
    osc.frequency.exponentialRampToValueAtTime(98, now + 0.24)

    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(2200, now)
    filter.frequency.exponentialRampToValueAtTime(210, now + 0.24)
    filter.Q.setValueAtTime(2.6, now)

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.1, now + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + 0.29)
  }

  /** Short rising snap-back exiting Bullet-Time. */
  playBulletTimeOut(): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(135, now)
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.14)

    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(280, now)
    filter.frequency.exponentialRampToValueAtTime(2100, now + 0.14)
    filter.Q.setValueAtTime(1.6, now)

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + 0.19)
  }

  /** Minimalist cool/relieved Neo-Noir chord on Autopsie victory. */
  playVictory(): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(1500, now)
    filter.frequency.exponentialRampToValueAtTime(650, now + 0.65)

    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(0.0001, now)
    masterGain.gain.linearRampToValueAtTime(0.09, now + 0.06)
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72)

    filter.connect(masterGain)
    masterGain.connect(ctx.destination)

    // Cool open fifth + ninth voicing (D4, A4, E5) slightly staggered
    const notes = [
      { freq: 293.66, delay: 0 },
      { freq: 440.0, delay: 0.045 },
      { freq: 659.25, delay: 0.095 },
    ]

    for (const note of notes) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.delay)
      osc.connect(filter)
      osc.start(now + note.delay)
      osc.stop(now + 0.76)
    }
  }

  /** Dry, tense low note on Autopsie defeat or new Scar. */
  playDefeat(): void {
    const ctx = this.getContext()
    if (!ctx) return

    const now = ctx.currentTime
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(360, now)
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.42)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.12, now + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46)

    filter.connect(gain)
    gain.connect(ctx.destination)

    const oscA = ctx.createOscillator()
    oscA.type = 'sawtooth'
    oscA.frequency.setValueAtTime(110, now)
    oscA.frequency.exponentialRampToValueAtTime(98, now + 0.42)

    const oscB = ctx.createOscillator()
    oscB.type = 'triangle'
    oscB.frequency.setValueAtTime(116.54, now)

    oscA.connect(filter)
    oscB.connect(filter)
    oscA.start(now)
    oscB.start(now)
    oscA.stop(now + 0.48)
    oscB.stop(now + 0.48)
  }
}

export const sfxService = new ProceduralSfxEngine()
