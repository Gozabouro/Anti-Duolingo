import { BookOpen, Check, Volume2, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Z_INDEX } from '../constants/ui'
import { getSceneConfig } from '../data/scenarios'
import { useModalA11y } from '../hooks/useModalA11y'
import { audioService } from '../services/audioService'
import type { StoredScar } from '../types/game'

interface CicatricesModalProps {
  isOpen: boolean
  scars: StoredScar[]
  onMarkMastered: (scarId: string) => void
  onClose: () => void
}

export function CicatricesModal({
  isOpen,
  scars,
  onMarkMastered,
  onClose,
}: CicatricesModalProps) {
  const [speakingScarId, setSpeakingScarId] = useState<string | null>(null)

  const handleClose = useCallback(() => {
    audioService.stopSpeaking()
    setSpeakingScarId(null)
    onClose()
  }, [onClose])

  useModalA11y(isOpen, handleClose)

  if (!isOpen) return null

  const handlePlayScar = (scar: StoredScar) => {
    const originScene = getSceneConfig(scar.sceneId)
    setSpeakingScarId(scar.id)
    audioService.speakGerman(scar.native_upgrade_de, {
      rate: 0.9,
      voicePersona: originScene.voicePersona,
      immediate: true,
      onStart: () => setSpeakingScarId(scar.id),
      onEnd: () => {
        setSpeakingScarId((prev) => (prev === scar.id ? null : prev))
      },
    })
  }

  return (
    <div
      className={`fixed inset-0 ${Z_INDEX.modalCicatrices} flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-md`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-cicatrices-title"
    >
      <div className="noir-glass-heavy flex max-h-[82dvh] w-full max-w-[390px] flex-col rounded-2xl p-5 text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400/10 text-amber-300">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="modal-cicatrices-title"
                className="text-sm font-semibold tracking-tight text-slate-100"
              >
                Carnet de Cicatrices
              </h2>
              <p className="font-mono text-[10.5px] text-slate-400">
                {scars.length === 0
                  ? 'Aucune cicatrice active'
                  : `${scars.length} ${scars.length > 1 ? 'cicatrices à réviser' : 'cicatrice à réviser'}`}
              </p>
            </div>
          </div>
          <button
            id="btn-close-cicatrices-modal"
            type="button"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200"
            aria-label="Fermer le Carnet de Cicatrices"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Scar List */}
        <div className="noir-scroll mt-3.5 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          {scars.length === 0 ? (
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-7 text-center">
              <p className="font-mono text-xs text-slate-300">Terrain propre.</p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Les erreurs critiques détectées en mission apparaîtront ici pour révision audio et
                réinjection en Scène 2A / 2B.
              </p>
            </div>
          ) : (
            scars.map((scar) => {
              const originScene = getSceneConfig(scar.sceneId)
              const isSpeaking = speakingScarId === scar.id
              return (
                <article
                  key={scar.id}
                  className={`rounded-xl border bg-black/35 p-3.5 transition-colors ${
                    isSpeaking ? 'border-sky-400/45 bg-sky-950/20' : 'border-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[9.5px] tracking-wider text-slate-300 uppercase">
                      {originScene.timeCode} · {originScene.shortLabel}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePlayScar(scar)}
                        aria-label={`Écouter : ${scar.native_upgrade_de}`}
                        className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                          isSpeaking
                            ? 'border-sky-400/45 bg-sky-400/15 text-sky-300'
                            : 'border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.1] hover:text-white'
                        }`}
                      >
                        <Volume2 className={`h-3.5 w-3.5 ${isSpeaking ? 'animate-pulse' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => onMarkMastered(scar.id)}
                        title="Marquer comme maîtrisée"
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 font-mono text-[10px] text-slate-400 transition-colors hover:border-emerald-400/35 hover:bg-emerald-500/10 hover:text-emerald-300"
                      >
                        <Check className="h-3 w-3" />
                        <span>Maîtrisée</span>
                      </button>
                    </div>
                  </div>

                  {scar.player_attempt && (
                    <p className="mt-2 text-xs text-slate-400 line-through decoration-rose-400/60">
                      « {scar.player_attempt} »
                    </p>
                  )}

                  <p className="mt-1.5 text-[15px] leading-snug font-semibold tracking-tight text-slate-50">
                    {scar.native_upgrade_de}
                  </p>

                  {scar.context_fr && (
                    <p className="mt-1.5 border-t border-white/[0.06] pt-1.5 text-[11.5px] leading-relaxed text-slate-300/90">
                      {scar.context_fr}
                    </p>
                  )}
                </article>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
