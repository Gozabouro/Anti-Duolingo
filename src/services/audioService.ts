/**
 * Isolated Audio & Voice Service for 23:42 — GLEIS 7.
 *
 * Audit-hardened architecture:
 * - Strict Mic FSM (`idle | starting | listening | stopping`): rejects re-entry until `idle`,
 *   keeps SFX & station ambience muted until actual `onend` (or safety watchdog), wraps ctor & start().
 * - ElevenLabs Flash v2.5 with autonomous fetch + play-start timeouts; only locks out browser TTS
 *   once `audio.play()` actually starts (Chrome autoplay rejection triggers immediate fallback).
 * - Guaranteed `onEnd` lifecycle reset on completed, cancelled, or failed playback.
 * - Strict TTS block inside `audioService` whenever mic is not `idle`.
 * - Single centralized `stopAllMedia()` cleanup across ambience, TTS, SFX, mic, and timers.
 */

import {
  ELEVENLABS_MODEL_ID,
  ELEVENLABS_VOICE_IDS,
  type VoicePersona,
} from '../constants/voices'
import type { MicState } from '../types/game'
import { sfxService } from './sfxService'

export type { VoicePersona }

export interface SpeakOptions {
  lang?: string
  rate?: number
  pitch?: number
  voicePersona?: VoicePersona
  /** When true, invoke TTS synchronously inside the caller's click gesture. */
  immediate?: boolean
  onStart?: () => void
  onEnd?: () => void
}

export interface TTSProvider {
  readonly name: string
  isSupported(): boolean
  speak(text: string, options?: SpeakOptions): void
  stop(): void
}

export interface PushToTalkCallbacks {
  onStateChange?: (state: MicState) => void
  onListeningChange?: (isListening: boolean) => void
  onTranscriptUpdate?: (transcript: string) => void
  onFinalResult?: (transcript: string) => void
  onError?: (message: string) => void
}

export interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike | undefined
}

export interface SpeechRecognitionResultListLike {
  length: number
  [index: number]: SpeechRecognitionResultLike | undefined
}

export interface SpeechRecognitionEventLike extends Event {
  resultIndex: number
  results: SpeechRecognitionResultListLike
}

export interface SpeechRecognitionErrorEventLike extends Event {
  error: string
  message?: string
}

export interface SpeechRecognitionLike extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: ((this: SpeechRecognitionLike, ev: Event) => void) | null
  onresult: ((this: SpeechRecognitionLike, ev: SpeechRecognitionEventLike) => void) | null
  onerror: ((this: SpeechRecognitionLike, ev: SpeechRecognitionErrorEventLike) => void) | null
  onend: ((this: SpeechRecognitionLike, ev: Event) => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
    webkitAudioContext?: typeof AudioContext
  }
}

/* ============================================================================
 * 1A. BROWSER SPEECH TTS PROVIDER (Fallback — Masculine German Priority)
 * ========================================================================== */

const MALE_GERMAN_VOICE_PATTERN = /stefan|hans|martin|conrad|de-de-x-deb|markus|yannick|male/i
const FEMALE_GERMAN_VOICE_PATTERN = /anna|katja|amala|hedda|vicki|petra|de-de-x-dea|de-de-x-deg|female/i

class BrowserSpeechTTSProvider implements TTSProvider {
  readonly name = 'browser-speech-synthesis'
  private cachedVoices: SpeechSynthesisVoice[] = []
  private activeUtteranceId = 0
  private fallbackTimerId: number | null = null
  private activeOnEnd: (() => void) | null = null

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.refreshVoices()
      const handleVoicesChanged = () => {
        this.refreshVoices()
      }
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged)
      }
      window.speechSynthesis.onvoiceschanged = handleVoicesChanged
    }
  }

  private refreshVoices(): void {
    try {
      const voices = window.speechSynthesis.getVoices()
      if (voices.length > 0) {
        this.cachedVoices = voices
      }
    } catch {
      // Ignore browser voice enumeration errors
    }
  }

  private pickGermanVoice(targetLang: string, persona: VoicePersona): SpeechSynthesisVoice | null {
    if (this.cachedVoices.length === 0) {
      this.refreshVoices()
    }
    if (this.cachedVoices.length === 0) {
      return null
    }

    const normalizedTarget = targetLang.toLowerCase()
    const exactVoices = this.cachedVoices.filter(
      (v) =>
        v.lang.toLowerCase() === normalizedTarget ||
        v.lang.toLowerCase().replace('_', '-') === normalizedTarget,
    )
    const germanVoices =
      exactVoices.length > 0
        ? exactVoices
        : this.cachedVoices.filter((v) => v.lang.toLowerCase().startsWith('de'))

    if (germanVoices.length === 0) return null

    if (persona === 'male' || persona === 'male_conductor' || persona === 'male_barista') {
      const maleVoices = germanVoices.filter((v) =>
        MALE_GERMAN_VOICE_PATTERN.test(`${v.name} ${v.voiceURI}`),
      )
      if (maleVoices.length > 0) {
        if (persona === 'male_barista' && maleVoices.length > 2) {
          return maleVoices[2] ?? maleVoices[0]
        }
        return persona === 'male_conductor' && maleVoices.length > 1
          ? maleVoices[1] ?? maleVoices[0]
          : maleVoices[0]
      }
    } else {
      const femaleVoice = germanVoices.find((v) =>
        FEMALE_GERMAN_VOICE_PATTERN.test(`${v.name} ${v.voiceURI}`),
      )
      if (femaleVoice) return femaleVoice
    }

    const preferred = germanVoices.find((v) => /google|microsoft|apple/i.test(v.name))
    return preferred ?? germanVoices[0] ?? null
  }

  private clearFallbackTimer(): void {
    if (this.fallbackTimerId !== null) {
      window.clearTimeout(this.fallbackTimerId)
      this.fallbackTimerId = null
    }
  }

  private flushActiveOnEnd(): void {
    const cb = this.activeOnEnd
    this.activeOnEnd = null
    cb?.()
  }

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window
  }

  speak(text: string, options: SpeakOptions = {}): void {
    const cleanText = text.trim()
    if (!cleanText) {
      options.onEnd?.()
      return
    }

    if (!this.isSupported()) {
      window.setTimeout(() => {
        options.onEnd?.()
      }, 0)
      return
    }

    this.stop()

    const utteranceId = ++this.activeUtteranceId
    this.activeOnEnd = options.onEnd ?? null

    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel()
      }
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume()
      }
    } catch {
      // Ignore cancel/resume quirks
    }

    const persona: VoicePersona = options.voicePersona ?? 'male'
    const lang = options.lang ?? 'de-DE'
    const rate = options.rate ?? 0.9
    const pitch =
      options.pitch ??
      (persona === 'male'
        ? 0.8
        : persona === 'male_conductor'
          ? 0.88
          : persona === 'male_barista'
            ? 0.96
            : 1.0)

    const utterance = new SpeechSynthesisUtterance(cleanText)
    utterance.lang = lang
    utterance.rate = rate
    utterance.pitch = pitch
    utterance.volume = 1

    const voice = this.pickGermanVoice(lang, persona)
    if (voice) {
      utterance.voice = voice
    }

    let ended = false
    const finishOnce = () => {
      if (ended || utteranceId !== this.activeUtteranceId) return
      ended = true
      this.clearFallbackTimer()
      this.flushActiveOnEnd()
    }

    utterance.onstart = () => {
      if (utteranceId !== this.activeUtteranceId) return
      options.onStart?.()
    }

    utterance.onend = finishOnce
    utterance.onerror = finishOnce

    try {
      window.speechSynthesis.speak(utterance)
      const maxDurationMs = Math.max(4500, cleanText.length * 160)
      this.fallbackTimerId = window.setTimeout(finishOnce, maxDurationMs)
    } catch {
      finishOnce()
    }
  }

  stop(): void {
    this.activeUtteranceId += 1
    this.clearFallbackTimer()
    if (this.isSupported()) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel()
        }
      } catch {
        // Ignore browser speechSynthesis cancel errors
      }
    }
    this.flushActiveOnEnd()
  }
}

/* ============================================================================
 * 1B. ELEVENLABS TTS PROVIDER (eleven_flash_v2_5 + Play-Start Fallback)
 * ========================================================================== */

const ELEVENLABS_FETCH_TIMEOUT_MS = 8000
const ELEVENLABS_PLAY_START_TIMEOUT_MS = 3500

export class ElevenLabsTTSProvider implements TTSProvider {
  readonly name = 'elevenlabs-flash-v2.5'
  private apiKey: string
  private readonly fallback: TTSProvider
  private activeRequestId = 0
  private abortController: AbortController | null = null
  private activeAudio: HTMLAudioElement | null = null
  private activeObjectUrl: string | null = null
  private fetchTimeoutId: number | null = null
  private playStartTimeoutId: number | null = null
  private activeOnEnd: (() => void) | null = null

  constructor(apiKey: string, fallback: TTSProvider) {
    this.apiKey = apiKey.trim()
    this.fallback = fallback
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey.trim()
  }

  isSupported(): boolean {
    return typeof window !== 'undefined' && typeof fetch === 'function'
  }

  private clearTimers(): void {
    if (this.fetchTimeoutId !== null) {
      window.clearTimeout(this.fetchTimeoutId)
      this.fetchTimeoutId = null
    }
    if (this.playStartTimeoutId !== null) {
      window.clearTimeout(this.playStartTimeoutId)
      this.playStartTimeoutId = null
    }
  }

  private cancelBrowserSpeechQueue(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore browser speechSynthesis cancel errors
      }
    }
  }

  private cleanupAudio(): void {
    if (this.activeAudio) {
      const audio = this.activeAudio
      this.activeAudio = null
      audio.onplay = null
      audio.onplaying = null
      audio.onended = null
      audio.onerror = null
      try {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      } catch {
        // Ignore media cleanup errors
      }
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl)
      this.activeObjectUrl = null
    }
  }

  private flushActiveOnEnd(): void {
    const cb = this.activeOnEnd
    this.activeOnEnd = null
    cb?.()
  }

  speak(text: string, options: SpeakOptions = {}): void {
    const cleanText = text.trim()
    if (!cleanText) {
      options.onEnd?.()
      return
    }

    if (!this.isSupported()) {
      this.fallback.speak(cleanText, options)
      return
    }

    this.stop()
    this.cancelBrowserSpeechQueue()

    const requestId = ++this.activeRequestId
    this.activeOnEnd = options.onEnd ?? null

    const persona: VoicePersona = options.voicePersona ?? 'male'
    const voiceId = ELEVENLABS_VOICE_IDS[persona]
    const speed = Math.min(1.2, Math.max(0.7, options.rate ?? 0.9))
    const controller = new AbortController()
    this.abortController = controller

    // Only lock out browser fallback once 'playing' fires or audio.play() resolves without prior error
    let playbackStarted = false
    let hadErrorBeforePlay = false
    let fallbackTriggered = false
    let finished = false
    let timedOutFetch = false

    const finishOnce = () => {
      if (finished || requestId !== this.activeRequestId) return
      finished = true
      this.clearTimers()
      this.cleanupAudio()
      this.flushActiveOnEnd()
    }

    const runFallbackBeforePlaybackStart = (reason: string) => {
      if (playbackStarted || fallbackTriggered || finished || requestId !== this.activeRequestId) {
        finishOnce()
        return
      }
      fallbackTriggered = true
      this.clearTimers()
      this.cleanupAudio()
      const handoffOnEnd = this.activeOnEnd ?? undefined
      this.activeOnEnd = null
      console.warn(`[AudioService] ${reason} — silent fallback to browser TTS`)
      this.fallback.speak(cleanText, { ...options, onEnd: handoffOnEnd })
    }

    this.fetchTimeoutId = window.setTimeout(() => {
      if (requestId !== this.activeRequestId || playbackStarted || finished) return
      timedOutFetch = true
      controller.abort()
      runFallbackBeforePlaybackStart(`/api/tts fetch timeout (voiceId=${voiceId})`)
    }, ELEVENLABS_FETCH_TIMEOUT_MS)

    void (async () => {
      try {
        let response = await fetch('/api/tts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: cleanText,
            voiceId,
            rate: speed,
          }),
          signal: controller.signal,
        })

        // Direct client-key fallback is strictly DEV-only; production uses /api/tts exclusively
        const allowDevDirectFallback = Boolean(import.meta.env.DEV && this.apiKey)
        if ((response.status === 404 || response.status === 503) && allowDevDirectFallback) {
          response = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
            {
              method: 'POST',
              headers: {
                'xi-api-key': this.apiKey,
                'Content-Type': 'application/json',
                Accept: 'audio/mpeg',
              },
              body: JSON.stringify({
                text: cleanText,
                model_id: ELEVENLABS_MODEL_ID,
                voice_settings: {
                  stability: 0.55,
                  similarity_boost: 0.78,
                  speed,
                },
              }),
              signal: controller.signal,
            },
          )
        }

        if (requestId !== this.activeRequestId || finished || fallbackTriggered) return

        if (!response.ok) {
          runFallbackBeforePlaybackStart(
            `/api/tts HTTP ${response.status} (voiceId=${voiceId})`,
          )
          return
        }

        const audioBlob = await response.blob()
        if (requestId !== this.activeRequestId || finished || fallbackTriggered) return

        if (this.fetchTimeoutId !== null) {
          window.clearTimeout(this.fetchTimeoutId)
          this.fetchTimeoutId = null
        }

        const objectUrl = URL.createObjectURL(audioBlob)
        const audio = new Audio(objectUrl)
        this.activeAudio = audio
        this.activeObjectUrl = objectUrl

        const markPlaybackStarted = () => {
          if (
            requestId !== this.activeRequestId ||
            playbackStarted ||
            hadErrorBeforePlay ||
            finished ||
            fallbackTriggered
          ) {
            return
          }
          playbackStarted = true
          if (this.playStartTimeoutId !== null) {
            window.clearTimeout(this.playStartTimeoutId)
            this.playStartTimeoutId = null
          }
          options.onStart?.()
        }

        audio.onplaying = markPlaybackStarted
        audio.onended = finishOnce
        audio.onerror = () => {
          if (!playbackStarted) {
            hadErrorBeforePlay = true
            runFallbackBeforePlaybackStart('ElevenLabs audio element error before playing')
          } else {
            finishOnce()
          }
        }

        this.playStartTimeoutId = window.setTimeout(() => {
          if (requestId !== this.activeRequestId || playbackStarted || finished) return
          runFallbackBeforePlaybackStart('ElevenLabs playback start timeout')
        }, ELEVENLABS_PLAY_START_TIMEOUT_MS)

        this.cancelBrowserSpeechQueue()
        await audio.play()
        if (!hadErrorBeforePlay) {
          markPlaybackStarted()
        }
      } catch (err) {
        if (requestId !== this.activeRequestId || finished || fallbackTriggered) {
          return
        }
        if (controller.signal.aborted && !timedOutFetch) {
          finishOnce()
          return
        }
        if (!playbackStarted) {
          hadErrorBeforePlay = true
          runFallbackBeforePlaybackStart(
            `ElevenLabs failed before audio.play() (${err instanceof Error ? err.message : 'error'})`,
          )
        } else {
          console.warn('[AudioService] ElevenLabs audio playback interrupted:', err)
          finishOnce()
        }
      }
    })()
  }

  stop(): void {
    this.activeRequestId += 1
    this.clearTimers()
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }
    this.cleanupAudio()
    this.fallback.stop()
    this.cancelBrowserSpeechQueue()
    this.flushActiveOnEnd()
  }
}

/* ============================================================================
 * 2. PROCEDURAL STATION AMBIENCE (Web Audio API + Bullet-Time + Mic Ducking)
 * ========================================================================== */

const NORMAL_FILTER_HZ = 2900
const BULLET_TIME_FILTER_HZ = 230
const NORMAL_MASTER_GAIN = 0.14
const BULLET_TIME_MASTER_GAIN = 0.1
const MIC_DUCKED_GAIN = 0.0001

class StationAmbienceEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private bulletTimeFilter: BiquadFilterNode | null = null
  private activeNodes: AudioNode[] = []
  private stoppableSources: Array<{ stop: (when?: number) => void }> = []
  private isRunning = false
  private isBulletTime = false
  private isMicDucked = false

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return null

    if (this.ctx && this.ctx.state === 'closed') {
      this.ctx = null
      this.isRunning = false
      this.masterGain = null
      this.bulletTimeFilter = null
      this.activeNodes = []
      this.stoppableSources = []
    }

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx()
      } catch {
        return null
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay policy may block until next gesture
      })
    }
    return this.ctx
  }

  private getTargetGain(): number {
    if (this.isMicDucked) return MIC_DUCKED_GAIN
    return this.isBulletTime ? BULLET_TIME_MASTER_GAIN : NORMAL_MASTER_GAIN
  }

  private applyGainRamp(durationSeconds: number): void {
    if (!this.isRunning || !this.ctx || !this.masterGain || this.ctx.state === 'closed') return
    const now = this.ctx.currentTime
    try {
      this.masterGain.gain.cancelScheduledValues(now)
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now)
      this.masterGain.gain.linearRampToValueAtTime(this.getTargetGain(), now + durationSeconds)
    } catch {
      // Ignore audio param errors
    }
  }

  private createStationNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const durationSeconds = 6
    const sampleRate = ctx.sampleRate
    const length = sampleRate * durationSeconds
    const buffer = ctx.createBuffer(2, length, sampleRate)

    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      let lastOut = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        lastOut = (lastOut + 0.024 * white) / 1.024
        data[i] = lastOut * 2.4
      }

      const fadeSamples = Math.min(Math.floor(sampleRate * 0.15), Math.floor(length / 4))
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples
        const endIdx = length - fadeSamples + i
        data[endIdx] = data[endIdx] * (1 - t) + data[i] * t
      }
    }

    return buffer
  }

  start(): void {
    const ctx = this.ensureContext()
    if (!ctx) return

    if (this.isRunning) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {})
      }
      this.setBulletTime(false)
      this.applyGainRamp(0.2)
      return
    }

    const now = ctx.currentTime

    const bulletFilter = ctx.createBiquadFilter()
    bulletFilter.type = 'lowpass'
    bulletFilter.frequency.setValueAtTime(NORMAL_FILTER_HZ, now)
    bulletFilter.Q.setValueAtTime(0.75, now)

    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(0.0001, now)
    masterGain.gain.linearRampToValueAtTime(
      this.isMicDucked ? MIC_DUCKED_GAIN : NORMAL_MASTER_GAIN,
      now + 0.7,
    )

    bulletFilter.connect(masterGain)
    masterGain.connect(ctx.destination)

    const noiseSource = ctx.createBufferSource()
    noiseSource.buffer = this.createStationNoiseBuffer(ctx)
    noiseSource.loop = true

    const hallShapeFilter = ctx.createBiquadFilter()
    hallShapeFilter.type = 'bandpass'
    hallShapeFilter.frequency.setValueAtTime(210, now)
    hallShapeFilter.Q.setValueAtTime(0.55, now)

    const noiseGain = ctx.createGain()
    noiseGain.gain.setValueAtTime(0.85, now)

    noiseSource.connect(hallShapeFilter)
    hallShapeFilter.connect(noiseGain)
    noiseGain.connect(bulletFilter)

    const humOscA = ctx.createOscillator()
    humOscA.type = 'sine'
    humOscA.frequency.setValueAtTime(55, now)

    const humOscB = ctx.createOscillator()
    humOscB.type = 'triangle'
    humOscB.frequency.setValueAtTime(110.4, now)

    const humGain = ctx.createGain()
    humGain.gain.setValueAtTime(0.055, now)

    humOscA.connect(humGain)
    humOscB.connect(humGain)
    humGain.connect(bulletFilter)

    const lfoOsc = ctx.createOscillator()
    lfoOsc.type = 'sine'
    lfoOsc.frequency.setValueAtTime(0.09, now)

    const lfoDepth = ctx.createGain()
    lfoDepth.gain.setValueAtTime(55, now)

    lfoOsc.connect(lfoDepth)
    lfoDepth.connect(hallShapeFilter.frequency)

    noiseSource.start(now)
    humOscA.start(now)
    humOscB.start(now)
    lfoOsc.start(now)

    this.bulletTimeFilter = bulletFilter
    this.masterGain = masterGain
    this.activeNodes = [
      bulletFilter,
      masterGain,
      hallShapeFilter,
      noiseGain,
      humGain,
      lfoDepth,
      noiseSource,
      humOscA,
      humOscB,
      lfoOsc,
    ]
    this.stoppableSources = [noiseSource, humOscA, humOscB, lfoOsc]
    this.isRunning = true
    this.isBulletTime = false
  }

  setMicDucking(active: boolean): void {
    if (this.isMicDucked === active) return
    this.isMicDucked = active
    this.applyGainRamp(active ? 0.05 : 0.25)
  }

  setBulletTime(active: boolean): void {
    if (!this.isRunning || !this.ctx || !this.bulletTimeFilter || !this.masterGain) {
      return
    }
    if (this.ctx.state === 'closed') return
    if (this.isBulletTime === active) return
    this.isBulletTime = active

    const now = this.ctx.currentTime
    const rampDuration = active ? 0.12 : 0.22

    this.bulletTimeFilter.frequency.cancelScheduledValues(now)
    this.bulletTimeFilter.frequency.setValueAtTime(this.bulletTimeFilter.frequency.value, now)
    this.bulletTimeFilter.frequency.exponentialRampToValueAtTime(
      active ? BULLET_TIME_FILTER_HZ : NORMAL_FILTER_HZ,
      now + rampDuration,
    )

    this.bulletTimeFilter.Q.cancelScheduledValues(now)
    this.bulletTimeFilter.Q.setValueAtTime(this.bulletTimeFilter.Q.value, now)
    this.bulletTimeFilter.Q.linearRampToValueAtTime(active ? 2.4 : 0.75, now + rampDuration)

    this.applyGainRamp(rampDuration)
  }

  stop(): void {
    if (!this.isRunning || !this.ctx || !this.masterGain) return

    const ctx = this.ctx
    const now = ctx.currentTime
    const nodesToDispose = [...this.activeNodes]
    const sourcesToStop = [...this.stoppableSources]

    try {
      this.masterGain.gain.cancelScheduledValues(now)
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now)
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.2)
    } catch {
      // Ignore gain scheduling errors on closed context
    }

    this.isRunning = false
    this.isBulletTime = false
    this.isMicDucked = false
    this.bulletTimeFilter = null
    this.masterGain = null
    this.activeNodes = []
    this.stoppableSources = []

    window.setTimeout(() => {
      for (const source of sourcesToStop) {
        try {
          source.stop()
        } catch {
          // Already stopped
        }
      }
      for (const node of nodesToDispose) {
        try {
          node.disconnect()
        } catch {
          // Already disconnected
        }
      }
    }, 250)
  }
}

/* ============================================================================
 * 3. STRICT TAP-TO-TALK SPEECH RECOGNITION FSM (idle|starting|listening|stopping)
 * ========================================================================== */

const START_INIT_TIMEOUT_MS = 4000
const STOP_SAFETY_TIMEOUT_MS = 1500
const POST_MIC_TTS_COOLDOWN_MS = 250

export interface TapToTalkHooks {
  onMicBusyChange?: (busy: boolean) => void
  getConstructor?: () => SpeechRecognitionConstructor | null
}

export class TapToTalkEngine {
  private recognition: SpeechRecognitionLike | null = null
  private state: MicState = 'idle'
  private shouldEmitResult = false
  private hasEmittedFinal = false
  private latestTranscript = ''
  private callbacks: PushToTalkCallbacks = {}
  private startInitTimerId: number | null = null
  private stopSafetyTimerId: number | null = null
  private lastMicStoppedAt = 0
  private sessionId = 0
  private readonly hooks: TapToTalkHooks

  constructor(hooks: TapToTalkHooks = {}) {
    this.hooks = hooks
  }

  private getConstructor(): SpeechRecognitionConstructor | null {
    if (this.hooks.getConstructor) {
      return this.hooks.getConstructor()
    }
    if (typeof window === 'undefined') return null
    return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null
  }

  private clearTimers(): void {
    if (this.startInitTimerId !== null) {
      window.clearTimeout(this.startInitTimerId)
      this.startInitTimerId = null
    }
    if (this.stopSafetyTimerId !== null) {
      window.clearTimeout(this.stopSafetyTimerId)
      this.stopSafetyTimerId = null
    }
  }

  private setState(nextState: MicState): void {
    const prevBusy = this.state !== 'idle'
    const nextBusy = nextState !== 'idle'
    this.state = nextState
    if (prevBusy !== nextBusy) {
      this.hooks.onMicBusyChange?.(nextBusy)
    }
    this.callbacks.onStateChange?.(nextState)
    this.callbacks.onListeningChange?.(nextState === 'starting' || nextState === 'listening')
  }

  private abortExistingRecognition(): void {
    this.clearTimers()
    if (this.recognition) {
      const old = this.recognition
      this.recognition = null
      old.onstart = null
      old.onresult = null
      old.onerror = null
      old.onend = null
      try {
        old.abort()
      } catch {
        // Ignore abort errors on already-stopped instances
      }
    }
  }

  private finalizeSession(emitResult: boolean): void {
    this.clearTimers()
    if (this.recognition) {
      this.recognition.onstart = null
      this.recognition.onresult = null
      this.recognition.onerror = null
      this.recognition.onend = null
      this.recognition = null
    }
    this.lastMicStoppedAt = Date.now()
    const callbacksSnapshot = this.callbacks
    const shouldEmit = emitResult && this.shouldEmitResult && !this.hasEmittedFinal
    const transcriptToSend = this.latestTranscript.trim()

    if (shouldEmit) {
      this.hasEmittedFinal = true
    }
    this.shouldEmitResult = false
    this.latestTranscript = ''

    // Transition to idle releases micActive / ambience ducking ONLY HERE (on actual onend or watchdog)
    this.setState('idle')

    if (shouldEmit) {
      callbacksSnapshot.onFinalResult?.(transcriptToSend)
    }
  }

  getState(): MicState {
    return this.state
  }

  isSupported(): boolean {
    return this.getConstructor() !== null
  }

  getMsSinceLastMicStop(): number {
    if (this.lastMicStoppedAt === 0) return Number.POSITIVE_INFINITY
    return Date.now() - this.lastMicStoppedAt
  }

  start(callbacks: PushToTalkCallbacks): boolean {
    // Strict FSM guard: forbid starting a new recognition while not strictly idle
    if (this.state !== 'idle') {
      return false
    }

    const RecognitionCtor = this.getConstructor()
    if (!RecognitionCtor) {
      callbacks.onStateChange?.('idle')
      callbacks.onListeningChange?.(false)
      callbacks.onError?.(
        'Reconnaissance vocale non supportée sur ce navigateur. Basculez en Mode Furtif.',
      )
      return false
    }

    const currentSessionId = ++this.sessionId
    this.callbacks = callbacks
    this.latestTranscript = ''
    this.shouldEmitResult = true
    this.hasEmittedFinal = false

    let recognition: SpeechRecognitionLike
    try {
      recognition = new RecognitionCtor()
      recognition.lang = 'de-DE'
      recognition.continuous = true
      recognition.interimResults = true
      recognition.maxAlternatives = 1
    } catch {
      this.shouldEmitResult = false
      this.callbacks.onStateChange?.('idle')
      this.callbacks.onListeningChange?.(false)
      this.callbacks.onError?.('Impossible d’initialiser le micro. Basculez en Mode Furtif.')
      return false
    }

    this.recognition = recognition
    this.setState('starting')

    recognition.onstart = () => {
      if (this.sessionId !== currentSessionId || this.recognition !== recognition) return
      if (this.startInitTimerId !== null) {
        window.clearTimeout(this.startInitTimerId)
        this.startInitTimerId = null
      }
      if (this.state === 'starting') {
        this.setState('listening')
      }
    }

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (this.sessionId !== currentSessionId || this.recognition !== recognition) return

      let finalChunk = ''
      let interimChunk = ''

      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i]
        if (!result) continue
        const text = result[0]?.transcript ?? ''
        if (!text) continue
        if (result.isFinal) {
          finalChunk += `${text} `
        } else {
          interimChunk += `${text} `
        }
      }

      const cleanFinal = finalChunk.trim()
      const cleanInterim = interimChunk.trim()
      const combined = `${cleanFinal} ${cleanInterim}`.replace(/\s+/g, ' ').trim()
      const candidate = combined || cleanFinal || cleanInterim

      if (candidate) {
        this.latestTranscript = candidate
        this.callbacks.onTranscriptUpdate?.(candidate)
      }
    }

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (this.sessionId !== currentSessionId || this.recognition !== recognition) return

      if (event.error === 'aborted') {
        return
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.shouldEmitResult = false
        this.callbacks.onError?.(
          'Accès au micro refusé. Autorisez le micro ou passez en Mode Furtif.',
        )
        return
      }
      if (event.error === 'audio-capture') {
        this.shouldEmitResult = false
        this.callbacks.onError?.('Aucun micro détecté sur cet appareil.')
        return
      }
      if (event.error === 'no-speech') {
        return
      }
      if (!this.latestTranscript.trim()) {
        this.shouldEmitResult = false
        this.callbacks.onError?.('Capture vocale interrompue. Appuyez pour réessayer.')
      }
    }

    recognition.onend = () => {
      if (this.sessionId !== currentSessionId || this.recognition !== recognition) return
      this.finalizeSession(true)
    }

    this.startInitTimerId = window.setTimeout(() => {
      if (this.sessionId !== currentSessionId || this.state !== 'starting') return
      this.shouldEmitResult = false
      this.abortExistingRecognition()
      this.setState('idle')
      this.callbacks.onError?.('Le micro met trop de temps à démarrer. Réessayez.')
    }, START_INIT_TIMEOUT_MS)

    try {
      recognition.start()
      return true
    } catch {
      this.shouldEmitResult = false
      this.abortExistingRecognition()
      this.setState('idle')
      this.callbacks.onError?.('Impossible de démarrer le micro. Réessayez.')
      return false
    }
  }

  stop(): void {
    // Only transition to stopping from starting or listening; ignore duplicate taps while stopping/idle
    if (this.state !== 'starting' && this.state !== 'listening') {
      return
    }

    if (this.startInitTimerId !== null) {
      window.clearTimeout(this.startInitTimerId)
      this.startInitTimerId = null
    }

    // Move to 'stopping' while KEEPING micBusy (SFX + ambience muted) active until actual onend!
    this.setState('stopping')

    if (!this.recognition) {
      this.finalizeSession(true)
      return
    }

    const currentRecognition = this.recognition
    const currentSessionId = this.sessionId

    try {
      currentRecognition.stop()
    } catch {
      this.abortExistingRecognition()
      this.finalizeSession(true)
      return
    }

    this.stopSafetyTimerId = window.setTimeout(() => {
      if (this.sessionId !== currentSessionId || this.recognition !== currentRecognition) return
      this.abortExistingRecognition()
      this.finalizeSession(true)
    }, STOP_SAFETY_TIMEOUT_MS)
  }

  cancel(): void {
    this.sessionId += 1
    this.abortExistingRecognition()
    this.lastMicStoppedAt = Date.now()
    this.shouldEmitResult = false
    this.hasEmittedFinal = false
    this.latestTranscript = ''
    if (this.state !== 'idle') {
      this.setState('idle')
    }
  }
}

/* ============================================================================
 * PUBLIC SINGLETON FACADE
 * ========================================================================== */

const browserTTSProvider = new BrowserSpeechTTSProvider()
const elevenLabsTTSProvider = new ElevenLabsTTSProvider('', browserTTSProvider)
let ttsProvider: TTSProvider = elevenLabsTTSProvider
const ambienceEngine = new StationAmbienceEngine()
const tapToTalkEngine = new TapToTalkEngine({
  onMicBusyChange: (busy) => {
    sfxService.setMicActive(busy)
    ambienceEngine.setMicDucking(busy)
  },
})

let pendingSpeakTimerId: number | null = null
let speakGenerationId = 0
let lastSpokenKey = ''
let lastSpokenAt = 0
const DUPLICATE_SPEAK_WINDOW_MS = 350

function clearPendingSpeakTimer(): void {
  if (pendingSpeakTimerId !== null) {
    window.clearTimeout(pendingSpeakTimerId)
    pendingSpeakTimerId = null
  }
}

export const audioService = {
  setTTSProvider(provider: TTSProvider): void {
    if (ttsProvider === provider) return
    speakGenerationId += 1
    clearPendingSpeakTimer()
    ttsProvider.stop()
    ttsProvider = provider
  },

  setElevenLabsApiKey(apiKey: string): void {
    elevenLabsTTSProvider.setApiKey(apiKey.trim())
    if (ttsProvider !== elevenLabsTTSProvider) {
      speakGenerationId += 1
      clearPendingSpeakTimer()
      ttsProvider.stop()
      ttsProvider = elevenLabsTTSProvider
    }
  },

  startStationAmbience(): void {
    ambienceEngine.start()
  },

  setBulletTimeFilter(active: boolean): void {
    ambienceEngine.setBulletTime(active)
  },

  stopStationAmbience(): void {
    ambienceEngine.stop()
  },

  /** Strictly blocked while microphone FSM is not `idle` (prevents Android audio/STT collisions). */
  speakGerman(text: string, options: SpeakOptions = {}): void {
    if (tapToTalkEngine.getState() !== 'idle') {
      options.onEnd?.()
      return
    }

    const cleanText = text.trim()
    if (!cleanText) {
      options.onEnd?.()
      return
    }

    const persona: VoicePersona = options.voicePersona ?? 'male'
    const spokenKey = `${persona}::${cleanText}`
    const now = Date.now()
    if (spokenKey === lastSpokenKey && now - lastSpokenAt < DUPLICATE_SPEAK_WINDOW_MS) {
      options.onEnd?.()
      return
    }
    lastSpokenKey = spokenKey
    lastSpokenAt = now

    const generationId = ++speakGenerationId
    clearPendingSpeakTimer()

    const mergedOptions: SpeakOptions = {
      lang: 'de-DE',
      rate: 0.9,
      voicePersona: persona,
      pitch:
        options.pitch ??
        (persona === 'male'
          ? 0.8
          : persona === 'male_conductor'
            ? 0.88
            : persona === 'male_barista'
              ? 0.96
              : 1.0),
      ...options,
    }

    if (options.immediate) {
      ttsProvider.speak(cleanText, mergedOptions)
      return
    }

    const elapsedSinceMic = tapToTalkEngine.getMsSinceLastMicStop()
    const remainingCooldown = POST_MIC_TTS_COOLDOWN_MS - elapsedSinceMic

    if (remainingCooldown > 0) {
      pendingSpeakTimerId = window.setTimeout(() => {
        pendingSpeakTimerId = null
        if (generationId !== speakGenerationId || tapToTalkEngine.getState() !== 'idle') {
          options.onEnd?.()
          return
        }
        ttsProvider.speak(cleanText, mergedOptions)
      }, remainingCooldown)
      return
    }

    ttsProvider.speak(cleanText, mergedOptions)
  },

  stopSpeaking(): void {
    speakGenerationId += 1
    lastSpokenKey = ''
    clearPendingSpeakTimer()
    ttsProvider.stop()
  },

  getMicState(): MicState {
    return tapToTalkEngine.getState()
  },

  isPushToTalkSupported(): boolean {
    return tapToTalkEngine.isSupported()
  },

  startPushToTalk(callbacks: PushToTalkCallbacks): boolean {
    if (tapToTalkEngine.getState() !== 'idle') {
      return false
    }
    speakGenerationId += 1
    lastSpokenKey = ''
    clearPendingSpeakTimer()
    ttsProvider.stop()
    return tapToTalkEngine.start(callbacks)
  },

  stopPushToTalk(): void {
    tapToTalkEngine.stop()
  },

  cancelPushToTalk(): void {
    tapToTalkEngine.cancel()
  },

  /** Single centralized multimedia cleanup covering ambience, TTS, SFX, mic, and pending timers. */
  stopAllMedia(): void {
    speakGenerationId += 1
    lastSpokenKey = ''
    clearPendingSpeakTimer()
    tapToTalkEngine.cancel()
    ttsProvider.stop()
    ambienceEngine.stop()
    sfxService.stopAllActive()
  },

  stopAll(): void {
    this.stopAllMedia()
  },
}
