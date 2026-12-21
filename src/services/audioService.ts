/**
 * Isolated Audio & Voice Service for 23:42 — GLEIS 7.
 *
 * Architecture:
 * - Station Ambience: procedural Web Audio API night train station hum + BiquadFilterNode low-pass for Bullet-Time.
 * - TTS: modular TTSProvider interface (default: browser speechSynthesis de-DE, ready for ElevenLabs v2 swap).
 * - STT Tap-to-Talk: Web Speech API (SpeechRecognition / webkitSpeechRecognition) in de-DE,
 *   hardened for Android Chrome (never loses transcript, never sticks green, 250ms post-mic audio focus guard).
 */

export interface SpeakOptions {
  lang?: string
  rate?: number
  pitch?: number
  /** When true, invoke speechSynthesis synchronously inside the caller's click gesture (unlocks Android autoplay). */
  immediate?: boolean
  onStart?: () => void
  onEnd?: () => void
}

/**
 * Modular TTS interface designed for a drop-in ElevenLabs provider in v2.
 */
export interface TTSProvider {
  readonly name: string
  isSupported(): boolean
  speak(text: string, options?: SpeakOptions): void
  stop(): void
}

export interface PushToTalkCallbacks {
  onListeningChange?: (isListening: boolean) => void
  onTranscriptUpdate?: (transcript: string) => void
  onFinalResult?: (transcript: string) => void
  onError?: (message: string) => void
}

interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike | undefined
}

interface SpeechRecognitionResultListLike {
  length: number
  [index: number]: SpeechRecognitionResultLike | undefined
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number
  results: SpeechRecognitionResultListLike
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string
  message?: string
}

interface SpeechRecognitionLike extends EventTarget {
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

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
    webkitAudioContext?: typeof AudioContext
  }
}

/* ============================================================================
 * 1. MODULAR TTS PROVIDER (Default: window.speechSynthesis de-DE)
 * ========================================================================== */

class BrowserSpeechTTSProvider implements TTSProvider {
  readonly name = 'browser-speech-synthesis'
  private cachedVoices: SpeechSynthesisVoice[] = []
  private activeUtteranceId = 0
  private fallbackTimerId: number | null = null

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

  private pickGermanVoice(targetLang: string): SpeechSynthesisVoice | null {
    // Always re-query if cache is empty (Android Chrome often populates voices lazily)
    if (this.cachedVoices.length === 0) {
      this.refreshVoices()
    }
    if (this.cachedVoices.length === 0) {
      return null
    }

    const normalizedTarget = targetLang.toLowerCase()
    const exactVoices = this.cachedVoices.filter(
      (v) => v.lang.toLowerCase() === normalizedTarget || v.lang.toLowerCase().replace('_', '-') === normalizedTarget,
    )
    const germanVoices =
      exactVoices.length > 0
        ? exactVoices
        : this.cachedVoices.filter((v) => v.lang.toLowerCase().startsWith('de'))

    if (germanVoices.length === 0) return null

    // Prefer natural Google / Microsoft / Apple voices when available
    const preferred = germanVoices.find((v) =>
      /google|microsoft|anna|markus|stefan|petra|yannick/i.test(v.name),
    )
    return preferred ?? germanVoices[0] ?? null
  }

  private clearFallbackTimer(): void {
    if (this.fallbackTimerId !== null) {
      window.clearTimeout(this.fallbackTimerId)
      this.fallbackTimerId = null
    }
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

    // Invalidate any previous utterance callback chain
    this.activeUtteranceId += 1
    this.clearFallbackTimer()

    try {
      // On Android Chrome, only cancel if something is actively speaking/pending
      // to avoid dropping the utterance queued synchronously right after.
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel()
      }
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume()
      }
    } catch {
      // Ignore cancel/resume quirks
    }

    const utteranceId = this.activeUtteranceId
    const lang = options.lang ?? 'de-DE'
    const rate = options.rate ?? 0.9
    const pitch = options.pitch ?? 0.96

    const utterance = new SpeechSynthesisUtterance(cleanText)
    utterance.lang = lang
    utterance.rate = rate
    utterance.pitch = pitch
    utterance.volume = 1

    // Pick de-DE voice if already loaded; never block playback if getVoices() is still empty
    const voice = this.pickGermanVoice(lang)
    if (voice) {
      utterance.voice = voice
    }

    let ended = false
    const finishOnce = () => {
      if (ended || utteranceId !== this.activeUtteranceId) return
      ended = true
      this.clearFallbackTimer()
      options.onEnd?.()
    }

    utterance.onstart = () => {
      if (utteranceId !== this.activeUtteranceId) return
      options.onStart?.()
    }

    utterance.onend = finishOnce
    utterance.onerror = finishOnce

    try {
      window.speechSynthesis.speak(utterance)
      // Safety guard in case mobile browser omits onend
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
  }
}

/* ============================================================================
 * 2. PROCEDURAL STATION AMBIENCE (Web Audio API + Bullet-Time Low-Pass)
 * ========================================================================== */

const NORMAL_FILTER_HZ = 2900
const BULLET_TIME_FILTER_HZ = 230
const NORMAL_MASTER_GAIN = 0.14
const BULLET_TIME_MASTER_GAIN = 0.1

class StationAmbienceEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private bulletTimeFilter: BiquadFilterNode | null = null
  private activeNodes: AudioNode[] = []
  private stoppableSources: Array<{ stop: (when?: number) => void }> = []
  private isRunning = false
  private isBulletTime = false

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return null

    if (!this.ctx) {
      this.ctx = new AudioCtx()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay policy may block until next gesture
      })
    }
    return this.ctx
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

      // Crossfade loop seam for click-free infinite loop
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
      return
    }

    const now = ctx.currentTime

    const bulletFilter = ctx.createBiquadFilter()
    bulletFilter.type = 'lowpass'
    bulletFilter.frequency.setValueAtTime(NORMAL_FILTER_HZ, now)
    bulletFilter.Q.setValueAtTime(0.75, now)

    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(0.0001, now)
    masterGain.gain.linearRampToValueAtTime(NORMAL_MASTER_GAIN, now + 0.7)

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

  setBulletTime(active: boolean): void {
    if (!this.isRunning || !this.ctx || !this.bulletTimeFilter || !this.masterGain) {
      return
    }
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

    this.masterGain.gain.cancelScheduledValues(now)
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now)
    this.masterGain.gain.linearRampToValueAtTime(
      active ? BULLET_TIME_MASTER_GAIN : NORMAL_MASTER_GAIN,
      now + rampDuration,
    )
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
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25)
    } catch {
      // Ignore gain scheduling errors on closed context
    }

    this.isRunning = false
    this.isBulletTime = false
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
    }, 300)
  }
}

/* ============================================================================
 * 3. TAP-TO-TALK SPEECH RECOGNITION (Web Speech API de-DE, Android-hardened)
 * ========================================================================== */

const STOP_SAFETY_TIMEOUT_MS = 1500
const POST_MIC_TTS_COOLDOWN_MS = 250

class TapToTalkEngine {
  private recognition: SpeechRecognitionLike | null = null
  private isListening = false
  private shouldEmitResult = false
  private hasEmittedFinal = false
  private latestTranscript = ''
  private callbacks: PushToTalkCallbacks = {}
  private stopSafetyTimerId: number | null = null
  private lastMicStoppedAt = 0

  private getConstructor(): SpeechRecognitionConstructor | null {
    if (typeof window === 'undefined') return null
    return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null
  }

  private clearStopSafetyTimer(): void {
    if (this.stopSafetyTimerId !== null) {
      window.clearTimeout(this.stopSafetyTimerId)
      this.stopSafetyTimerId = null
    }
  }

  private finalizeSession(emitResult: boolean): void {
    this.clearStopSafetyTimer()
    this.lastMicStoppedAt = Date.now()
    this.isListening = false
    this.recognition = null
    this.callbacks.onListeningChange?.(false)

    if (emitResult && this.shouldEmitResult && !this.hasEmittedFinal) {
      this.hasEmittedFinal = true
      this.shouldEmitResult = false
      const transcriptToSend = this.latestTranscript.trim()
      this.latestTranscript = ''
      this.callbacks.onFinalResult?.(transcriptToSend)
    } else {
      this.shouldEmitResult = false
      this.latestTranscript = ''
    }
  }

  isSupported(): boolean {
    return this.getConstructor() !== null
  }

  getMsSinceLastMicStop(): number {
    if (this.lastMicStoppedAt === 0) return Number.POSITIVE_INFINITY
    return Date.now() - this.lastMicStoppedAt
  }

  start(callbacks: PushToTalkCallbacks): boolean {
    const RecognitionCtor = this.getConstructor()
    if (!RecognitionCtor) {
      callbacks.onListeningChange?.(false)
      callbacks.onError?.(
        'Reconnaissance vocale non supportée sur ce navigateur. Basculez en Mode Furtif.',
      )
      return false
    }

    // Cancel any leftover session cleanly before starting
    this.cancel()

    this.callbacks = callbacks
    this.latestTranscript = ''
    this.shouldEmitResult = true
    this.hasEmittedFinal = false

    const recognition = new RecognitionCtor()
    recognition.lang = 'de-DE'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      if (this.recognition !== recognition) return
      this.isListening = true
      this.callbacks.onListeningChange?.(true)
    }

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (this.recognition !== recognition) return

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

      // Never overwrite a captured transcript with an empty trailing Android event
      if (candidate) {
        this.latestTranscript = candidate
        this.callbacks.onTranscriptUpdate?.(candidate)
      }
    }

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (this.recognition !== recognition) return

      this.lastMicStoppedAt = Date.now()
      this.isListening = false
      this.callbacks.onListeningChange?.(false)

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
        // Let onend handle clean termination without leaving button green
        return
      }
      // If we already captured text before a minor error, still allow onend to deliver it
      if (!this.latestTranscript.trim()) {
        this.shouldEmitResult = false
        this.callbacks.onError?.('Capture vocale interrompue. Appuyez pour réessayer.')
      }
    }

    recognition.onend = () => {
      if (this.recognition !== recognition) return
      this.finalizeSession(true)
    }

    this.recognition = recognition

    try {
      recognition.start()
      this.isListening = true
      this.callbacks.onListeningChange?.(true)
      return true
    } catch {
      this.recognition = null
      this.isListening = false
      this.shouldEmitResult = false
      this.callbacks.onListeningChange?.(false)
      this.callbacks.onError?.('Impossible de démarrer le micro. Réessayez.')
      return false
    }
  }

  stop(): void {
    this.lastMicStoppedAt = Date.now()
    // Reset visual recording state immediately on stop tap so the button can never stay stuck green
    this.isListening = false
    this.callbacks.onListeningChange?.(false)

    if (!this.recognition) {
      if (this.shouldEmitResult && !this.hasEmittedFinal && this.latestTranscript.trim()) {
        this.finalizeSession(true)
      }
      return
    }

    this.clearStopSafetyTimer()
    const currentRecognition = this.recognition

    try {
      currentRecognition.stop()
    } catch {
      this.finalizeSession(true)
      return
    }

    // 1.5s safety timeout guarantees clean release + transcript delivery if Android Chrome omits onend
    this.stopSafetyTimerId = window.setTimeout(() => {
      if (this.recognition !== currentRecognition) return
      try {
        currentRecognition.abort()
      } catch {
        // Ignore abort errors
      }
      this.finalizeSession(true)
    }, STOP_SAFETY_TIMEOUT_MS)
  }

  cancel(): void {
    this.clearStopSafetyTimer()
    this.lastMicStoppedAt = Date.now()
    this.shouldEmitResult = false
    this.hasEmittedFinal = false
    this.latestTranscript = ''

    if (this.recognition) {
      const current = this.recognition
      this.recognition = null
      try {
        current.abort()
      } catch {
        // Ignore abort errors
      }
    }

    if (this.isListening) {
      this.isListening = false
      this.callbacks.onListeningChange?.(false)
    }
  }
}

/* ============================================================================
 * PUBLIC SINGLETON FACADE
 * ========================================================================== */

let ttsProvider: TTSProvider = new BrowserSpeechTTSProvider()
const ambienceEngine = new StationAmbienceEngine()
const tapToTalkEngine = new TapToTalkEngine()
let pendingSpeakTimerId: number | null = null

function clearPendingSpeakTimer(): void {
  if (pendingSpeakTimerId !== null) {
    window.clearTimeout(pendingSpeakTimerId)
    pendingSpeakTimerId = null
  }
}

export const audioService = {
  /** Swap TTS implementation (e.g. ElevenLabs provider in v2). */
  setTTSProvider(provider: TTSProvider): void {
    clearPendingSpeakTimer()
    ttsProvider.stop()
    ttsProvider = provider
  },

  /** Start/resume night train station procedural ambience (call synchronously on user click). */
  startStationAmbience(): void {
    ambienceEngine.start()
  },

  /** Engage or release the Bullet-Time low-pass "underwater" filter. */
  setBulletTimeFilter(active: boolean): void {
    ambienceEngine.setBulletTime(active)
  },

  /** Fade out and stop station ambience. */
  stopStationAmbience(): void {
    ambienceEngine.stop()
  },

  /**
   * Speak German text via active TTS provider (default: de-DE at 0.90x for A1 clarity).
   * - If `options.immediate` is true (direct click handler), executes synchronously to unlock Android autoplay.
   * - Otherwise respects a 250ms post-mic cooldown so Android releases microphone audio focus first.
   */
  speakGerman(text: string, options: SpeakOptions = {}): void {
    clearPendingSpeakTimer()

    const mergedOptions: SpeakOptions = {
      lang: 'de-DE',
      rate: 0.9,
      pitch: 0.96,
      ...options,
    }

    if (options.immediate) {
      ttsProvider.speak(text, mergedOptions)
      return
    }

    const elapsedSinceMic = tapToTalkEngine.getMsSinceLastMicStop()
    const remainingCooldown = POST_MIC_TTS_COOLDOWN_MS - elapsedSinceMic

    if (remainingCooldown > 0) {
      pendingSpeakTimerId = window.setTimeout(() => {
        pendingSpeakTimerId = null
        ttsProvider.speak(text, mergedOptions)
      }, remainingCooldown)
      return
    }

    ttsProvider.speak(text, mergedOptions)
  },

  /** Stop any active TTS playback immediately. */
  stopSpeaking(): void {
    clearPendingSpeakTimer()
    ttsProvider.stop()
  },

  /** Check whether browser Tap-to-Talk SpeechRecognition is available. */
  isPushToTalkSupported(): boolean {
    return tapToTalkEngine.isSupported()
  },

  /** Begin listening in de-DE (1st tap on APPUYER POUR PARLER). */
  startPushToTalk(callbacks: PushToTalkCallbacks): boolean {
    clearPendingSpeakTimer()
    ttsProvider.stop()
    return tapToTalkEngine.start(callbacks)
  },

  /** Stop listening (2nd tap on APPUYER POUR ENVOYER) and deliver captured transcript. */
  stopPushToTalk(): void {
    tapToTalkEngine.stop()
  },

  /** Abort listening without sending any transcript. */
  cancelPushToTalk(): void {
    tapToTalkEngine.cancel()
  },

  /** Cleanly halt all audio subsystems (when leaving the Arena). */
  stopAll(): void {
    clearPendingSpeakTimer()
    tapToTalkEngine.cancel()
    ttsProvider.stop()
    ambienceEngine.stop()
  },
}
