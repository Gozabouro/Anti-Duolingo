import { CornerDownLeft, Mic } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { getSuspicionTier } from './AmbientHalo'
import { BulletTimeOverlay } from './BulletTimeOverlay'
import type { LLMTurnResponse, PlayMode } from '../types/game'

interface AreneScreenProps {
  remainingMs: number
  suspicion: number
  playMode: PlayMode
  currentTurn: LLMTurnResponse
  dialogueAgeMs: number
  bulletTimeCharges: number
  bulletTimeUsedThisTurn: boolean
  isBulletTimeActive: boolean
  isLoading: boolean
  isClosingBeat: boolean
  apiError: { message: string; isAuthError: boolean } | null
  onSendMessage: (text: string) => void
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

function computeEphemeralOpacity(ageMs: number, isClosingBeat: boolean): number {
  if (isClosingBeat) return 1
  const fullVisibilityMs = 4600
  const fadeDurationMs = 2600
  if (ageMs <= fullVisibilityMs) return 1
  if (ageMs >= fullVisibilityMs + fadeDurationMs) return 0
  return 1 - (ageMs - fullVisibilityMs) / fadeDurationMs
}

export function AreneScreen({
  remainingMs,
  suspicion,
  playMode,
  currentTurn,
  dialogueAgeMs,
  bulletTimeCharges,
  bulletTimeUsedThisTurn,
  isBulletTimeActive,
  isLoading,
  isClosingBeat,
  apiError,
  onSendMessage,
  onStartBulletTime,
  onEndBulletTime,
  onSwitchToStealth,
  onOpenApiModal,
  onRetryLastMessage,
}: AreneScreenProps) {
  const [inputText, setInputText] = useState('')
  const [vocalNotice, setVocalNotice] = useState(false)
  const [depletedPulse, setDepletedPulse] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const tier = getSuspicionTier(suspicion)
  const canActivateBulletTime = bulletTimeCharges > 0 || bulletTimeUsedThisTurn
  const isUrgentChrono = remainingMs <= 15_000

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
    if (isClosingBeat) return
    if (!canActivateBulletTime) {
      setDepletedPulse(true)
      window.setTimeout(() => setDepletedPulse(false), 360)
      return
    }
    onStartBulletTime()
  }

  const handleVocalTap = () => {
    setVocalNotice(true)
    onSwitchToStealth()
    window.setTimeout(() => {
      inputRef.current?.focus()
    }, 60)
    window.setTimeout(() => {
      setVocalNotice(false)
    }, 3200)
  }

  const textOpacity = computeEphemeralOpacity(dialogueAgeMs, isClosingBeat)

  const suspicionBarColor =
    tier === 'cold' ? 'bg-sky-400' : tier === 'amber' ? 'bg-amber-400' : 'bg-red-500'

  const waveColor = isBulletTimeActive
    ? 'bg-sky-300/60'
    : tier === 'cold'
      ? 'bg-sky-300/85'
      : tier === 'amber'
        ? 'bg-amber-300/85'
        : 'bg-red-400/90'

  return (
    <main className="relative z-10 flex h-full flex-col justify-between px-5 pt-5 pb-5">
      <h1 className="sr-only">Gleis 7 — L’Arène</h1>

      {/* TOP: Chrono (01:30) + Suspicion Bar (Zero numeric score, Zero menu) */}
      <header className="space-y-3">
        <div className="flex items-center justify-center">
          <time
            id="arena-chrono"
            className={`font-mono text-3xl font-bold tracking-[0.12em] tabular-nums transition-colors duration-300 ${
              isBulletTimeActive
                ? 'text-sky-300'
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
          aria-label="Niveau de méfiance de Herr Weber"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(suspicion)}
          className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ease-out ${suspicionBarColor}`}
            style={{ width: `${Math.max(3, Math.min(100, suspicion))}%` }}
          />
        </div>
      </header>

      {/* CENTER: Animated Soundwave + Ephemeral Text in Stealth Mode */}
      <section
        aria-live="polite"
        className="relative my-auto flex flex-col items-center justify-center px-2 text-center"
      >
        {/* Animated Soundwave */}
        <div
          aria-hidden="true"
          className="flex h-16 items-center justify-center gap-1.5"
        >
          {WAVE_BARS.map((weight, index) => {
            const baseHeight = Math.round(14 + weight * 42)
            const speedSeconds = isBulletTimeActive
              ? 3.8
              : isLoading
                ? 0.65
                : textOpacity > 0.25
                  ? 1.05
                  : 2.1

            const style = {
              height: `${baseHeight}px`,
              '--wave-duration': `${speedSeconds + (index % 4) * 0.16}s`,
              '--wave-delay': `${(index * 0.07).toFixed(2)}s`,
            } as CSSProperties

            return (
              <span
                key={index}
                style={style}
                className={`animate-wave-bar w-1 rounded-full transition-colors duration-500 ${waveColor}`}
              />
            )
          })}
        </div>

        {/* Ephemeral NPC Line in Stealth Mode (appears sharply then fades out) */}
        <div className="mt-6 min-h-[76px] max-w-[340px]">
          {isLoading ? (
            <p className="font-mono text-xs tracking-wider text-slate-400">...</p>
          ) : playMode === 'stealth' ? (
            <p
              id="arena-ephemeral-dialogue"
              style={{
                opacity: textOpacity,
                filter: textOpacity < 0.5 ? `blur(${((0.5 - textOpacity) * 3.5).toFixed(1)}px)` : 'none',
              }}
              className="text-lg leading-snug font-medium tracking-tight text-slate-100 transition-[opacity,filter] duration-150 select-none"
            >
              « {currentTurn.dialogue_de} »
            </p>
          ) : null}

          {vocalNotice && (
            <p className="mt-2 font-mono text-[11px] text-amber-300/90">
              Micro prévu à l’Étape 3 · Mode Furtif activé
            </p>
          )}
        </div>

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
      <BulletTimeOverlay isOpen={isBulletTimeActive} turnData={currentTurn} />

      {/* BOTTOM THUMB ZONE: Strictly 2 Interactive Controls */}
      <footer className="relative z-40 space-y-2.5">
        {/* Control 1: Rapid Stealth Input OR Push-to-Talk Button */}
        {playMode === 'stealth' ? (
          <form onSubmit={handleSubmit} className="relative">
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
              className="noir-glass w-full rounded-xl py-3.5 pr-11 pl-4 text-base text-slate-100 placeholder:text-slate-500 focus:border-white/25 focus:outline-none disabled:opacity-50"
            />
            {inputText.trim().length > 0 && !isLoading && !isClosingBeat && (
              <button
                id="btn-submit-stealth"
                type="submit"
                aria-label="Envoyer la réplique"
                className="absolute top-1/2 right-2.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-slate-100 text-slate-950 transition-transform active:scale-95"
              >
                <CornerDownLeft className="h-4 w-4" />
              </button>
            )}
          </form>
        ) : (
          <button
            id="btn-vocal-talk"
            type="button"
            onClick={handleVocalTap}
            disabled={isLoading || isClosingBeat}
            className="noir-glass flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold tracking-wide text-slate-100 transition-colors hover:bg-white/[0.08] disabled:opacity-50"
          >
            <Mic className="h-4 w-4 text-sky-300" />
            <span>PARLER</span>
          </button>
        )}

        {/* Control 2: BULLET-TIME (Hold to open, 3 Sang-froid pips, no numeric counter) */}
        <button
          id="btn-bullet-time"
          type="button"
          onPointerDown={handleBulletTimePointerDown}
          onContextMenu={(e) => e.preventDefault()}
          aria-pressed={isBulletTimeActive}
          className={`no-touch-callout flex w-full items-center justify-between rounded-xl border px-4 py-3.5 transition-all duration-150 ${
            isBulletTimeActive
              ? 'border-sky-400/45 bg-sky-950/65 text-sky-100 shadow-inner'
              : depletedPulse
                ? 'border-red-500/40 bg-red-950/30 text-slate-500'
                : canActivateBulletTime
                  ? 'border-white/[0.09] bg-white/[0.04] text-slate-200 hover:bg-white/[0.07] active:scale-[0.99]'
                  : 'border-white/[0.04] bg-white/[0.015] text-slate-600'
          }`}
        >
          <span className="font-mono text-xs font-semibold tracking-[0.18em] uppercase">
            Bullet-Time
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
                        : 'bg-slate-200'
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
