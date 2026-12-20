import { ArrowRight, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { DefeatReason, LLMTurnResponse, StoredScar } from '../types/game'

interface AutopsieScreenProps {
  outcome: 'victory' | 'defeat'
  defeatReason: DefeatReason
  finalTurn: LLMTurnResponse
  criticalScars: StoredScar[]
  totalStoredScars: number
  onRewind: () => void
}

export function AutopsieScreen({
  outcome,
  defeatReason,
  finalTurn,
  criticalScars,
  totalStoredScars,
  onRewind,
}: AutopsieScreenProps) {
  const [showScene2BNotice, setShowScene2BNotice] = useState(false)

  const isVictory = outcome === 'victory'

  const headline = isVictory
    ? 'ACCÈS QUAI 7 DÉBLOQUÉ'
    : defeatReason === 'timeout'
      ? '23:43 — DÉPART MANQUÉ'
      : 'INTERPELLATION — POSTE DB'

  const subheadline = isVictory
    ? 'Vous récupérez l’enveloppe dans la consigne 47 et montez dans l’ICE juste avant le coup de sifflet.'
    : defeatReason === 'timeout'
      ? 'Les portes automatiques du dernier train se verrouillent sous vos yeux. Quai désert.'
      : 'La méfiance de Herr Weber a atteint le point de rupture. Il vous escorte hors du quai.'

  return (
    <main className="relative z-10 flex h-full flex-col justify-between px-5 pt-5 pb-5">
      {/* Top Dossier Header — Zero school grade, pure narrative forensic report */}
      <header className="space-y-2">
        <div className="flex items-center justify-between">
          <span
            className={`font-mono text-[10.5px] font-semibold tracking-[0.2em] uppercase ${
              isVictory ? 'text-sky-300' : 'text-amber-400'
            }`}
          >
            Autopsie du Légiste
          </span>
          <span className="font-mono text-[10px] tracking-wider text-slate-500 uppercase">
            Gleis 7 · Fin de séquence
          </span>
        </div>

        <h1 className="text-xl font-bold tracking-tight text-slate-50">{headline}</h1>
        <p className="text-xs leading-relaxed text-slate-300/90">{subheadline}</p>

        {/* Closing line from Herr Weber */}
        <div className="noir-glass mt-2 rounded-xl px-3.5 py-2.5">
          <span className="font-mono text-[10px] tracking-wider text-slate-400 uppercase">
            Dernière réplique · Herr Weber
          </span>
          <p className="mt-0.5 text-sm font-medium text-slate-100">
            « {finalTurn.dialogue_de} »
          </p>
        </div>
      </header>

      {/* Center: 1-2 Critical Linguistic Scars + Native Upgrade Chunks */}
      <section
        aria-label="Cicatrices linguistiques détectées"
        className="noir-scroll my-3.5 flex-1 space-y-3 overflow-y-auto pr-0.5"
      >
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10.5px] font-semibold tracking-[0.16em] text-slate-300 uppercase">
            {criticalScars.length > 0
              ? `Cicatrices Critiques (${criticalScars.length})`
              : 'Diagnostic Terrain'}
          </span>
          <span className="font-mono text-[10px] text-slate-500">
            {totalStoredScars === 0
              ? 'Aucune cicatrice enregistrée'
              : `${totalStoredScars} ${totalStoredScars > 1 ? 'cicatrices enregistrées' : 'cicatrice enregistrée'}`}
          </span>
        </div>

        {criticalScars.length > 0 ? (
          <div className="space-y-2.5">
            {criticalScars.map((scar) => (
              <article key={scar.id} className="noir-glass rounded-xl p-3.5">
                {scar.player_attempt && (
                  <div className="space-y-0.5">
                    <span className="font-mono text-[10px] tracking-wider text-rose-300/80 uppercase">
                      Friction sous pression
                    </span>
                    <p className="text-xs text-slate-400 line-through decoration-rose-400/60">
                      « {scar.player_attempt} »
                    </p>
                  </div>
                )}

                <div className="mt-2.5 space-y-0.5">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-sky-300 uppercase">
                    Chunk natif d’upgrade
                  </span>
                  <p className="text-[15px] font-semibold tracking-tight text-slate-50">
                    {scar.native_upgrade_de}
                  </p>
                </div>

                {scar.context_fr && (
                  <p className="mt-2 border-t border-white/[0.06] pt-2 text-xs leading-relaxed text-slate-300/90">
                    {scar.context_fr}
                  </p>
                )}
              </article>
            ))}
          </div>
        ) : isVictory ? (
          <article className="noir-glass space-y-2.5 rounded-xl p-4">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-sky-300 uppercase">
              Exécution sans bavure
            </span>
            <p className="text-xs leading-relaxed text-slate-300">
              Aucune cicatrice critique relevée pendant l’échange. Vos chunks ont maintenu Herr
              Weber sous le seuil d’alerte.
            </p>
            <div className="border-t border-white/[0.06] pt-2.5">
              <span className="font-mono text-[10px] tracking-wider text-amber-300/90 uppercase">
                Munition i+1 repérée sur le terrain
              </span>
              <p className="mt-1 text-sm font-semibold text-slate-100">
                {finalTurn.risky_chunk_de}
              </p>
              <p className="mt-0.5 text-[11.5px] text-slate-400">
                {finalTurn.risky_chunk_hint_fr}
              </p>
            </div>
          </article>
        ) : (
          <article className="noir-glass space-y-2.5 rounded-xl p-4">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-amber-300 uppercase">
              Sidération sous pression
            </span>
            <p className="text-xs leading-relaxed text-slate-300">
              Le chrono vous a pris de vitesse avant qu’une cicatrice verbale ne soit enregistrée.
              En cas de blocage, dégainez immédiatement un chunk d’urgence :
            </p>
            <div className="border-t border-white/[0.06] pt-2.5">
              <span className="font-mono text-[10px] tracking-wider text-sky-300 uppercase">
                Chunk réflexe de survie
              </span>
              <p className="mt-1 text-sm font-semibold text-slate-100">
                Entschuldigung, mein Zug fährt gleich ab!
              </p>
              <p className="mt-0.5 text-[11.5px] text-slate-400">
                Signaler immédiatement l’urgence du départ
              </p>
            </div>
          </article>
        )}

        {showScene2BNotice && (
          <div className="noir-glass-heavy rounded-xl border border-amber-400/25 p-3.5">
            <p className="font-mono text-[10.5px] font-semibold tracking-wider text-amber-300 uppercase">
              00:15 — Hôtel Friedrichstraße (Étape 4)
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Vos cicatrices sont archivées dans votre dossier. La bifurcation dynamique vers la
              Scène 2B sera activée à l’Étape 4 du plan.
            </p>
          </div>
        )}
      </section>

      {/* Bottom Bifurcator Actions */}
      <footer className="space-y-2.5 pt-1">
        {!isVictory ? (
          <>
            <button
              id="btn-rewind-scene"
              type="button"
              onClick={onRewind}
              className="noir-glass flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-xs font-semibold tracking-wider text-slate-100 uppercase transition-colors hover:bg-white/[0.08]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>REMBOBINER</span>
            </button>

            <button
              id="btn-branch-scene2b"
              type="button"
              onClick={() => setShowScene2BNotice(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase transition-all hover:bg-white active:scale-[0.99]"
            >
              <span>ASSUMER LA GALÈRE (Scène 2B)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        ) : (
          <button
            id="btn-replay-victory"
            type="button"
            onClick={onRewind}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase transition-all hover:bg-white active:scale-[0.99]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>REMBOBINER LA SCÈNE</span>
          </button>
        )}
      </footer>
    </main>
  )
}
