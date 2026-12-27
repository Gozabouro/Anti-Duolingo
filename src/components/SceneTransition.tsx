import { useEffect, useState } from 'react'
import { Z_INDEX } from '../constants/ui'
import type { SceneConfig } from '../data/scenarios'

interface SceneTransitionProps {
  scene: SceneConfig
  onComplete: () => void
}

const FADE_OUT_AT_MS = 820
const COMPLETE_AT_MS = 1100

export function SceneTransition({ scene, onComplete }: SceneTransitionProps) {
  const [phase, setPhase] = useState<'enter' | 'visible' | 'exit'>('enter')

  useEffect(() => {
    const enterFrame = window.requestAnimationFrame(() => {
      setPhase('visible')
    })

    const exitTimer = window.setTimeout(() => {
      setPhase('exit')
    }, FADE_OUT_AT_MS)

    const completeTimer = window.setTimeout(() => {
      onComplete()
    }, COMPLETE_AT_MS)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        onComplete()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.cancelAnimationFrame(enterFrame)
      window.clearTimeout(exitTimer)
      window.clearTimeout(completeTimer)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onComplete])

  const isWarmScene = scene.id === 'scene_2b_hotel' || scene.id === 'scene_3_cafe'

  const timeColorClass = isWarmScene
    ? 'text-amber-300 drop-shadow-[0_0_22px_rgba(245,158,11,0.35)]'
    : 'text-cyan-300 drop-shadow-[0_0_22px_rgba(34,211,238,0.35)]'

  const dividerClass = isWarmScene
    ? 'bg-gradient-to-r from-transparent via-amber-400/70 to-transparent'
    : 'bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent'

  const glowStyle = isWarmScene
    ? 'radial-gradient(circle at 50% 42%, rgba(245, 158, 11, 0.14), rgba(9, 9, 11, 0) 62%)'
    : 'radial-gradient(circle at 50% 42%, rgba(34, 211, 238, 0.14), rgba(9, 9, 11, 0) 62%)'

  const opacityClass =
    phase === 'visible' ? 'opacity-100' : phase === 'exit' ? 'opacity-0' : 'opacity-0'

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onComplete}
      className={`noir-grain absolute inset-0 ${Z_INDEX.sceneTransition} flex cursor-pointer flex-col items-center justify-center bg-zinc-950 px-8 text-center transition-opacity duration-300 ease-out select-none ${opacityClass}`}
    >
      <div className="pointer-events-none absolute inset-0" style={{ background: glowStyle }} />

      <div
        className={`relative z-10 flex flex-col items-center transition-transform duration-500 ease-out ${
          phase === 'visible' ? 'translate-y-0 scale-100' : 'translate-y-1.5 scale-[0.985]'
        }`}
      >
        <p className={`font-mono text-4xl font-semibold tracking-[0.2em] ${timeColorClass}`}>
          {scene.timeCode}
        </p>

        <div className={`my-4 h-px w-16 ${dividerClass}`} />

        <h2 className="text-sm font-semibold tracking-[0.28em] text-zinc-100 uppercase">
          {scene.title}
        </h2>

        <p className="mt-2 font-mono text-[10px] tracking-[0.22em] text-zinc-500 uppercase">
          {scene.location}
        </p>
      </div>

      <span className="pointer-events-none absolute bottom-8 font-mono text-[10px] tracking-[0.18em] text-zinc-600 uppercase">
        Toucher pour passer
      </span>
    </div>
  )
}
