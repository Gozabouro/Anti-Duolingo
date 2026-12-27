import { Keyboard, Lock, Mic, SendHorizontal, Square, Volume2 } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { getTensionLevel, Z_INDEX } from '../constants/ui'
import type { SceneVisuals } from '../data/scenarios'
import { audioService } from '../services/audioService'
import { sfxService } from '../services/sfxService'
import type { LLMTurnResponse, MicState, PlayMode } from '../types/game'
import { getSuspicionTier } from './AmbientHalo'
import { BulletTimeOverlay } from './BulletTimeOverlay'
import { ImmersiveScene } from './immersive/ImmersiveScene'

interface AreneScreenProps {
  npcName: string
  sceneVisuals: SceneVisuals
  remainingMs: number
  suspicion: number
  suspicionSpikeKey: number
  playMode: PlayMode
  currentTurn: LLMTurnResponse
  dialogueAgeMs: number
  isNpcSpeaking: boolean
  bulletTimeCharges: number
  isBulletTimeActive: boolean
  isLoading: boolean
  isClosingBeat: boolean
  apiError: { message: string; isAuthError: boolean } | null
  onSendMessage: (text: string) => void
  onReplayDialogue: () => void
  onStartBulletTime: () => void
  onEndBulletTime: () => void
  onSwitchToStealth: () => void
  onOpenApiModal: () => void
  onRetryLastMessage: () => void
  onReturnToPlanque: () => void
}

const COMPACT_WAVE_BARS = [0.35, 0.72, 0.5, 0.95, 0.65, 1.0, 0.78, 0.48, 0.88, 0.42]

function formatChrono(ms: number): string {
  const clampedSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(clampedSeconds / 60)
  const seconds = clampedSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function computeEphemeralOpacity(
  ageMs: number,
  isNpcSpeaking: boolean,
  isClosingBeat: boolean,
): number {
  if (isNpcSpeaking || isClosingBeat) return 1
  const fullVisibilityMs = 5000
  const fadeDurationMs = 2600
  if (ageMs <= fullVisibilityMs) return 1
  if (ageMs >= fullVisibilityMs + fadeDurationMs) return 0
  return 1 - (ageMs - fullVisibilityMs) / fadeDurationMs
}

export function AreneScreen({
  npcName,
  sceneVisuals,
  remainingMs,
  suspicion,
  suspicionSpikeKey,
  playMode,
  currentTurn,
  dialogueAgeMs,
  isNpcSpeaking,
  bulletTimeCharges,
  isBulletTimeActive,
  isLoading,
  isClosingBeat,
  apiError,
  onSendMessage,
  onReplayDialogue,
  onStartBulletTime,
  onEndBulletTime,
  onSwitchToStealth,
  onOpenApiModal,
  onRetryLastMessage,
  onReturnToPlanque,
}: AreneScreenProps) {
  const [inputText, setInputText] = useState('')
  const [isSpikeFlashing, setIsSpikeFlashing] = useState(false)
  const [quickKeyboardOverride, setQuickKeyboardOverride] = useState(false)
  // Subtle 2.5D pointer-reactive parallax offset (normalized -1..1, springs back to 0)
  const [depthOffset, setDepthOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  // Strict Tap-to-Talk Mic FSM state (idle | starting | listening | stopping)
  const [micState, setMicState] = useState<MicState>('idle')
  const [liveTranscript, setLiveTranscript] = useState('')
  const [vocalFeedback, setVocalFeedback] = useState<string | null>(null)
  const [vocalFallbackRequired, setVocalFallbackRequired] = useState(false)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const vocalTimerRef = useRef<number | null>(null)
  const prefersReducedMotionRef = useRef(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  // Only Gleis 7 opts into the visual prototype; all other scenes retain the original renderer.
  const isImmersive = sceneVisuals.immersiveScene === 'gleis7'
  const tier = getSuspicionTier(suspicion)
  const portraitMood = getTensionLevel(suspicion)
  const isMicActive = micState !== 'idle'
  const isMicCapturing = micState === 'starting' || micState === 'listening'
  const isChronoPaused = isLoading || apiError !== null
  const isBulletTimeLocked = bulletTimeCharges <= 0 && !isBulletTimeActive
  const isBulletTimeDisabled = isBulletTimeLocked || isChronoPaused || isClosingBeat
  const isUrgentChrono = remainingMs <= 15_000 && !isChronoPaused
  const showKeyboardInput = playMode === 'stealth' || quickKeyboardOverride

  // Trigger short horizontal shake + red flash + tension bass hit whenever player raises suspicion
  useEffect(() => {
    if (suspicionSpikeKey <= 0) return
    setIsSpikeFlashing(true)
    sfxService.playTensionHit()
    const timerId = window.setTimeout(() => {
      setIsSpikeFlashing(false)
    }, 450)
    return () => {
      window.clearTimeout(timerId)
    }
  }, [suspicionSpikeKey])

  const showTransientVocalFeedback = useCallback((message: string) => {
    setVocalFeedback(message)
    if (vocalTimerRef.current !== null) {
      window.clearTimeout(vocalTimerRef.current)
    }
    vocalTimerRef.current = window.setTimeout(() => {
      setVocalFeedback(null)
    }, 2800)
  }, [])

  // Cleanup Tap-to-Talk on closing beat or unmount
  useEffect(() => {
    if (isClosingBeat) {
      setMicState('idle')
      setLiveTranscript('')
      audioService.cancelPushToTalk()
    }
  }, [isClosingBeat])

  useEffect(() => {
    return () => {
      if (vocalTimerRef.current !== null) {
        window.clearTimeout(vocalTimerRef.current)
      }
      audioService.cancelPushToTalk()
    }
  }, [])

  // Release Bullet-Time reliably on pointerup, pointercancel, blur, or tab visibilitychange
  useEffect(() => {
    if (!isBulletTimeActive) return

    const handleGlobalRelease = () => {
      onEndBulletTime()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        onEndBulletTime()
      }
    }

    window.addEventListener('pointerup', handleGlobalRelease)
    window.addEventListener('pointercancel', handleGlobalRelease)
    window.addEventListener('blur', handleGlobalRelease)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease)
      window.removeEventListener('pointercancel', handleGlobalRelease)
      window.removeEventListener('blur', handleGlobalRelease)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [isBulletTimeActive, onEndBulletTime])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = inputText.trim()
    if (!trimmed || isLoading || isClosingBeat) return
    setInputText('')
    onSendMessage(trimmed)
  }

  const startBulletTimeSafely = () => {
    if (isBulletTimeDisabled) return
    if (isMicActive) {
      audioService.cancelPushToTalk()
      setMicState('idle')
      setLiveTranscript('')
    }
    onStartBulletTime()
  }

  const handleBulletTimePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (isBulletTimeDisabled) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore synthetic pointer events without capture
    }
    startBulletTimeSafely()
  }

  const handleBulletTimeKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    if (e.repeat) return
    e.preventDefault()
    startBulletTimeSafely()
  }

  const handleBulletTimeKeyUp = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (isBulletTimeActive) {
      onEndBulletTime()
    }
  }

  // Strict Tap-to-Talk: ignores taps while stopping; 1st tap starts, 2nd tap stops & sends
  const handleVocalToggle = () => {
    if (isLoading || isClosingBeat) return

    if (micState === 'stopping') {
      return
    }

    if (micState === 'starting' || micState === 'listening') {
      audioService.stopPushToTalk()
      return
    }

    setVocalFeedback(null)
    setVocalFallbackRequired(false)
    setLiveTranscript('')

    if (!audioService.isPushToTalkSupported()) {
      setVocalFallbackRequired(true)
      setVocalFeedback('Reconnaissance vocale non supportée sur ce navigateur.')
      return
    }

    const started = audioService.startPushToTalk({
      onStateChange: (nextState) => {
        setMicState(nextState)
      },
      onTranscriptUpdate: (transcript) => {
        setLiveTranscript(transcript)
      },
      onFinalResult: (transcript) => {
        setLiveTranscript('')
        const clean = transcript.trim()
        if (clean) {
          onSendMessage(clean)
        } else {
          showTransientVocalFeedback('Aucune voix détectée — appuyez et parlez en allemand')
        }
      },
      onError: (message) => {
        setLiveTranscript('')
        setVocalFallbackRequired(true)
        setVocalFeedback(message)
      },
    })

    if (!started) {
      setMicState(audioService.getMicState())
    }
  }

  const handleToggleQuickKeyboard = () => {
    if (!quickKeyboardOverride) {
      audioService.cancelPushToTalk()
      setMicState('idle')
      setLiveTranscript('')
      setVocalFeedback(null)
      setVocalFallbackRequired(false)
      setQuickKeyboardOverride(true)
      window.setTimeout(() => {
        inputRef.current?.focus()
      }, 60)
    } else {
      setQuickKeyboardOverride(false)
    }
  }

  const handleFallbackToStealth = () => {
    audioService.cancelPushToTalk()
    setMicState('idle')
    setLiveTranscript('')
    setVocalFallbackRequired(false)
    setVocalFeedback(null)
    setQuickKeyboardOverride(false)
    onSwitchToStealth()
    window.setTimeout(() => {
      inputRef.current?.focus()
    }, 60)
  }

  const textOpacity = computeEphemeralOpacity(dialogueAgeMs, isNpcSpeaking, isClosingBeat)
  const hasDraftInput = inputText.trim().length > 0

  const suspicionBarColor =
    tier === 'cold' ? 'bg-sky-400' : tier === 'amber' ? 'bg-amber-400' : 'bg-red-500'

  const isWaveActive = isMicCapturing || isNpcSpeaking
  const waveColor = isBulletTimeActive
    ? 'bg-cyan-300/50'
    : isMicCapturing
      ? 'bg-emerald-400/95'
      : tier === 'cold'
        ? 'bg-sky-300/90'
        : tier === 'amber'
          ? 'bg-amber-300/90'
          : 'bg-red-400/95'

  const dialogueBorderClass = isSpikeFlashing
    ? 'border-red-500 shadow-[0_0_24px_rgba(239,68,68,0.4)]'
    : portraitMood === 'calm'
      ? 'border-sky-400/35'
      : portraitMood === 'suspicious'
        ? 'border-amber-400/50'
        : 'border-red-500/65'

  const npcBadgeClass =
    portraitMood === 'calm'
      ? 'bg-sky-400/15 text-sky-200 border-sky-400/30'
      : portraitMood === 'suspicious'
        ? 'bg-amber-400/15 text-amber-200 border-amber-400/35'
        : 'bg-red-500/20 text-red-200 border-red-500/40'

  const vocalButtonLabel =
    micState === 'starting'
      ? 'DÉMARRAGE MICRO...'
      : micState === 'listening'
        ? 'APPUYER POUR ENVOYER'
        : micState === 'stopping'
          ? 'ENVOI EN COURS...'
          : 'APPUYER POUR PARLER'

  const handleArenaPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (isImmersive || prefersReducedMotionRef.current || isBulletTimeActive) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
    setDepthOffset({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    })
  }

  const resetArenaDepth = () => {
    if (isImmersive) return
    setDepthOffset((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }))
  }

  const effectiveDepth = isBulletTimeActive ? { x: 0, y: 0 } : depthOffset
  const portraitDepthTransform = `perspective(900px) translate3d(${(effectiveDepth.x * -8).toFixed(1)}px, ${(effectiveDepth.y * -6).toFixed(1)}px, 0) rotateY(${(effectiveDepth.x * 1.6).toFixed(2)}deg) rotateX(${(effectiveDepth.y * -1.4).toFixed(2)}deg) scale(1.04)`
  const backdropDepthTransform = `translate3d(${(effectiveDepth.x * 4).toFixed(1)}px, ${(effectiveDepth.y * 3).toFixed(1)}px, 0) scale(1.06)`

  const tensionHaloStyle = {
    '--tension-pulse-duration':
      portraitMood === 'hostile' ? '2.1s' : portraitMood === 'suspicious' ? '3.3s' : '5.2s',
    background:
      portraitMood === 'hostile'
        ? 'radial-gradient(circle at 50% 24%, rgba(239, 68, 68, 0.24), transparent 64%)'
        : portraitMood === 'suspicious'
          ? 'radial-gradient(circle at 50% 24%, rgba(245, 158, 11, 0.2), transparent 64%)'
          : 'radial-gradient(circle at 50% 24%, rgba(56, 189, 248, 0.14), transparent 64%)',
  } as CSSProperties

  return (
    <main
      onPointerMove={handleArenaPointerMove}
      onPointerLeave={resetArenaDepth}
      onPointerUp={resetArenaDepth}
      onPointerCancel={resetArenaDepth}
      className="relative z-10 flex h-full w-full flex-col justify-between overflow-hidden bg-zinc-950"
    >
      <h1 className="sr-only">L’Arène — {npcName}</h1>

      {/* ====================================================================
          FULL-BLEED HERO NPC PORTRAIT (2.5D pointer depth + persistent 3-img)
         ==================================================================== */}
      {isImmersive ? (
        <ImmersiveScene
          npcName={npcName}
          suspicion={suspicion}
          bulletTime={isBulletTimeActive}
          speaking={isNpcSpeaking}
          interactionLocked={isMicActive || isLoading || isClosingBeat || apiError !== null}
        />
      ) : (
      <div
        id="arena-npc-portrait"
        className={`pointer-events-none absolute inset-x-0 top-0 h-[58%] overflow-hidden ${
          isSpikeFlashing ? 'animate-portrait-shake' : ''
        }`}
      >
        <img
          src={sceneVisuals.backgroundUrl}
          alt=""
          aria-hidden="true"
          style={{ transform: backdropDepthTransform }}
          className="absolute inset-0 h-full w-full object-cover object-center opacity-30 transition-transform duration-300 ease-out"
        />

        <div
          style={{ transform: portraitDepthTransform }}
          className="h-full w-full transition-transform duration-300 ease-out will-change-transform"
        >
          <div
            className={`animate-portrait-breathe relative h-full w-full transition-[filter] duration-300 ${
              isBulletTimeActive ? 'portrait-frozen grayscale contrast-110 brightness-90' : ''
            }`}
          >
            {sceneVisuals.hasDistinctMoodPortraits ? (
              <>
                <img
                  src={sceneVisuals.portraits.calm}
                  alt={portraitMood === 'calm' ? `${npcName} calme` : ''}
                  aria-hidden={portraitMood !== 'calm'}
                  className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ease-in-out ${
                    portraitMood === 'calm' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                <img
                  src={sceneVisuals.portraits.suspicious}
                  alt={portraitMood === 'suspicious' ? `${npcName} méfiant` : ''}
                  aria-hidden={portraitMood !== 'suspicious'}
                  className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ease-in-out ${
                    portraitMood === 'suspicious' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                <img
                  src={sceneVisuals.portraits.hostile}
                  alt={portraitMood === 'hostile' ? `${npcName} hostile` : ''}
                  aria-hidden={portraitMood !== 'hostile'}
                  className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ease-in-out ${
                    portraitMood === 'hostile' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </>
            ) : (
              <>
                <img
                  src={sceneVisuals.portraits.calm}
                  alt={npcName}
                  className="absolute inset-0 h-full w-full object-cover object-top"
                />
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 transition-colors duration-700 ${
                    portraitMood === 'calm'
                      ? 'bg-transparent'
                      : portraitMood === 'suspicious'
                        ? 'bg-amber-500/18 mix-blend-color'
                        : 'bg-red-600/28 mix-blend-color'
                  }`}
                />
              </>
            )}
          </div>
        </div>

        {/* Pure-CSS atmospheric tension halo & subtle film-noir grain */}
        <div
          aria-hidden="true"
          style={tensionHaloStyle}
          className="animate-tension-halo absolute inset-0 transition-opacity duration-500"
        />
        <div aria-hidden="true" className="noir-grain absolute inset-0 opacity-75" />

        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-zinc-950/80 via-zinc-950/35 to-transparent"
        />

        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-zinc-950 via-zinc-950/70 to-transparent"
        />

        <div
          aria-hidden="true"
          className={`absolute inset-0 transition-opacity duration-300 ${
            isNpcSpeaking && !isBulletTimeActive ? 'animate-speaking-halo opacity-100' : 'opacity-0'
          }`}
          style={{
            boxShadow:
              portraitMood === 'calm'
                ? 'inset 0 0 42px rgba(56, 189, 248, 0.25)'
                : portraitMood === 'suspicious'
                  ? 'inset 0 0 42px rgba(245, 158, 11, 0.28)'
                  : 'inset 0 0 46px rgba(239, 68, 68, 0.35)',
          }}
        />

        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-cyan-400/20 transition-opacity duration-200 ${
            isBulletTimeActive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-red-500/30 transition-opacity duration-200 ${
            isSpikeFlashing ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
      )}

      {/* ====================================================================
          TOP HUD: Chrono + Non-Numeric Suspicion Bar (Règle Zéro Cockpit)
         ==================================================================== */}
      <header className={`relative ${Z_INDEX.hud} space-y-2 px-5 pt-4`}>
        <div className="flex items-center justify-center">
          <time
            id="arena-chrono"
            className={`font-mono text-3xl font-bold tracking-[0.12em] tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] transition-all duration-300 ${
              isChronoPaused
                ? 'text-slate-400 opacity-60'
                : isBulletTimeActive
                  ? 'text-cyan-300'
                  : isUrgentChrono
                    ? 'animate-pulse text-red-400'
                    : 'text-slate-50'
            }`}
          >
            {formatChrono(remainingMs)}
          </time>
        </div>

        <div
          id="arena-suspicion-bar"
          role="progressbar"
          aria-label={`Niveau de méfiance de ${npcName}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(suspicion)}
          className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.14] shadow-sm"
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ease-out ${suspicionBarColor}`}
            style={{ width: `${Math.max(3, Math.min(100, suspicion))}%` }}
          />
        </div>
      </header>

      {/* ====================================================================
          BOTTOM STACK: Neo-Noir Dialogue Box + Thumb-Zone Controls
         ==================================================================== */}
      <div className={`mt-auto flex min-h-0 flex-col gap-2.5 px-4 pb-4 ${isImmersive ? 'relative' : ''}`}>
        {vocalFallbackRequired && vocalFeedback && (
          <div
            className={`relative ${Z_INDEX.hud} rounded-xl border border-amber-400/30 bg-zinc-950/95 p-3 backdrop-blur-md`}
          >
            <p className="text-xs leading-relaxed text-amber-200">{vocalFeedback}</p>
            <button
              id="btn-fallback-stealth"
              type="button"
              onClick={handleFallbackToStealth}
              className="mt-2 w-full rounded-lg bg-slate-100 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-white"
            >
              Basculer en Mode Furtif (Clavier)
            </button>
          </div>
        )}

        {apiError && (
          <div
            className={`relative ${Z_INDEX.hud} rounded-xl border border-rose-500/35 bg-zinc-950/95 p-3 backdrop-blur-md`}
          >
            <p className="noir-scroll max-h-24 overflow-y-auto text-xs leading-relaxed text-rose-200">
              {apiError.message}
            </p>
            <div className="mt-2 flex gap-2">
              {apiError.isAuthError && (
                <button
                  id="btn-arena-fix-apikey"
                  type="button"
                  onClick={onOpenApiModal}
                  className="flex-1 rounded-lg bg-slate-100 py-1.5 text-xs font-semibold text-slate-950"
                >
                  Clé API
                </button>
              )}
              <button
                id="btn-arena-retry"
                type="button"
                onClick={onRetryLastMessage}
                className="flex-1 rounded-lg border border-white/15 bg-white/[0.08] py-1.5 text-xs font-medium text-slate-100"
              >
                Réessayer
              </button>
              <button
                id="btn-arena-return-planque"
                type="button"
                onClick={onReturnToPlanque}
                className="flex-1 rounded-lg border border-white/10 bg-white/[0.03] py-1.5 text-xs font-medium text-slate-300"
              >
                Retour Planque
              </button>
            </div>
          </div>
        )}

        {/* NEO-NOIR DIALOGUE BOX (scrollable on compact/keyboard-resized viewports) */}
        <section
          aria-live="polite"
          className={`noir-scroll relative ${Z_INDEX.hud} max-h-[28dvh] overflow-y-auto rounded-2xl border bg-zinc-950/90 px-4 py-3 backdrop-blur-md transition-all duration-300 ${dialogueBorderClass}`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase ${npcBadgeClass}`}
              >
                {npcName}
              </span>

              <div aria-hidden="true" className="flex h-4 items-center gap-[3px]">
                {COMPACT_WAVE_BARS.map((weight, index) => {
                  const amplitudeScale = isBulletTimeActive
                    ? 0.35
                    : isMicCapturing
                      ? 1.0
                      : isNpcSpeaking
                        ? 0.92
                        : isLoading
                          ? 0.65
                          : 0.28

                  const barHeight = Math.round(4 + weight * 12 * amplitudeScale)
                  const speedSeconds = isBulletTimeActive
                    ? 3.8
                    : isMicCapturing
                      ? 0.5
                      : isNpcSpeaking
                        ? 0.68
                        : isLoading
                          ? 0.65
                          : 2.4

                  const style = {
                    height: `${barHeight}px`,
                    '--wave-duration': `${speedSeconds + (index % 3) * 0.14}s`,
                    '--wave-delay': `${(index * 0.06).toFixed(2)}s`,
                  } as CSSProperties

                  return (
                    <span
                      key={index}
                      style={style}
                      className={`animate-wave-bar w-[2.5px] rounded-full transition-[height,background-color] duration-200 ${waveColor} ${
                        isWaveActive ? 'opacity-100' : 'opacity-60'
                      }`}
                    />
                  )
                })}
              </div>
            </div>

            {!isClosingBeat && !isLoading && (
              <button
                id="btn-replay-dialogue"
                type="button"
                disabled={isMicActive}
                onClick={onReplayDialogue}
                aria-label={`Réécouter la réplique de ${npcName}`}
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] text-slate-300 transition-colors hover:bg-white/[0.1] hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Volume2
                  className={`h-3 w-3 ${isNpcSpeaking ? 'animate-pulse text-sky-300' : 'text-slate-400'}`}
                />
                <span>Réécouter</span>
              </button>
            )}
          </div>

          <div className="mt-2.5 min-h-[44px]">
            {isLoading ? (
              <p className="font-mono text-xs tracking-widest text-slate-400">...</p>
            ) : (
              <p
                id="arena-ephemeral-dialogue"
                style={{
                  opacity: playMode === 'vocal' ? Math.max(0.32, textOpacity) : textOpacity,
                  filter:
                    playMode === 'stealth' && textOpacity < 0.5
                      ? `blur(${((0.5 - textOpacity) * 3).toFixed(1)}px)`
                      : 'none',
                }}
                className="text-[16.5px] leading-snug font-medium tracking-tight text-slate-50 transition-[opacity,filter] duration-150 select-none"
              >
                « {currentTurn.dialogue_de} »
              </p>
            )}
          </div>

          {playMode === 'vocal' && !quickKeyboardOverride && isMicActive && (
            <p
              id="arena-live-transcript"
              className="mt-2 border-t border-white/[0.07] pt-2 text-xs leading-snug font-medium text-emerald-300"
            >
              {liveTranscript
                ? `« ${liveTranscript} »`
                : micState === 'stopping'
                  ? 'Finalisation de la transcription...'
                  : 'Écoute en allemand (de-DE)...'}
            </p>
          )}

          {playMode === 'vocal' &&
            !quickKeyboardOverride &&
            !isMicActive &&
            vocalFeedback &&
            !vocalFallbackRequired && (
              <p className="mt-2 border-t border-white/[0.07] pt-2 font-mono text-[11px] text-amber-300/90">
                {vocalFeedback}
              </p>
            )}
        </section>

        {/* THUMB-ZONE CONTROLS */}
        <footer className="space-y-2">
          {showKeyboardInput ? (
            <div className="flex items-center gap-2">
              <form onSubmit={handleSubmit} className="relative flex flex-1 items-center">
                <input
                  ref={inputRef}
                  id="input-stealth-reply"
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={isLoading || isClosingBeat}
                  placeholder="Répondre en allemand..."
                  enterKeyHint="send"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full rounded-xl border border-white/12 bg-zinc-900/90 py-3 pr-12 pl-3.5 text-base text-slate-100 placeholder:text-slate-500 focus:border-white/30 focus:outline-none disabled:opacity-50"
                />
                <button
                  id="btn-submit-stealth"
                  type="submit"
                  disabled={!hasDraftInput || isLoading || isClosingBeat}
                  aria-label="Envoyer la réplique"
                  className={`absolute right-1.5 flex h-9 w-9 items-center justify-center rounded-lg transition-all active:scale-95 ${
                    hasDraftInput && !isLoading && !isClosingBeat
                      ? 'bg-slate-100 text-slate-950 shadow-sm hover:bg-white'
                      : 'bg-white/[0.06] text-slate-500'
                  }`}
                >
                  <SendHorizontal className="h-4 w-4" />
                </button>
              </form>

              {playMode === 'vocal' && quickKeyboardOverride && (
                <button
                  id="btn-return-to-vocal"
                  type="button"
                  onClick={handleToggleQuickKeyboard}
                  aria-label="Revenir au micro"
                  title="Revenir au micro"
                  className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-900/90 text-sky-300 transition-colors hover:bg-white/[0.08] active:scale-95"
                >
                  <Mic className="h-4 w-4" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                id="btn-vocal-talk"
                type="button"
                onClick={handleVocalToggle}
                disabled={isLoading || isClosingBeat || micState === 'stopping'}
                aria-pressed={isMicCapturing}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl border py-3.5 text-sm font-semibold tracking-wide transition-all active:scale-[0.99] disabled:opacity-50 ${
                  isMicCapturing
                    ? 'border-emerald-400/55 bg-emerald-950/75 text-emerald-100 shadow-inner'
                    : 'border-white/12 bg-zinc-900/90 text-slate-100 hover:bg-zinc-800/90'
                }`}
              >
                {isMicCapturing ? (
                  <Square className="h-3.5 w-3.5 fill-emerald-300 text-emerald-300" />
                ) : (
                  <Mic className="h-4 w-4 text-sky-300" />
                )}
                <span>{vocalButtonLabel}</span>
              </button>

              <button
                id="btn-quick-keyboard"
                type="button"
                onClick={handleToggleQuickKeyboard}
                disabled={isLoading || isClosingBeat}
                aria-label="Basculer vers le clavier"
                title="Répondre au clavier"
                className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-900/90 text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white active:scale-95 disabled:opacity-50"
              >
                <Keyboard className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Control 2: BULLET-TIME (pointer capture + pointercancel + lostpointercapture + Space/Enter) */}
          <button
            id="btn-bullet-time"
            type="button"
            disabled={isBulletTimeDisabled}
            onPointerDown={handleBulletTimePointerDown}
            onPointerUp={onEndBulletTime}
            onPointerCancel={onEndBulletTime}
            onLostPointerCapture={onEndBulletTime}
            onKeyDown={handleBulletTimeKeyDown}
            onKeyUp={handleBulletTimeKeyUp}
            onBlur={onEndBulletTime}
            onContextMenu={(e) => e.preventDefault()}
            aria-pressed={isBulletTimeActive}
            aria-disabled={isBulletTimeDisabled}
            className={`no-touch-callout relative ${Z_INDEX.bulletTimeTrigger} flex w-full items-center justify-between rounded-xl border px-4 py-3.5 transition-all duration-150 ${
              isBulletTimeActive
                ? 'border-cyan-400/55 bg-cyan-950/85 text-cyan-100 shadow-inner'
                : isBulletTimeLocked
                  ? 'cursor-not-allowed border-white/[0.05] bg-zinc-900/50 text-slate-600 opacity-50'
                  : isBulletTimeDisabled
                    ? 'cursor-not-allowed border-white/[0.06] bg-zinc-900/60 text-slate-500 opacity-60'
                    : 'border-white/[0.1] bg-zinc-900/85 text-slate-200 hover:bg-zinc-800/90 active:scale-[0.99]'
            }`}
          >
            <span className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.18em] uppercase">
              {isBulletTimeLocked && <Lock className="h-3.5 w-3.5 text-slate-600" />}
              <span>Bullet-Time</span>
            </span>

            <span className="flex items-center gap-1.5" aria-hidden="true">
              {[0, 1, 2].map((pipIdx) => {
                const isFilled = pipIdx < bulletTimeCharges
                return (
                  <span
                    key={pipIdx}
                    className={`h-2 w-5 rounded-full transition-all duration-300 ${
                      isFilled
                        ? isBulletTimeActive
                          ? 'bg-cyan-300'
                          : 'bg-sky-400/90'
                        : 'bg-white/10'
                    }`}
                  />
                )
              })}
            </span>
          </button>
        </footer>
      </div>

      <BulletTimeOverlay isOpen={isBulletTimeActive} npcName={npcName} turnData={currentTurn} immersive={isImmersive} />
    </main>
  )
}
