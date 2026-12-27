import { ArrowRight, BookOpen, RotateCcw } from 'lucide-react'
import { useEffect } from 'react'
import type { SceneConfig } from '../data/scenarios'
import { sfxService } from '../services/sfxService'
import type { Act1JourneyState, LLMTurnResponse, RunEndReason, StoredScar } from '../types/game'

interface AutopsieScreenProps {
  sceneConfig: SceneConfig
  outcome: 'victory' | 'defeat'
  endReason: RunEndReason
  finalTurn: LLMTurnResponse
  criticalScars: StoredScar[]
  totalStoredScars: number
  masteredScarsCount: number
  act1Journey: Act1JourneyState
  onRewind: () => void
  onBranchToScene2A: () => void
  onBranchToScene2B: () => void
  onBranchToScene3: () => void
  onRestartAct1: () => void
  onOpenCicatrices: () => void
}

const SCENE_BILAN_LABELS = {
  scene_1_gleis_7: '23:42 Gleis 7',
  scene_2a_ice: '00:05 ICE 942 (2A)',
  scene_2b_hotel: '00:15 Hôtel (2B)',
  scene_3_cafe: '07:30 Café Mitte',
} as const

export function AutopsieScreen({
  sceneConfig,
  outcome,
  endReason,
  finalTurn,
  criticalScars,
  totalStoredScars,
  masteredScarsCount,
  act1Journey,
  onRewind,
  onBranchToScene2A,
  onBranchToScene2B,
  onBranchToScene3,
  onRestartAct1,
  onOpenCicatrices,
}: AutopsieScreenProps) {
  const isVictory = outcome === 'victory'
  const isScene1 = sceneConfig.id === 'scene_1_gleis_7'
  const isScene2 = sceneConfig.id === 'scene_2a_ice' || sceneConfig.id === 'scene_2b_hotel'
  const isScene3 = sceneConfig.id === 'scene_3_cafe'

  useEffect(() => {
    if (isVictory) {
      sfxService.playVictory()
    } else {
      sfxService.playDefeat()
    }
  }, [isVictory])

  const headline = isVictory
    ? sceneConfig.victoryHeadline
    : endReason === 'timeout'
      ? sceneConfig.defeatTimeoutHeadline
      : sceneConfig.defeatNpcHeadline

  const subheadline = isVictory
    ? sceneConfig.victorySubheadline
    : endReason === 'timeout'
      ? sceneConfig.defeatTimeoutSubheadline
      : sceneConfig.defeatNpcSubheadline

  const playedScenesForBilan =
    act1Journey.playedScenes.length > 0 ? act1Journey.playedScenes : [sceneConfig.id]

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
            {isScene3 ? 'Bilan de l’Acte 1' : 'Autopsie du Légiste'}
          </span>
          <span className="font-mono text-[10px] tracking-wider text-slate-500 uppercase">
            {sceneConfig.title} · Fin
          </span>
        </div>

        <h1 className="text-xl font-bold tracking-tight text-slate-50">{headline}</h1>
        <p className="text-xs leading-relaxed text-slate-300/90">{subheadline}</p>

        {/* Closing line from active NPC */}
        <div className="noir-glass mt-2 rounded-xl px-3.5 py-2.5">
          <span className="font-mono text-[10px] tracking-wider text-slate-400 uppercase">
            Dernière réplique · {sceneConfig.npcName}
          </span>
          <p className="mt-0.5 text-sm font-medium text-slate-100">
            « {finalTurn.dialogue_de} »
          </p>
        </div>
      </header>

      {/* Center: Act 1 Finale Summary (Scene 3) + 1-2 Critical Linguistic Scars */}
      <section
        aria-label="Cicatrices linguistiques détectées"
        className="noir-scroll my-3.5 flex-1 space-y-3 overflow-y-auto pr-0.5"
      >
        {/* Act 1 Finale Journey Recap computed strictly from played scenes in this run */}
        {isScene3 && (
          <article className="noir-glass rounded-xl border border-amber-400/20 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-[0.16em] text-amber-300 uppercase">
                Parcours de la nuit · Acte 1
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {playedScenesForBilan.length}{' '}
                {playedScenesForBilan.length > 1 ? 'scènes jouées' : 'scène jouée'}
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
              {playedScenesForBilan.map((sceneId, index) => (
                <span key={sceneId} className="inline-flex items-center gap-1.5">
                  {index > 0 && <span className="text-slate-500">→</span>}
                  <span
                    className={`rounded-md px-2 py-1 ${
                      sceneId === 'scene_3_cafe'
                        ? 'bg-amber-400/15 font-semibold text-amber-200'
                        : sceneId === 'scene_2a_ice' || sceneId === 'scene_2b_hotel'
                          ? 'bg-white/[0.06] text-sky-200'
                          : 'bg-white/[0.06] text-slate-200'
                    }`}
                  >
                    {SCENE_BILAN_LABELS[sceneId]}
                  </span>
                </span>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-xs">
              <span className="text-slate-400">Cicatrices accumulées</span>
              <span className="font-mono text-[11px] font-semibold text-slate-200">
                {totalStoredScars} {totalStoredScars > 1 ? 'actives' : 'active'} ·{' '}
                {masteredScarsCount} {masteredScarsCount > 1 ? 'maîtrisées' : 'maîtrisée'}
              </span>
            </div>
          </article>
        )}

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
              Aucune cicatrice critique relevée pendant l’échange. Vos chunks ont maintenu{' '}
              {sceneConfig.npcName} sous le seuil d’alerte.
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
                {sceneConfig.survivalChunkDe}
              </p>
              <p className="mt-0.5 text-[11.5px] text-slate-400">{sceneConfig.survivalChunkFr}</p>
            </div>
          </article>
        )}
      </section>

      {/* Bottom Bifurcator Actions */}
      <footer className="space-y-2.5 pt-1">
        {isScene1 && !isVictory ? (
          <>
            <button
              id="btn-branch-scene2b"
              type="button"
              onClick={onBranchToScene2B}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase transition-all hover:bg-white active:scale-[0.99]"
            >
              <span>ASSUMER LA GALÈRE : HÔTEL (SCÈNE 2B)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <button
              id="btn-rewind-scene"
              type="button"
              onClick={onRewind}
              className="noir-glass flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-xs font-semibold tracking-wider text-slate-100 uppercase transition-colors hover:bg-white/[0.08]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>REMBOBINER</span>
            </button>
          </>
        ) : isScene1 && isVictory ? (
          <>
            <button
              id="btn-branch-scene2a"
              type="button"
              onClick={onBranchToScene2A}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase transition-all hover:bg-white active:scale-[0.99]"
            >
              <span>MONTER DANS L’ICE 942 (SCÈNE 2A)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <button
              id="btn-replay-victory"
              type="button"
              onClick={onRewind}
              className="noir-glass flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-xs font-semibold tracking-wider text-slate-100 uppercase transition-colors hover:bg-white/[0.08]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>REMBOBINER LA SCÈNE</span>
            </button>
          </>
        ) : isScene2 ? (
          <>
            <button
              id="btn-branch-scene3"
              type="button"
              onClick={onBranchToScene3}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase transition-all hover:bg-white active:scale-[0.99]"
            >
              <span>LE LENDEMAIN : 07:30 CAFÉ MITTE (SCÈNE 3)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <button
              id="btn-rewind-branch"
              type="button"
              onClick={onRewind}
              className="noir-glass flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-xs font-semibold tracking-wider text-slate-100 uppercase transition-colors hover:bg-white/[0.08]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>REJOUER {sceneConfig.shortLabel}</span>
            </button>
          </>
        ) : (
          <>
            <button
              id="btn-restart-act1"
              type="button"
              onClick={onRestartAct1}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase transition-all hover:bg-white active:scale-[0.99]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>RECOMMENCER L’ACTE 1</span>
            </button>

            <button
              id="btn-open-cicatrices-finale"
              type="button"
              onClick={onOpenCicatrices}
              className="noir-glass flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-xs font-semibold tracking-wider text-slate-100 uppercase transition-colors hover:bg-white/[0.08]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>CARNET DE CICATRICES</span>
            </button>
          </>
        )}
      </footer>
    </main>
  )
}
