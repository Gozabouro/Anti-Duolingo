import { Lock, Mic, SendHorizontal, Square, Volume2 } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { SceneVisuals } from '../data/scenarios'
import { audioService } from '../services/audioService'
import type { LLMTurnResponse, PlayMode } from '../types/game'
import { getSuspicionTier } from './AmbientHalo'
import { BulletTimeOverlay } from './BulletTimeOverlay'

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
}

const WAVE_BARS = [
  0.32, 0.48, 0.65, 0.42, 0.84, 0.96, 0.72, 0.56, 0.9, 1.0, 0.78, 0.94, 0.68, 0.5, 0.86, 0.74,
  0.52, 0.62, 0.4, 0.28,
]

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
  // Stay 100% visible for at least 5 full seconds AFTER the audio finishes
  const fullVisibilityMs = 5000
  const fadeDurationMs = 2600
  if (ageMs <= fullVisibilityMs) return 1
  if (ageMs >= fullVisibilityMs + fadeDurationMs) return 0
  return 1 - (ageMs - fullVisibilityMs) / fadeDurationMs
}

function getPortraitMood(suspicion: number): 'calm' | 'suspicious' | 'hostile' {
  if (suspicion < 40) return 'calm'
  if (suspicion < 75) return 'suspicious'
  return 'hostile'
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
}: AreneScreenProps) {
  const [inputText, setInputText] = useState('')
  const [isSpikeFlashing, setIsSpikeFlashing] = useState(false)

  // Tap-to-Talk state (Mode Vocal, Android-hardened)
  const [isPlayerSpeaking, setIsPlayerSpeaking] = useState(false)
  const [liveTranscript, setLiveTranscript] = useState('')
  const [vocalFeedback, setVocalFeedback] = useState<string | null>(null)
  const [vocalFallbackRequired, setVocalFallbackRequired] = useState(false)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const vocalTimerRef = useRef<number | null>(null)

  const tier = getSuspicionTier(suspicion)
  const portraitMood = getPortraitMood(suspicion)
  const isChronoPaused = isLoading || apiError !== null
  const isBulletTimeLocked = bulletTimeCharges <= 0 && !isBulletTimeActive
  const isBulletTimeDisabled = isBulletTimeLocked || isChronoPaused || isClosingBeat
  const isUrgentChrono = remainingMs <= 15_000 && !isChronoPaused

  // Trigger short horizontal shake + red flash whenever player raises suspicion (suspicion_delta > 0)
  useEffect(() => {
    if (suspicionSpikeKey <= 0) return
    setIsSpikeFlashing(true)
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
      setIsPlayerSpeaking(false)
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

  // Release Bullet-Time reliably anywhere on pointerup / pointercancel / blur
  useEffect(() => {
    if (!isBulletTimeActive) return

    const handleGlobalRelease = () => {
      onEndBulletTime()
    }

    window.addEventListener('pointerup', handleGlobalRelease)
    window.addEventListener('pointercancel', handleGlobalRelease)
    window.addEventListener('blur', handleGlobalRelease)
    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease)
      window.removeEventListener('pointercancel', handleGlobalRelease)
      window.removeEventListener('blur', handleGlobalRelease)
    }
  }, [isBulletTimeActive, onEndBulletTime])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = inputText.trim()
    if (!trimmed || isLoading || isClosingBeat) return
    setInputText('')
    onSendMessage(trimmed)
  }

  const handleBulletTimePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (isBulletTimeDisabled) return
    onStartBulletTime()
  }

  // Tap-to-Talk: 1st tap starts recording, 2nd tap stops & sends
  const handleVocalToggle = () => {
    if (isLoading || isClosingBeat) return

    // 2nd tap: stop recording immediately & flush latest transcript
    if (isPlayerSpeaking) {
      setIsPlayerSpeaking(false)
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
      onListeningChange: (listening) => {
        setIsPlayerSpeaking(listening)
      },
      onTranscriptUpdate: (transcript) => {
        setLiveTranscript(transcript)
      },
      onFinalResult: (transcript) => {
        setIsPlayerSpeaking(false)
        setLiveTranscript('')
        const clean = transcript.trim()
        if (clean) {
          onSendMessage(clean)
        } else {
          showTransientVocalFeedback('Aucune voix détectée — appuyez et parlez en allemand')
        }
      },
      onError: (message) => {
        setIsPlayerSpeaking(false)
        setLiveTranscript('')
        setVocalFallbackRequired(true)
        setVocalFeedback(message)
      },
    })

    if (!started) {
      setIsPlayerSpeaking(false)
    }
  }

  const handleFallbackToStealth = () => {
    audioService.cancelPushToTalk()
    setIsPlayerSpeaking(false)
    setLiveTranscript('')
    setVocalFallbackRequired(false)
    setVocalFeedback(null)
    onSwitchToStealth()
    window.setTimeout(() => {
      inputRef.current?.focus()
    }, 60)
  }

  const textOpacity = computeEphemeralOpacity(dialogueAgeMs, isNpcSpeaking, isClosingBeat)
  const hasDraftInput = inputText.trim().length > 0

  const suspicionBarColor =
    tier === 'cold' ? 'bg-sky-400' : tier === 'amber' ? 'bg-amber-400' : 'bg-red-500'

  // Soundwave synchronized with player mic or Herr Weber TTS
  const isWaveActive = isPlayerSpeaking || isNpcSpeaking
  const waveColor = isBulletTimeActive
    ? 'bg-sky-300/45'
    : isPlayerSpeaking
      ? 'bg-emerald-400/95'
      : tier === 'cold'
        ? 'bg-sky-300/90'
        : tier === 'amber'
          ? 'bg-amber-300/90'
          : 'bg-red-400/95'

  const portraitBorderClass = isBulletTimeActive
    ? 'border-cyan-300/65 shadow-[0_0_24px_rgba(34,211,238,0.28)]'
    : isSpikeFlashing
      ? 'border-red-500 shadow-[0_0_28px_rgba(239,68,68,0.55)]'
      : portraitMood === 'calm'
        ? 'border-sky-400/50 shadow-[0_14px_34px_rgba(0,0,0,0.75)]'
        : portraitMood === 'suspicious'
          ? 'border-amber-400/65 shadow-[0_14px_34px_rgba(217,119,6,0.22)]'
          : 'border-red-500/80 shadow-[0_14px_36px_rgba(220,38,38,0.32)]'

  const speakingHaloColorClass =
    portraitMood === 'calm'
      ? 'ring-sky-400/65 bg-sky-400/20'
      : portraitMood === 'suspicious'
        ? 'ring-amber-400/70 bg-amber-400/20'
        : 'ring-red-500/75 bg-red-500/25'

  return (
    <main className="relative z-10 flex h-full flex-col justify-between overflow-hidden px-5 pt-4 pb-5">
      <h1 className="sr-only">Gleis 7 — L’Arène</h1>

      {/* Full-screen Neo-Noir Scene Backdrop + Dark Readability Gradient */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <img
          src={sceneVisuals.backgroundUrl}
          alt=""
          className={`h-full w-full object-cover object-center transition-all duration-500 ${
            isBulletTimeActive
              ? 'scale-[1.02] opacity-35 grayscale'
              : `opacity-45 ${sceneVisuals.visualFilterClass ?? ''}`
          }`}
        />
        <div
          className={`absolute inset-0 transition-colors duration-300 ${
            isBulletTimeActive
              ? 'bg-gradient-to-b from-[#040B14]/85 via-[#061826]/72 to-[#040A12]/96'
              : 'bg-gradient-to-b from-[#0A0A0F]/82 via-[#0A0A0F]/62 to-[#0A0A0F]/95'
          }`}
        />
      </div>

      {/* TOP: Chrono (01:30) + Suspicion Bar (Zero numeric score, Zero menu) */}
      <header className="space-y-2.5">
        <div className="flex items-center justify-center">
          <time
            id="arena-chrono"
            className={`font-mono text-3xl font-bold tracking-[0.12em] tabular-nums transition-all duration-300 ${
              isChronoPaused
                ? 'text-slate-400 opacity-60'
                : isBulletTimeActive
                  ? 'text-cyan-300'
                  : isUrgentChrono
                    ? 'animate-pulse text-red-400'
                    : 'text-slate-100'
            }`}
          >
            {formatChrono(remainingMs)}
          </time>
        </div>

        {/* Pure tactile Suspicion gauge — starts at 35%, NO numeric digit per Règle Zéro Cockpit */}
        <div
          id="arena-suspicion-bar"
          role="progressbar"
          aria-label={`Niveau de méfiance de ${npcName}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(suspicion)}
          className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]"
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ease-out ${suspicionBarColor}`}
            style={{ width: `${Math.max(3, Math.min(100, suspicion))}%` }}
          />
        </div>
      </header>

      {/* CENTER: Dynamic NPC Portrait + Synchronized Soundwave + NPC Dialogue */}
      <section
        aria-live="polite"
        className="relative my-auto flex flex-col items-center justify-center px-2 text-center"
      >
        {/* Dynamic Neo-Noir NPC Portrait with Micro-Animations */}
        <div
          key={isSpikeFlashing ? `spike-${suspicionSpikeKey}` : 'steady'}
          className={`relative mb-4 ${isSpikeFlashing ? 'animate-portrait-shake' : ''}`}
        >
          {/* Luminous Pulsing Halo when NPC Voice is Speaking */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-2 rounded-[22px] blur-md ring-2 transition-opacity duration-300 ${speakingHaloColorClass} ${
              isNpcSpeaking && !isBulletTimeActive
                ? 'animate-speaking-halo opacity-100'
                : 'opacity-0'
            }`}
          />

          {/* Rounded-Square Neo-Noir Portrait Frame */}
          <div
            id="arena-npc-portrait"
            className={`relative h-32 w-32 overflow-hidden rounded-2xl border-2 bg-[#0A0A0F] transition-all duration-500 sm:h-36 sm:w-36 ${portraitBorderClass}`}
          >
            {/* Cross-fading portrait layers (preloaded for 0ms flicker-free mood transitions) */}
            <div
              className={`animate-portrait-breathe relative h-full w-full transition-[filter] duration-300 ${
                isBulletTimeActive ? 'portrait-frozen grayscale contrast-110 brightness-90' : ''
              }`}
            >
              {sceneVisuals.hasDistinctMoodPortraits ? (
                <>
                  <img
                    src={sceneVisuals.portraits.calm}
                    alt={`${npcName} calme`}
                    className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ease-in-out ${
                      portraitMood === 'calm' ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <img
                    src={sceneVisuals.portraits.suspicious}
                    alt={`${npcName} méfiant`}
                    className={`absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ease-in-out ${
                      portraitMood === 'suspicious' ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <img
                    src={sceneVisuals.portraits.hostile}
                    alt={`${npcName} hostile`}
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
                    className={`absolute inset-0 h-full w-full object-cover object-top ${
                      sceneVisuals.visualFilterClass ?? ''
                    }`}
                  />
                  {/* Progressive amber -> crimson tension wash for single-portrait NPC (Frau Vogel) */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 transition-colors duration-700 ${
                      portraitMood === 'calm'
                        ? 'bg-transparent'
                        : portraitMood === 'suspicious'
                          ? 'bg-amber-500/20 mix-blend-color'
                          : 'bg-red-600/30 mix-blend-color'
                    }`}
                  />
                </>
              )}
            </div>

            {/* Subtle bottom vignette inside portrait frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent"
            />

            {/* Bullet-Time Cold Cyan Overlay */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 bg-cyan-400/20 transition-opacity duration-200 ${
                isBulletTimeActive ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Suspicion Spike Red Flash Overlay */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 bg-red-500/35 transition-opacity duration-200 ${
                isSpikeFlashing ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>
        </div>

        {/* Animated Soundwave synchronized with NPC TTS & Player Mic */}
        <div aria-hidden="true" className="flex h-10 items-center justify-center gap-1.5">
          {WAVE_BARS.map((weight, index) => {
            const amplitudeScale = isBulletTimeActive
              ? 0.35
              : isPlayerSpeaking
                ? 1.0
                : isNpcSpeaking
                  ? 0.92
                  : isLoading
                    ? 0.6
                    : 0.32

            const barHeight = Math.round(8 + weight * 30 * amplitudeScale)
            const speedSeconds = isBulletTimeActive
              ? 4.0
              : isPlayerSpeaking
                ? 0.52
                : isNpcSpeaking
                  ? 0.72
                  : isLoading
                    ? 0.65
                    : 2.5

            const style = {
              height: `${barHeight}px`,
              '--wave-duration': `${speedSeconds + (index % 4) * 0.14}s`,
              '--wave-delay': `${(index * 0.06).toFixed(2)}s`,
            } as CSSProperties

            return (
              <span
                key={index}
                style={style}
                className={`animate-wave-bar w-1 rounded-full transition-[height,background-color,opacity] duration-300 ${waveColor} ${
                  isWaveActive ? 'opacity-100' : 'opacity-65'
                }`}
              />
            )
          })}
        </div>

        {/* NPC Written Line (shown in BOTH Stealth & Vocal modes as browser-TTS safety net) */}
        <div className="mt-4 flex min-h-[88px] max-w-[340px] flex-col items-center">
          {isLoading ? (
            <p className="font-mono text-xs tracking-wider text-slate-400">...</p>
          ) : (
            <>
              <p
                id="arena-ephemeral-dialogue"
                style={{
                  opacity: playMode === 'vocal' ? Math.max(0.28, textOpacity) : textOpacity,
                  filter:
                    playMode === 'stealth' && textOpacity < 0.5
                      ? `blur(${((0.5 - textOpacity) * 3.5).toFixed(1)}px)`
                      : 'none',
                }}
                className="text-lg leading-snug font-medium tracking-tight text-slate-100 transition-[opacity,filter] duration-150 select-none"
              >
                « {currentTurn.dialogue_de} »
              </p>

              {/* Discreet Replay Button */}
              {!isClosingBeat && (
                <button
                  id="btn-replay-dialogue"
                  type="button"
                  onClick={onReplayDialogue}
                  aria-label={`Réécouter la réplique de ${npcName}`}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 font-mono text-[10.5px] text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-200 active:scale-95"
                >
                  <Volume2
                    className={`h-3 w-3 ${isNpcSpeaking ? 'animate-pulse text-sky-300' : 'text-slate-400'}`}
                  />
                  <span>Réécouter</span>
                </button>
              )}

              {/* Live Voice Capture Preview (Mode Vocal) */}
              {playMode === 'vocal' && isPlayerSpeaking && (
                <p
                  id="arena-live-transcript"
                  className="mt-3 text-sm leading-snug font-medium text-emerald-300/95"
                >
                  {liveTranscript ? `« ${liveTranscript} »` : 'Écoute en allemand (de-DE)...'}
                </p>
              )}

              {playMode === 'vocal' && !isPlayerSpeaking && vocalFeedback && !vocalFallbackRequired && (
                <p className="mt-3 font-mono text-[11px] text-amber-300/90">{vocalFeedback}</p>
              )}
            </>
          )}
        </div>

        {/* Clean fallback banner if Tap-to-Talk is unsupported or mic permission refused */}
        {vocalFallbackRequired && vocalFeedback && (
          <div className="noir-glass-heavy mt-3 w-full max-w-[350px] rounded-xl p-3.5 text-left">
            <p className="text-xs leading-relaxed text-amber-200">{vocalFeedback}</p>
            <button
              id="btn-fallback-stealth"
              type="button"
              onClick={handleFallbackToStealth}
              className="mt-2.5 w-full rounded-lg bg-slate-100 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-white"
            >
              Basculer en Mode Furtif (Clavier)
            </button>
          </div>
        )}

        {/* Non-cockpit recovery banner ONLY if network / API key error happens mid-run */}
        {apiError && (
          <div className="noir-glass-heavy mt-3 w-full max-w-[350px] rounded-xl p-3.5 text-left">
            <p className="text-xs leading-relaxed text-rose-200">{apiError.message}</p>
            <div className="mt-2.5 flex gap-2">
              {apiError.isAuthError && (
                <button
                  id="btn-arena-fix-apikey"
                  type="button"
                  onClick={onOpenApiModal}
                  className="flex-1 rounded-lg bg-slate-100 py-2 text-xs font-semibold text-slate-950"
                >
                  Clé API
                </button>
              )}
              <button
                id="btn-arena-retry"
                type="button"
                onClick={onRetryLastMessage}
                className="flex-1 rounded-lg border border-white/15 bg-white/[0.06] py-2 text-xs font-medium text-slate-100"
              >
                Réessayer
              </button>
            </div>
          </div>
        )}
      </section>

      {/* SCREEN 3: Instant 0ms Pre-calculated Bullet-Time Overlay */}
      <BulletTimeOverlay isOpen={isBulletTimeActive} npcName={npcName} turnData={currentTurn} />

      {/* BOTTOM THUMB ZONE: Strictly 2 Interactive Controls */}
      <footer className="relative z-40 space-y-2.5">
        {/* Control 1: Rapid Stealth Input + Always-visible Send Button OR Tap-to-Talk Button */}
        {playMode === 'stealth' ? (
          <form onSubmit={handleSubmit} className="relative flex items-center">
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
              className="noir-glass w-full rounded-xl py-3.5 pr-14 pl-4 text-base text-slate-100 placeholder:text-slate-500 focus:border-white/25 focus:outline-none disabled:opacity-50"
            />
            <button
              id="btn-submit-stealth"
              type="submit"
              disabled={!hasDraftInput || isLoading || isClosingBeat}
              aria-label="Envoyer la réplique"
              className={`absolute right-2 flex h-9 w-9 items-center justify-center rounded-lg transition-all active:scale-95 ${
                hasDraftInput && !isLoading && !isClosingBeat
                  ? 'bg-slate-100 text-slate-950 shadow-sm hover:bg-white'
                  : 'bg-white/[0.06] text-slate-500'
              }`}
            >
              <SendHorizontal className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <button
            id="btn-vocal-talk"
            type="button"
            onClick={handleVocalToggle}
            disabled={isLoading || isClosingBeat}
            aria-pressed={isPlayerSpeaking}
            className={`flex w-full items-center justify-center gap-2.5 rounded-xl border py-3.5 text-sm font-semibold tracking-wide transition-all active:scale-[0.99] disabled:opacity-50 ${
              isPlayerSpeaking
                ? 'border-emerald-400/50 bg-emerald-950/60 text-emerald-100 shadow-inner'
                : 'noir-glass text-slate-100 hover:bg-white/[0.08]'
            }`}
          >
            {isPlayerSpeaking ? (
              <Square className="h-3.5 w-3.5 fill-emerald-300 text-emerald-300" />
            ) : (
              <Mic className="h-4 w-4 text-sky-300" />
            )}
            <span>{isPlayerSpeaking ? 'APPUYER POUR ENVOYER' : 'APPUYER POUR PARLER'}</span>
          </button>
        )}

        {/* Control 2: BULLET-TIME (Hold to open, 3 Sang-froid pips, locked at 0) */}
        <button
          id="btn-bullet-time"
          type="button"
          disabled={isBulletTimeDisabled}
          onPointerDown={handleBulletTimePointerDown}
          onContextMenu={(e) => e.preventDefault()}
          aria-pressed={isBulletTimeActive}
          aria-disabled={isBulletTimeDisabled}
          className={`no-touch-callout flex w-full items-center justify-between rounded-xl border px-4 py-3.5 transition-all duration-150 ${
            isBulletTimeActive
              ? 'border-sky-400/45 bg-sky-950/65 text-sky-100 shadow-inner'
              : isBulletTimeLocked
                ? 'cursor-not-allowed border-white/[0.04] bg-white/[0.015] text-slate-600 opacity-50'
                : isBulletTimeDisabled
                  ? 'cursor-not-allowed border-white/[0.06] bg-white/[0.025] text-slate-500 opacity-60'
                  : 'border-white/[0.09] bg-white/[0.04] text-slate-200 hover:bg-white/[0.07] active:scale-[0.99]'
          }`}
        >
          <span className="flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.18em] uppercase">
            {isBulletTimeLocked && <Lock className="h-3.5 w-3.5 text-slate-600" />}
            <span>Bullet-Time</span>
          </span>

          {/* 3 Sang-froid visual pips (no numeric score) */}
          <span className="flex items-center gap-1.5" aria-hidden="true">
            {[0, 1, 2].map((pipIdx) => {
              const isFilled = pipIdx < bulletTimeCharges
              return (
                <span
                  key={pipIdx}
                  className={`h-2 w-5 rounded-full transition-all duration-300 ${
                    isFilled
                      ? isBulletTimeActive
                        ? 'bg-sky-300'
                        : 'bg-sky-400/90'
                      : 'bg-white/10'
                  }`}
                />
              )
            })}
          </span>
        </button>
      </footer>
    </main>
  )
}
