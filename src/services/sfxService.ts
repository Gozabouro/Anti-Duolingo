/**
 * Procedural Neo-Noir Web Audio SFX Service (zero external audio files).
 *
 * Hardened for Android Chrome & React StrictMode:
 * - AudioContext unlocked strictly on user gesture.
 * - Independent master GainNode capped at ~55% volume (never affects ElevenLabs).
 * - Automatic suspension & immediate silence while SpeechRecognition mic is active.
 * - Immediate interruption & explicit AudioNode disconnect cleanup on mute or end.
 * - Short deduplication window on terminal cues (victory/defeat) to prevent StrictMode double-fire.
 */

import { getStoredSfxMuted, setStoredSfxMuted } from './storageService'

const MASTER_SFX_GAIN = 0.55
const TERMINAL_SFX_DEDUPE_MS = 350

interface ActiveVoiceHandle {
  sources: Array<{ stop: (when?: number) => void }>
  nodes: AudioNode[]
  cleanupTimerId: number | null
}

class ProceduralSfxEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private muted: boolean = getStoredSfxMuted()
  private micActive = false
  private activeVoices = new Set<ActiveVoiceHandle>()
  private lastTerminalCue = { name: '', at: 0 }

  private ensureUnlockedContext(allowCreate: boolean): {
    ctx: AudioContext
    master: GainNode
  } | null {
    if (this.muted || this.micActive || typeof window === 'undefined') return null

    if (this.ctx && this.ctx.state === 'closed') {
      this.ctx = null
      this.masterGain = null
    }

    if (!this.ctx) {
      if (!allowCreate) return null
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return null
      try {
        this.ctx = new AudioCtx()
        this.masterGain = this.ctx.createGain()
        this.masterGain.gain.setValueAtTime(MASTER_SFX_GAIN, this.ctx.currentTime)
        this.masterGain.connect(this.ctx.destination)
      } catch {
        this.ctx = null
        this.masterGain = null
        return null
      }
    }

    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.setValueAtTime(MASTER_SFX_GAIN, this.ctx.currentTime)
      this.masterGain.connect(this.ctx.destination)
    }

    if (this.ctx.state === 'suspended') {
      if (allowCreate) {
        void this.ctx.resume().catch(() => {
          // Autoplay policy will unlock on next direct gesture
        })
      }
      return null
    }

    if (this.ctx.state !== 'running') {
      return null
    }

    const now = this.ctx.currentTime
    this.masterGain.gain.cancelScheduledValues(now)
    this.masterGain.gain.setValueAtTime(MASTER_SFX_GAIN, now)

    return { ctx: this.ctx, master: this.masterGain }
  }

  private registerVoice(
    sources: Array<{ stop: (when?: number) => void }>,
    nodes: AudioNode[],
    durationMs: number,
  ): void {
    const handle: ActiveVoiceHandle = {
      sources,
      nodes,
      cleanupTimerId: null,
    }
    this.activeVoices.add(handle)

    handle.cleanupTimerId = window.setTimeout(() => {
      this.disposeVoice(handle, false)
    }, durationMs + 60)
  }

  private disposeVoice(handle: ActiveVoiceHandle, forceStop: boolean): void {
    if (!this.activeVoices.has(handle)) return
    this.activeVoices.delete(handle)

    if (handle.cleanupTimerId !== null) {
      window.clearTimeout(handle.cleanupTimerId)
      handle.cleanupTimerId = null
    }

    if (forceStop) {
      for (const source of handle.sources) {
        try {
          source.stop()
        } catch {
          // Already stopped
        }
      }
    }

    for (const node of handle.nodes) {
      try {
        node.disconnect()
      } catch {
        // Already disconnected
      }
    }
  }

  /** Immediately stop and disconnect every currently playing SFX voice. */
  stopAllActive(): void {
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime
      try {
        this.masterGain.gain.cancelScheduledValues(now)
        this.masterGain.gain.setValueAtTime(0.0001, now)
      } catch {
        // Ignore closed context errors
      }
    }

    for (const handle of Array.from(this.activeVoices)) {
      this.disposeVoice(handle, true)
    }
  }

  /** Unlock AudioContext inside a direct user interaction (click / tap). */
  unlock(): void {
    this.ensureUnlockedContext(true)
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    setStoredSfxMuted(muted)
    if (muted) {
      this.stopAllActive()
    } else if (this.ctx && this.ctx.state === 'running' && this.masterGain && !this.micActive) {
      const now = this.ctx.currentTime
      this.masterGain.gain.cancelScheduledValues(now)
      this.masterGain.gain.setValueAtTime(MASTER_SFX_GAIN, now)
    }
  }

  isMicActive(): boolean {
    return this.micActive
  }

  /** Block and silence all SFX while Android SpeechRecognition microphone is active. */
  setMicActive(active: boolean): void {
    this.micActive = active
    if (active) {
      this.stopAllActive()
    } else if (this.ctx && this.ctx.state === 'running' && this.masterGain && !this.muted) {
      const now = this.ctx.currentTime
      this.masterGain.gain.cancelScheduledValues(now)
      this.masterGain.gain.setValueAtTime(MASTER_SFX_GAIN, now)
    }
  }

  /** Dry, discreet mechanical UI tick for buttons & scene switcher (user gesture). */
  playUiTap(): void {
    const audio = this.ensureUnlockedContext(true)
    if (!audio) return
    const { ctx, master } = audio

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
    gain.connect(master)

    osc.start(now)
    osc.stop(now + 0.042)
    this.registerVoice([osc], [osc, filter, gain], 45)
  }

  /** Muted low sub-thump + brief minor-2nd dissonance when NPC suspicion rises. */
  playTensionHit(): void {
    const audio = this.ensureUnlockedContext(false)
    if (!audio) return
    const { ctx, master } = audio

    const now = ctx.currentTime
    const sources: Array<{ stop: (when?: number) => void }> = []
    const nodes: AudioNode[] = []

    const subOsc = ctx.createOscillator()
    const subGain = ctx.createGain()
    subOsc.type = 'sine'
    subOsc.frequency.setValueAtTime(92, now)
    subOsc.frequency.exponentialRampToValueAtTime(46, now + 0.28)

    subGain.gain.setValueAtTime(0.0001, now)
    subGain.gain.linearRampToValueAtTime(0.16, now + 0.014)
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32)

    subOsc.connect(subGain)
    subGain.connect(master)
    subOsc.start(now)
    subOsc.stop(now + 0.34)
    sources.push(subOsc)
    nodes.push(subOsc, subGain)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(420, now)
    filter.Q.setValueAtTime(1.2, now)

    const dissGain = ctx.createGain()
    dissGain.gain.setValueAtTime(0.0001, now)
    dissGain.gain.linearRampToValueAtTime(0.045, now + 0.02)
    dissGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)

    filter.connect(dissGain)
    dissGain.connect(master)
    nodes.push(filter, dissGain)

    for (const freq of [146.83, 155.56]) {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now)
      osc.connect(filter)
      osc.start(now)
      osc.stop(now + 0.3)
      sources.push(osc)
      nodes.push(osc)
    }

    this.registerVoice(sources, nodes, 350)
  }

  /** Descending low-pass time-slow whoosh entering Bullet-Time (user gesture). */
  playBulletTimeIn(): void {
    const audio = this.ensureUnlockedContext(true)
    if (!audio) return
    const { ctx, master } = audio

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
    gain.connect(master)

    osc.start(now)
    osc.stop(now + 0.29)
    this.registerVoice([osc], [osc, filter, gain], 300)
  }

  /** Short rising snap-back exiting Bullet-Time. */
  playBulletTimeOut(): void {
    const audio = this.ensureUnlockedContext(false)
    if (!audio) return
    const { ctx, master } = audio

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
    gain.connect(master)

    osc.start(now)
    osc.stop(now + 0.19)
    this.registerVoice([osc], [osc, filter, gain], 200)
  }

  /** Minimalist cool/relieved Neo-Noir chord on Autopsie victory (StrictMode-safe). */
  playVictory(): void {
    const nowMs = Date.now()
    if (
      this.lastTerminalCue.name === 'victory' &&
      nowMs - this.lastTerminalCue.at < TERMINAL_SFX_DEDUPE_MS
    ) {
      return
    }
    this.lastTerminalCue = { name: 'victory', at: nowMs }

    const audio = this.ensureUnlockedContext(false)
    if (!audio) return
    const { ctx, master } = audio

    const now = ctx.currentTime
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(1500, now)
    filter.frequency.exponentialRampToValueAtTime(650, now + 0.65)

    const voiceGain = ctx.createGain()
    voiceGain.gain.setValueAtTime(0.0001, now)
    voiceGain.gain.linearRampToValueAtTime(0.09, now + 0.06)
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72)

    filter.connect(voiceGain)
    voiceGain.connect(master)

    const sources: Array<{ stop: (when?: number) => void }> = []
    const nodes: AudioNode[] = [filter, voiceGain]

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
      sources.push(osc)
      nodes.push(osc)
    }

    this.registerVoice(sources, nodes, 780)
  }

  /** Dry, tense low note on Autopsie defeat or new Scar (StrictMode-safe). */
  playDefeat(): void {
    const nowMs = Date.now()
    if (
      this.lastTerminalCue.name === 'defeat' &&
      nowMs - this.lastTerminalCue.at < TERMINAL_SFX_DEDUPE_MS
    ) {
      return
    }
    this.lastTerminalCue = { name: 'defeat', at: nowMs }

    const audio = this.ensureUnlockedContext(false)
    if (!audio) return
    const { ctx, master } = audio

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
    gain.connect(master)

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

    this.registerVoice([oscA, oscB], [oscA, oscB, filter, gain], 500)
  }
}

export const sfxService = new ProceduralSfxEngine()
