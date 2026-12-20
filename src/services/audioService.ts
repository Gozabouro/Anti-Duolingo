/**
 * Isolated Audio & Voice Service for 23:42 — GLEIS 7.
 *
 * Architecture:
 * - Station Ambience: procedural Web Audio API night train station hum + BiquadFilterNode low-pass for Bullet-Time.
 * - TTS: modular TTSProvider interface (default: browser speechSynthesis de-DE, ready for ElevenLabs v2 swap).
 * - STT Push-to-Talk: Web Speech API (SpeechRecognition / webkitSpeechRecognition) in de-DE.
 */

export interface SpeakOptions {
  lang?: string
  rate?: number
  pitch?: number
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
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        this.refreshVoices()
      })
    }
  }

  private refreshVoices(): void {
    try {
      this.cachedVoices = window.speechSynthesis.getVoices()
    } catch {
      this.cachedVoices = []
    }
  }

  private pickGermanVoice(targetLang: string): SpeechSynthesisVoice | null {
    if (this.cachedVoices.length === 0) {
      this.refreshVoices()
    }
    const normalizedTarget = targetLang.toLowerCase()
    const exactVoices = this.cachedVoices.filter(
      (v) => v.lang.toLowerCase() === normalizedTarget,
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

    this.stop()

    const utteranceId = ++this.activeUtteranceId
    const lang = options.lang ?? 'de-DE'
    const rate = options.rate ?? 0.9
    const pitch = options.pitch ?? 0.96

    const utterance = new SpeechSynthesisUtterance(cleanText)
    utterance.lang = lang
    utterance.rate = rate
    utterance.pitch = pitch
    utterance.volume = 1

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
      const maxDurationMs = Math.max(4500, cleanText.length * 140)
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
        window.speechSynthesis.cancel()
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
        // Smooth brownian integration for cavern air / distant train hall wash
        lastOut = (lastOut + 0.024 * white) / 1.024
        data[i] = lastOut * 2.4
      }

      // Crossfade loop seam (last 0.15s blended with start) for click-free infinite loop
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

    // Shared Bullet-Time Low-Pass BiquadFilterNode
    const bulletFilter = ctx.createBiquadFilter()
    bulletFilter.type = 'lowpass'
    bulletFilter.frequency.setValueAtTime(NORMAL_FILTER_HZ, now)
    bulletFilter.Q.setValueAtTime(0.75, now)

    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(0.0001, now)
    masterGain.gain.linearRampToValueAtTime(NORMAL_MASTER_GAIN, now + 0.7)

    bulletFilter.connect(masterGain)
    masterGain.connect(ctx.destination)

    // Layer 1: Cavernous night station air / distant rail rumble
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

    // Layer 2: Subtle 55 Hz + 110.4 Hz station fluorescent / transformer night hum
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

    // Layer 3: Very slow LFO breathing on the hall bandpass frequency (distant air drafts)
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
 * 3. PUSH-TO-TALK SPEECH RECOGNITION (Web Speech API de-DE)
 * ========================================================================== */

class PushToTalkEngine {
  private recognition: SpeechRecognitionLike | null = null
  private isListening = false
  private shouldEmitResult = false
  private finalizedTranscript = ''
  private interimTranscript = ''
  private callbacks: PushToTalkCallbacks = {}
  private stopSafetyTimerId: number | null = null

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

  private getCombinedTranscript(): string {
    return `${this.finalizedTranscript} ${this.interimTranscript}`.replace(/\s+/g, ' ').trim()
  }

  isSupported(): boolean {
    return this.getConstructor() !== null
  }

  start(callbacks: PushToTalkCallbacks): boolean {
    const RecognitionCtor = this.getConstructor()
    if (!RecognitionCtor) {
      callbacks.onError?.(
        'Reconnaissance vocale non supportée sur ce navigateur. Basculez en Mode Furtif.',
      )
      return false
    }

    // Cancel any leftover session silently before starting a fresh hold
    this.cancel()

    this.callbacks = callbacks
    this.finalizedTranscript = ''
    this.interimTranscript = ''
    this.shouldEmitResult = true

    const recognition = new RecognitionCtor()
    recognition.lang = 'de-DE'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      this.isListening = true
      this.callbacks.onListeningChange?.(true)
    }

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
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

      this.finalizedTranscript = finalChunk.trim()
      this.interimTranscript = interimChunk.trim()
      this.callbacks.onTranscriptUpdate?.(this.getCombinedTranscript())
    }

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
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
        // Handled cleanly on release
        return
      }
      this.callbacks.onError?.('Capture vocale interrompue. Maintenez PARLER et réessayez.')
    }

    recognition.onend = () => {
      this.clearStopSafetyTimer()
      this.isListening = false
      this.callbacks.onListeningChange?.(false)

      const transcript = this.getCombinedTranscript()
      const emit = this.shouldEmitResult
      this.shouldEmitResult = false
      this.recognition = null

      if (emit) {
        this.callbacks.onFinalResult?.(transcript)
      }
    }

    this.recognition = recognition

    try {
      recognition.start()
      return true
    } catch {
      this.recognition = null
      this.isListening = false
      this.shouldEmitResult = false
      this.callbacks.onError?.('Impossible de démarrer le micro. Réessayez.')
      return false
    }
  }

  stop(): void {
    if (!this.recognition) return

    this.clearStopSafetyTimer()
    const currentRecognition = this.recognition

    try {
      currentRecognition.stop()
    } catch {
      // Fall back to immediate flush if stop throws
    }

    // Safety fallback if a mobile browser delays onend after stop()
    this.stopSafetyTimerId = window.setTimeout(() => {
      if (this.recognition !== currentRecognition) return
      const transcript = this.getCombinedTranscript()
      const emit = this.shouldEmitResult
      this.shouldEmitResult = false
      this.isListening = false
      this.recognition = null
      this.callbacks.onListeningChange?.(false)
      if (emit) {
        this.callbacks.onFinalResult?.(transcript)
      }
    }, 900)
  }

  cancel(): void {
    this.clearStopSafetyTimer()
    this.shouldEmitResult = false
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
const pushToTalkEngine = new PushToTalkEngine()

export const audioService = {
  /** Swap TTS implementation (e.g. ElevenLabs provider in v2). */
  setTTSProvider(provider: TTSProvider): void {
    ttsProvider.stop()
    ttsProvider = provider
  },

  /** Start/resume night train station procedural ambience (call on user click). */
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

  /** Speak German text via active TTS provider (default: de-DE at 0.90x for A1 clarity). */
  speakGerman(text: string, options?: SpeakOptions): void {
    ttsProvider.speak(text, {
      lang: 'de-DE',
      rate: 0.9,
      pitch: 0.96,
      ...options,
    })
  },

  /** Stop any active TTS playback immediately. */
  stopSpeaking(): void {
    ttsProvider.stop()
  },

  /** Check whether browser Push-to-Talk SpeechRecognition is available. */
  isPushToTalkSupported(): boolean {
    return pushToTalkEngine.isSupported()
  },

  /** Begin listening in de-DE while the player holds the PARLER button. */
  startPushToTalk(callbacks: PushToTalkCallbacks): boolean {
    ttsProvider.stop()
    return pushToTalkEngine.start(callbacks)
  },

  /** Stop listening on release and deliver captured transcript via onFinalResult. */
  stopPushToTalk(): void {
    pushToTalkEngine.stop()
  },

  /** Abort listening without sending any transcript. */
  cancelPushToTalk(): void {
    pushToTalkEngine.cancel()
  },

  /** Cleanly halt all audio subsystems (when leaving the Arena). */
  stopAll(): void {
    pushToTalkEngine.cancel()
    ttsProvider.stop()
    ambienceEngine.stop()
  },
}
