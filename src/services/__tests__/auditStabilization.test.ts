import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ElevenLabsTTSProvider,
  TapToTalkEngine,
  type SpeechRecognitionErrorEventLike,
  type SpeechRecognitionEventLike,
  type SpeechRecognitionLike,
  type TTSProvider,
} from '../audioService'
import { getTensionLevel } from '../../constants/ui'
import { ALLOWED_ELEVENLABS_VOICE_IDS, ELEVENLABS_VOICE_IDS } from '../../constants/voices'
import {
  enforceTurnRules,
  ensureScarOnError,
  selectReinjectedScars,
  validateAndParseLLMResponse,
} from '../geminiService'
import {
  getMasteredScarsCount,
  getStoredAct1BranchResult,
  getStoredScars,
  saveRunScars,
  setStoredAct1BranchResult,
  updateStoredScarsAtomic,
} from '../storageService'
import type { LLMTurnResponse, StoredScar } from '../../types/game'

/* ============================================================================
 * Minimal localStorage + window mock for deterministic Node Vitest execution
 * ========================================================================== */

function createMemoryStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
  }
}

class MockSpeechRecognition implements SpeechRecognitionLike {
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 1
  onstart: ((this: SpeechRecognitionLike, ev: Event) => void) | null = null
  onresult: ((this: SpeechRecognitionLike, ev: SpeechRecognitionEventLike) => void) | null = null
  onerror: ((this: SpeechRecognitionLike, ev: SpeechRecognitionErrorEventLike) => void) | null = null
  onend: ((this: SpeechRecognitionLike, ev: Event) => void) | null = null

  startCalls = 0
  stopCalls = 0
  abortCalls = 0

  start(): void {
    this.startCalls += 1
    this.onstart?.call(this, new Event('start'))
  }

  stop(): void {
    this.stopCalls += 1
  }

  abort(): void {
    this.abortCalls += 1
  }

  emitTranscript(text: string, isFinal = true): void {
    const event = {
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal,
          length: 1,
          0: { transcript: text, confidence: 0.95 },
        },
      },
    } as unknown as SpeechRecognitionEventLike
    this.onresult?.call(this, event)
  }

  emitEnd(): void {
    this.onend?.call(this, new Event('end'))
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  dispatchEvent(): boolean {
    return true
  }
}

function makeValidPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    dialogue_de: 'Wo ist Ihre Tasche?',
    pivot_word: 'Tasche',
    pivot_hint_fr: 'sac',
    safe_chunk_de: 'Ich suche meine Tasche.',
    risky_chunk_de: 'Meine Tasche ist hier, bitte!',
    risky_chunk_hint_fr: 'Dire que votre sac est ici',
    suspicion_delta: -10,
    scene_status: 'ongoing',
    objective_resolved: false,
    scar_detected: {
      triggered: false,
      player_attempt: '',
      native_upgrade_de: '',
      context_fr: '',
    },
    mastered_scar_ids: [],
    ...overrides,
  }
}

/* ============================================================================
 * 1. STRICT GEMINI JSON VALIDATION (P0-06)
 * ========================================================================== */

describe('Gemini strict JSON validation (P0-06)', () => {
  it('accepts a valid payload and filters mastered_scar_ids against active scars', () => {
    const allowed = new Set(['scar-1'])
    const parsed = validateAndParseLLMResponse(
      makeValidPayload({ mastered_scar_ids: ['scar-1', 'unknown-id'] }),
      allowed,
    )
    expect(parsed.dialogue_de).toBe('Wo ist Ihre Tasche?')
    expect(parsed.suspicion_delta).toBe(-10)
    expect(parsed.objective_resolved).toBe(false)
    expect(parsed.scar_detected.triggered).toBe(false)
    expect(parsed.mastered_scar_ids).toEqual(['scar-1'])
  })

  it('rejects non-boolean scar_detected.triggered such as {} or "false"', () => {
    expect(() =>
      validateAndParseLLMResponse(
        makeValidPayload({
          scar_detected: {
            triggered: {},
            player_attempt: 'test',
            native_upgrade_de: 'Moment, bitte!',
            context_fr: 'test',
          },
        }),
      ),
    ).toThrow(/booléen strict/i)

    expect(() =>
      validateAndParseLLMResponse(
        makeValidPayload({
          scar_detected: {
            triggered: 'false',
            player_attempt: '',
            native_upgrade_de: '',
            context_fr: '',
          },
        }),
      ),
    ).toThrow(/booléen strict/i)
  })

  it('rejects out-of-range suspicion_delta and invalid scene_status', () => {
    expect(() =>
      validateAndParseLLMResponse(makeValidPayload({ suspicion_delta: 99 })),
    ).toThrow(/hors bornes/i)

    expect(() =>
      validateAndParseLLMResponse(makeValidPayload({ scene_status: 'won' })),
    ).toThrow(/scene_status/i)
  })
})

/* ============================================================================
 * 2. DETERMINISTIC VICTORY RULE (P0-08)
 * ========================================================================== */

describe('Deterministic victory rule (P0-08)', () => {
  it('blocks victory before 2 valid turns or when objective_resolved is false', () => {
    const unresolvedVictory = validateAndParseLLMResponse(
      makeValidPayload({ scene_status: 'victory', objective_resolved: false }),
    ) as LLMTurnResponse
    expect(enforceTurnRules(unresolvedVictory, 3, 20).scene_status).toBe('ongoing')

    const resolvedVictory = validateAndParseLLMResponse(
      makeValidPayload({ scene_status: 'victory', objective_resolved: true }),
    ) as LLMTurnResponse

    expect(enforceTurnRules(resolvedVictory, 1, 20).scene_status).toBe('ongoing')
    expect(enforceTurnRules(resolvedVictory, 2, 20).scene_status).toBe('victory')
    expect(enforceTurnRules(resolvedVictory, 3, 20).scene_status).toBe('victory')
  })
})

/* ============================================================================
 * 3. STRICT MIC FSM (P0-02, P0-03, P1-01)
 * ========================================================================== */

describe('TapToTalkEngine strict Mic FSM (P0-02, P0-03, P1-01)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps micActive true until actual onend and preserves transcript across 3 rapid taps', () => {
    const instances: MockSpeechRecognition[] = []
    let micActive = false
    const finalResults: string[] = []

    const engine = new TapToTalkEngine({
      onMicBusyChange: (busy) => {
        micActive = busy
      },
      getConstructor: () =>
        class extends MockSpeechRecognition {
          constructor() {
            super()
            instances.push(this)
          }
        },
    })

    // Tap 1: start listening
    const started1 = engine.start({
      onFinalResult: (text) => finalResults.push(text),
    })
    expect(started1).toBe(true)
    expect(engine.getState()).toBe('listening')
    expect(micActive).toBe(true)

    // User speaks German chunk
    instances[0]?.emitTranscript('Ich suche meine Tasche', true)

    // Tap 2: stop -> enters 'stopping', micActive MUST remain true until onend!
    engine.stop()
    expect(engine.getState()).toBe('stopping')
    expect(micActive).toBe(true)

    // Tap 3 (rapid tap while stopping): MUST be rejected and NOT lose transcript
    const startedDuringStop = engine.start({
      onFinalResult: (text) => finalResults.push(text),
    })
    expect(startedDuringStop).toBe(false)
    expect(instances).toHaveLength(1)
    expect(engine.getState()).toBe('stopping')
    expect(micActive).toBe(true)

    // Native Android onend finally fires -> returns to idle, releases micActive, emits transcript
    instances[0]?.emitEnd()
    expect(engine.getState()).toBe('idle')
    expect(micActive).toBe(false)
    expect(finalResults).toEqual(['Ich suche meine Tasche'])
  })
})

/* ============================================================================
 * 4. STORAGE PERSISTENCE & FULL ACT 1 BRANCH RESET (P1-15, P1-18, P1-19)
 * ========================================================================== */

describe('storageService Act 1 reset and scar resilience (P1-15, P1-18, P1-19)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('persists structured Act 1 branch result and genuinely clears it on null reset', () => {
    setStoredAct1BranchResult({ sceneId: 'scene_2a_ice', outcome: 'defeat' })
    expect(getStoredAct1BranchResult()).toEqual({ sceneId: 'scene_2a_ice', outcome: 'defeat' })

    setStoredAct1BranchResult(null)
    expect(getStoredAct1BranchResult()).toBeNull()
  })

  it('filters corrupted localStorage scars and preserves previous state on write failure', () => {
    const validScar: StoredScar = {
      id: 'scar-valid-1',
      sceneId: 'scene_1_gleis_7',
      createdAt: 1700000000000,
      player_attempt: 'mon sac',
      native_upgrade_de: 'Ich suche meine Tasche.',
      context_fr: 'Expliquer simplement que vous cherchez votre sac.',
    }

    localStorage.setItem(
      'gleis7_scars_v1',
      JSON.stringify([validScar, { bad: true }, { id: '', sceneId: 'invalid_scene' }]),
    )
    expect(getStoredScars()).toEqual([validScar])

    // Simulate localStorage quota error during saveRunScars
    const failingStorage = {
      ...createMemoryStorage(),
      getItem: localStorage.getItem.bind(localStorage),
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    vi.stubGlobal('localStorage', failingStorage)

    const incoming: StoredScar = {
      id: 'scar-new-2',
      sceneId: 'scene_2b_hotel',
      createdAt: 1700000005000,
      player_attempt: 'chambre',
      native_upgrade_de: 'Ich brauche ein Zimmer.',
      context_fr: 'Demander une chambre.',
    }
    const result = saveRunScars([incoming], [validScar])
    expect(result.ok).toBe(false)
    expect(result.scars).toEqual([validScar])
  })

  it('selects reinjected scars by recency without arbitrarily favoring or excluding Gleis 7', () => {
    const scars: StoredScar[] = [
      {
        id: 'old-gleis',
        sceneId: 'scene_1_gleis_7',
        createdAt: 1000,
        player_attempt: 'a',
        native_upgrade_de: 'Moment, bitte!',
        context_fr: 'a',
      },
      {
        id: 'recent-hotel',
        sceneId: 'scene_2b_hotel',
        createdAt: 3000,
        player_attempt: 'b',
        native_upgrade_de: 'Ich brauche ein Zimmer.',
        context_fr: 'b',
      },
      {
        id: 'recent-ice',
        sceneId: 'scene_2a_ice',
        createdAt: 2000,
        player_attempt: 'c',
        native_upgrade_de: 'Ich habe keinen Akku.',
        context_fr: 'c',
      },
    ]

    // In Scene 3, most recent scars (hotel, ice) are picked — Gleis 7 is NOT arbitrarily forced first
    expect(selectReinjectedScars(scars, 'scene_3_cafe', 2).map((s) => s.id)).toEqual([
      'recent-hotel',
      'recent-ice',
    ])

    // When replaying Gleis 7, scars are still reinjected (not excluded!)
    expect(selectReinjectedScars(scars, 'scene_1_gleis_7', 2).map((s) => s.id)).toEqual([
      'recent-hotel',
      'recent-ice',
    ])
  })
})

/* ============================================================================
 * 5. COUNTER-AUDIT EDGE CASES (ElevenLabs play() rejection, victory guard, mic abort)
 * ========================================================================== */

describe('Counter-audit edge cases', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('(a) triggers fallback TTS immediately when ElevenLabs audio.play() rejects (autoplay block)', async () => {
    const fallbackSpeak = vi.fn()
    const fallbackProvider: TTSProvider = {
      name: 'mock-browser-fallback',
      isSupported: () => true,
      speak: fallbackSpeak,
      stop: vi.fn(),
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(['fake-mp3'], { type: 'audio/mpeg' }),
      }),
    )

    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-elevenlabs-audio'),
      revokeObjectURL: vi.fn(),
    })

    class RejectingAudioMock {
      onplay: (() => void) | null = null
      onplaying: (() => void) | null = null
      onended: (() => void) | null = null
      onerror: (() => void) | null = null
      play(): Promise<void> {
        return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'))
      }
      pause(): void {}
      removeAttribute(): void {}
      load(): void {}
    }

    vi.stubGlobal('Audio', RejectingAudioMock)

    const provider = new ElevenLabsTTSProvider('sk_test_key', fallbackProvider)
    const onEnd = vi.fn()
    provider.speak('Stopp! Hier ist zu!', { voicePersona: 'male', onEnd })

    // Allow microtasks (fetch -> blob -> audio.play() rejection -> fallback) to settle
    await new Promise((resolve) => globalThis.setTimeout(resolve, 25))

    expect(fallbackSpeak).toHaveBeenCalledTimes(1)
    expect(fallbackSpeak).toHaveBeenCalledWith(
      'Stopp! Hier ist zu!',
      expect.objectContaining({ voicePersona: 'male', onEnd }),
    )
  })

  it('(b) blocks victory in enforceTurnRules if suspicion_delta > 0, resulting suspicion >= 65, or objective_resolved is false', () => {
    const positiveDeltaVictory = validateAndParseLLMResponse(
      makeValidPayload({ scene_status: 'victory', objective_resolved: true, suspicion_delta: 10 }),
    )
    expect(enforceTurnRules(positiveDeltaVictory, 3, 20).scene_status).toBe('ongoing')

    const highSuspicionVictory = validateAndParseLLMResponse(
      makeValidPayload({ scene_status: 'victory', objective_resolved: true, suspicion_delta: -5 }),
    )
    expect(enforceTurnRules(highSuspicionVictory, 3, 80).scene_status).toBe('ongoing')

    const unresolvedVictory = validateAndParseLLMResponse(
      makeValidPayload({ scene_status: 'victory', objective_resolved: false, suspicion_delta: -5 }),
    )
    expect(enforceTurnRules(unresolvedVictory, 3, 20).scene_status).toBe('ongoing')

    // Valid victory at turn >= 2 with objective_resolved: true, non-positive delta, and suspicion < 65 passes
    expect(enforceTurnRules(highSuspicionVictory, 3, 40).scene_status).toBe('victory')
  })

  it('(c) explicitly calls recognition.abort() when recognition.stop() throws and resets micActive to false', () => {
    const instances: MockSpeechRecognition[] = []
    let micActive = false
    const finalResults: string[] = []

    class ThrowingStopRecognition extends MockSpeechRecognition {
      constructor() {
        super()
        instances.push(this)
      }
      override stop(): void {
        this.stopCalls += 1
        throw new Error('InvalidStateError: recognition.stop() failed')
      }
    }

    const engine = new TapToTalkEngine({
      onMicBusyChange: (busy) => {
        micActive = busy
      },
      getConstructor: () => ThrowingStopRecognition,
    })

    expect(
      engine.start({
        onFinalResult: (text) => finalResults.push(text),
      }),
    ).toBe(true)
    expect(micActive).toBe(true)

    instances[0]?.emitTranscript('Moment, bitte!', true)

    engine.stop()

    expect(instances[0]?.stopCalls).toBe(1)
    expect(instances[0]?.abortCalls).toBe(1)
    expect(engine.getState()).toBe('idle')
    expect(micActive).toBe(false)
    expect(finalResults).toEqual(['Moment, bitte!'])
  })

  it('(d) ensureScarOnError never copies safe_chunk_de and only synthesizes a Scar from explicit correction_de', () => {
    const turnWithoutCorrection = validateAndParseLLMResponse(
      makeValidPayload({
        dialogue_de: 'Kein Geld? Kein Kaffee!',
        safe_chunk_de: 'Moment, ich hole Geld!',
        suspicion_delta: 25,
        scar_detected: {
          triggered: false,
          player_attempt: '',
          native_upgrade_de: '',
          context_fr: '',
        },
      }),
    )

    // Without correction_de, safe_chunk_de (for the NEXT turn) MUST NOT be turned into a Scar
    const untouched = ensureScarOnError(turnWithoutCorrection, 'Ich habe kein Geld')
    expect(untouched.scar_detected.triggered).toBe(false)

    // With explicit correction_de, Scar is synthesized from correction_de
    const turnWithCorrection = validateAndParseLLMResponse(
      makeValidPayload({
        dialogue_de: 'Auf Deutsch, bitte!',
        safe_chunk_de: 'Einen Kaffee, bitte.',
        correction_de: 'Ich möchte einen Kaffee, bitte.',
        suspicion_delta: 25,
        scar_detected: {
          triggered: false,
          player_attempt: '',
          native_upgrade_de: '',
          context_fr: '',
        },
      }),
    )
    const enriched = ensureScarOnError(turnWithCorrection, 'Je veux un café')
    expect(enriched.scar_detected.triggered).toBe(true)
    expect(enriched.scar_detected.native_upgrade_de).toBe('Ich möchte einen Kaffee, bitte.')
  })

  it('(e) enforces 30%/65% tension thresholds, independent ICE/Café objective guards, and voice whitelist', () => {
    expect(getTensionLevel(29)).toBe('calm')
    expect(getTensionLevel(30)).toBe('suspicious')
    expect(getTensionLevel(64)).toBe('suspicious')
    expect(getTensionLevel(65)).toBe('hostile')

    const resolvedVictory = validateAndParseLLMResponse(
      makeValidPayload({ scene_status: 'victory', objective_resolved: true, suspicion_delta: 0 }),
    )
    expect(enforceTurnRules(resolvedVictory, 3, 65).scene_status).toBe('ongoing')

    // Independent ICE 942 guard: "kein Akku" without resolution keyword blocks victory even if Gemini said victory
    expect(
      enforceTurnRules(resolvedVictory, 3, 25, 'scene_2a_ice', 'Ich habe keinen Akku.').scene_status,
    ).toBe('ongoing')
    // With resolution keyword ("Pass"), victory is allowed
    expect(
      enforceTurnRules(
        resolvedVictory,
        3,
        25,
        'scene_2a_ice',
        'Ich habe keinen Akku, hier ist mein Pass!',
      ).scene_status,
    ).toBe('victory')

    // Independent Café Mitte guard: "kein Geld" without solution blocks victory
    expect(
      enforceTurnRules(resolvedVictory, 3, 25, 'scene_3_cafe', 'Ich habe kein Geld.').scene_status,
    ).toBe('ongoing')
    // With resolution keyword ("Karte" / "Geldautomat"), victory is allowed
    expect(
      enforceTurnRules(
        resolvedVictory,
        3,
        25,
        'scene_3_cafe',
        'Kein Geld, ich gehe zum Geldautomat!',
      ).scene_status,
    ).toBe('victory')

    expect(ELEVENLABS_VOICE_IDS.male_barista).toBe('TX3LPaxmHKxFdv7VOQHJ')
    expect(ALLOWED_ELEVENLABS_VOICE_IDS.has('TX3LPaxmHKxFdv7VOQHJ')).toBe(true)
    expect(ALLOWED_ELEVENLABS_VOICE_IDS.has('unauthorized-voice')).toBe(false)
  })

  it('(f) performs a single atomic localStorage.setItem write in updateStoredScarsAtomic and migrates v1 keys', () => {
    const mem = createMemoryStorage()
    const setItemSpy = vi.spyOn(mem, 'setItem')
    vi.stubGlobal('localStorage', mem)

    const legacyScar: StoredScar = {
      id: 'scar-legacy-1',
      sceneId: 'scene_1_gleis_7',
      createdAt: 1700000001000,
      player_attempt: 'je cherche sac',
      native_upgrade_de: 'Ich suche meine Tasche.',
      context_fr: 'Sac',
    }
    mem.setItem('gleis7_scars_v1', JSON.stringify([legacyScar]))
    mem.setItem('gleis7_mastered_scars_count_v1', '2')
    setItemSpy.mockClear()

    // Reading transparently migrates v1 -> v2
    expect(getStoredScars()).toEqual([legacyScar])
    expect(getMasteredScarsCount()).toBe(2)

    setItemSpy.mockClear()

    // Simultaneously add a new scar and master the legacy scar -> MUST be 1 single localStorage.setItem call
    const incomingScar: StoredScar = {
      id: 'scar-new-2',
      sceneId: 'scene_2a_ice',
      createdAt: 1700000009000,
      player_attempt: 'pas de batterie',
      native_upgrade_de: 'Ich habe keinen Akku.',
      context_fr: 'Batterie',
    }
    const atomic = updateStoredScarsAtomic({
      addScars: [incomingScar],
      removeScarIds: ['scar-legacy-1'],
    })

    expect(atomic.ok).toBe(true)
    expect(atomic.scars).toEqual([incomingScar])
    expect(atomic.masteredCount).toBe(3)
    expect(setItemSpy).toHaveBeenCalledTimes(1)
    expect(setItemSpy).toHaveBeenCalledWith('gleis7_scars_state_v2', expect.any(String))
  })
})

