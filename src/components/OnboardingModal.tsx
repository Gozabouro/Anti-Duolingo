import { ArrowRight, BookOpen, Clock, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sfxService } from '../services/sfxService'

interface OnboardingModalProps {
  isOpen: boolean
  onFinish: () => void
}

const STEPS = [
  {
    badge: '01 / 03 · BERLIN 23:42',
    title: 'Survie à Berlin',
    body: '23:42. Pas de QCM, pas de hibou vert. Tu parles en allemand sous pression face à des locaux impatients.',
    icon: ShieldAlert,
    accentClass: 'bg-sky-400/12 text-sky-300 border-sky-400/25',
  },
  {
    badge: '02 / 03 · SANG-FROID',
    title: 'Munitions & Bullet-Time',
    body: 'Prépare tes 5 Munitions A1 dans La Planque. Bloqué en plein dialogue ? Maintiens Bullet-Time pour figer le temps et voir une réponse de secours.',
    icon: Clock,
    accentClass: 'bg-cyan-400/12 text-cyan-300 border-cyan-400/25',
  },
  {
    badge: '03 / 03 · ROGUELIKE',
    title: 'Cicatrices',
    body: 'Chaque erreur laisse une Cicatrice. Les prochains personnages la réutiliseront contre toi jusqu’à ce que tu la maîtrises.',
    icon: BookOpen,
    accentClass: 'bg-amber-400/12 text-amber-300 border-amber-400/25',
  },
] as const

export function OnboardingModal({ isOpen, onFinish }: OnboardingModalProps) {
  const [stepIndex, setStepIndex] = useState(0)

  useEffect(() => {
    if (isOpen) {
      setStepIndex(0)
    }
  }, [isOpen])

  // Close cleanly on Escape key while blocking background interactions
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        sfxService.playUiTap()
        onFinish()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onFinish])

  if (!isOpen) return null

  const currentStep = STEPS[stepIndex] ?? STEPS[0]
  const Icon = currentStep.icon
  const isLastStep = stepIndex === STEPS.length - 1

  const handleNext = () => {
    sfxService.playUiTap()
    if (isLastStep) {
      onFinish()
    } else {
      setStepIndex((prev) => Math.min(STEPS.length - 1, prev + 1))
    }
  }

  const handleSkip = () => {
    sfxService.playUiTap()
    onFinish()
  }

  return (
    <div
      id="modal-onboarding"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-zinc-950/92 px-4 py-4 backdrop-blur-xl"
    >
      <div className="noir-scroll flex max-h-[90dvh] w-full flex-col justify-between overflow-y-auto rounded-2xl border border-white/[0.08] bg-zinc-950/95 p-5 shadow-[0_24px_64px_rgba(0,0,0,0.9)]">
        {/* Top Bar: 3-Segment Progress Bar + Passer */}
        <header className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[10.5px] font-semibold tracking-[0.2em] text-slate-400 uppercase">
              23:42 · GLEIS 7
            </span>
            <button
              id="btn-onboarding-skip"
              type="button"
              onClick={handleSkip}
              className="font-mono text-[11px] tracking-wider text-slate-400 uppercase transition-colors hover:text-slate-100"
            >
              Passer
            </button>
          </div>

          {/* 3-step Progress Bar */}
          <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
            {STEPS.map((_, idx) => (
              <div
                key={idx}
                className={`h-1 rounded-full transition-all duration-300 ${
                  idx <= stepIndex ? 'bg-slate-100' : 'bg-white/12'
                }`}
              />
            ))}
          </div>
        </header>

        {/* Center Step Content */}
        <section className="my-8 flex flex-col items-start space-y-5 px-0.5">
          <div
            className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${currentStep.accentClass}`}
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="space-y-2.5">
            <span className="font-mono text-[10.5px] font-semibold tracking-[0.18em] text-slate-400 uppercase">
              {currentStep.badge}
            </span>
            <h2
              id="onboarding-title"
              className="text-2xl font-bold tracking-tight text-slate-50"
            >
              {currentStep.title}
            </h2>
            <p className="text-[15px] leading-relaxed text-slate-300">
              {currentStep.body}
            </p>
          </div>
        </section>

        {/* Bottom CTA */}
        <footer className="pt-2">
          <button
            id="btn-onboarding-next"
            type="button"
            onClick={handleNext}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-sm font-bold tracking-wide text-slate-950 transition-all hover:bg-white active:scale-[0.99]"
          >
            <span>{isLastStep ? 'ENTRER SUR LE QUAI' : 'SUIVANT'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </footer>
      </div>
    </div>
  )
}
