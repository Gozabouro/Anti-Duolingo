import {
  ArrowRight,
  BookOpen,
  HelpCircle,
  KeyRound,
  Mic,
  TrainFront,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useState } from 'react'
import type { SceneConfig } from '../data/scenarios'
import { audioService } from '../services/audioService'
import { sfxService } from '../services/sfxService'
import type { PlayMode, SceneId, StoredScar } from '../types/game'

interface PlanqueScreenProps {
  sceneConfig: SceneConfig
  hasApiKey: boolean
  playMode: PlayMode
  sfxMuted: boolean
  savedScarsCount: number
  reinjectedScars: StoredScar[]
  onChangePlayMode: (mode: PlayMode) => void
  onToggleSfxMute: () => void
  onOpenApiModal: () => void
  onOpenOnboarding: () => void
  onOpenCicatrices: () => void
  onEnterArena: () => void
  onSelectScene: (sceneId: SceneId) => void
}

const SCENE_TABS: Array<{ id: SceneId; label: string }> = [
  { id: 'scene_1_gleis_7', label: 'Gleis 7' },
  { id: 'scene_2a_ice', label: 'ICE 2A' },
  { id: 'scene_2b_hotel', label: 'Hôtel 2B' },
  { id: 'scene_3_cafe', label: 'Café 3' },
]

export function PlanqueScreen({
  sceneConfig,
  hasApiKey,
  playMode,
  sfxMuted,
  savedScarsCount,
  reinjectedScars,
  onChangePlayMode,
  onToggleSfxMute,
  onOpenApiModal,
  onOpenOnboarding,
  onOpenCicatrices,
  onEnterArena,
  onSelectScene,
}: PlanqueScreenProps) {
  const [speakingChunkId, setSpeakingChunkId] = useState<string | null>(null)
  const isVoiceSupported = audioService.isPushToTalkSupported()
  const isBranchScene = sceneConfig.id !== 'scene_1_gleis_7'

  const handlePlayChunk = (chunkId: string, chunkDe: string) => {
    setSpeakingChunkId(chunkId)
    audioService.speakGerman(chunkDe, {
      rate: 0.9,
      voicePersona: sceneConfig.voicePersona,
      immediate: true,
      onStart: () => setSpeakingChunkId(chunkId),
      onEnd: () => {
        setSpeakingChunkId((prev) => (prev === chunkId ? null : prev))
      },
    })
  }

  const handleEnterClick = () => {
    sfxService.playUiTap()
    setSpeakingChunkId(null)
    onEnterArena()
  }

  const handleSceneSwitch = (nextSceneId: SceneId) => {
    if (nextSceneId === sceneConfig.id) return
    sfxService.playUiTap()
    audioService.stopSpeaking()
    setSpeakingChunkId(null)
    onSelectScene(nextSceneId)
  }

  return (
    <main className="relative z-10 flex h-full flex-col justify-between overflow-hidden px-4 pt-3.5 pb-4">
      {/* Full-screen Neo-Noir Scene Backdrop + Dark Readability Gradient */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <img
          src={sceneConfig.visuals.backgroundUrl}
          alt=""
          className="h-full w-full object-cover object-center opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0A0A0F]/85 via-[#0A0A0F]/72 to-[#0A0A0F]/96" />
      </div>

      {/* Top Header: Quick Scene Switcher + Discreet Utilities (?, Mute SFX, API Key) */}
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <div
            role="group"
            aria-label="Choisir la scène"
            className="flex min-w-0 items-center rounded-lg border border-white/[0.08] bg-white/[0.04] p-0.5 font-mono text-[9.5px]"
          >
            {SCENE_TABS.map((tab) => {
              const isActive = sceneConfig.id === tab.id
              return (
                <button
                  key={tab.id}
                  id={`btn-select-${tab.id}`}
                  type="button"
                  onClick={() => handleSceneSwitch(tab.id)}
                  aria-pressed={isActive}
                  className={`rounded-md px-1.5 py-1 tracking-wide uppercase transition-colors ${
                    isActive
                      ? 'bg-white/15 font-semibold text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              id="btn-open-onboarding"
              type="button"
              onClick={() => {
                sfxService.playUiTap()
                onOpenOnboarding()
              }}
              aria-label="Guide rapide"
              title="Guide rapide"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-200"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>

            <button
              id="btn-toggle-sfx-mute"
              type="button"
              onClick={onToggleSfxMute}
              aria-pressed={sfxMuted}
              aria-label={sfxMuted ? 'Activer les effets sonores' : 'Couper les effets sonores'}
              title={sfxMuted ? 'SFX coupés' : 'SFX actifs'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                sfxMuted
                  ? 'border-white/[0.06] bg-white/[0.02] text-slate-500 hover:text-slate-300'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200'
              }`}
            >
              {sfxMuted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              id="btn-open-api-modal"
              type="button"
              onClick={() => {
                sfxService.playUiTap()
                onOpenApiModal()
              }}
              aria-label={hasApiKey ? 'Clés API configurées' : 'Configurer les clés API'}
              title={hasApiKey ? 'Clés API actives' : 'Clé API Gemini requise'}
              className="relative flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-200"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span
                className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                  hasApiKey ? 'bg-sky-400' : 'bg-amber-400'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold tracking-widest text-slate-200">
            {sceneConfig.timeCode}
          </span>
          <span className="text-slate-600">/</span>
          <span className="truncate font-mono text-[10.5px] tracking-[0.16em] text-slate-400 uppercase">
            {sceneConfig.location}
          </span>
        </div>
      </header>

      {/* Scrollable Center: Narrative Brief + Optional Reinjected Scars + 5 Munitions Cards */}
      <div className="noir-scroll my-2 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        <section aria-labelledby="planque-scene-heading">
          <div className="flex items-center justify-between gap-2">
            <h1
              id="planque-scene-heading"
              className="text-lg font-bold tracking-tight text-slate-50"
            >
              {sceneConfig.title}
            </h1>

            {/* Clickable Carnet de Cicatrices badge */}
            <button
              id="btn-open-cicatrices"
              type="button"
              onClick={onOpenCicatrices}
              aria-label="Ouvrir le Carnet de Cicatrices"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] tracking-wider uppercase transition-colors ${
                savedScarsCount > 0
                  ? 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200'
              }`}
            >
              <BookOpen className="h-3 w-3" />
              <span>
                {savedScarsCount} {savedScarsCount > 1 ? 'cicatrices' : 'cicatrice'}
              </span>
            </button>
          </div>

          {/* 3-line max narrative brief */}
          <p className="mt-1 line-clamp-3 text-[12.5px] leading-snug text-slate-300/90">
            {sceneConfig.briefLines.join(' ')}
          </p>

          {/* Subtle roguelike indicator when Scene 1 Scars are reinjected into Scene 2A / 2B */}
          {isBranchScene && reinjectedScars.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.07] px-2.5 py-1.5">
              <span className="font-mono text-[9.5px] font-semibold tracking-wider text-amber-300 uppercase">
                Cicatrices réinjectées · Scène 1
              </span>
              <p className="mt-0.5 truncate text-[11px] text-amber-100/90">
                {reinjectedScars.map((s) => s.native_upgrade_de).join(' · ')}
              </p>
            </div>
          )}
        </section>

        {/* 5 Munitions (Chunks A1) — Tap to listen in de-DE */}
        <section aria-label="Munitions tactiques A1" className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-medium tracking-[0.16em] text-slate-400 uppercase">
              La Planque · 5 Munitions A1
            </span>
            <span className="font-mono text-[10px] text-slate-500">Toucher pour écouter</span>
          </div>

          <div className="space-y-1.5">
            {sceneConfig.munitions.map((item, idx) => {
              const isSpeaking = speakingChunkId === item.id
              return (
                <button
                  key={item.id}
                  id={`munition-card-${item.id}`}
                  type="button"
                  onClick={() => handlePlayChunk(item.id, item.chunkDe)}
                  aria-label={`Écouter en allemand : ${item.chunkDe}`}
                  className={`noir-glass group w-full rounded-xl px-3 py-2 text-left transition-all duration-150 active:scale-[0.99] ${
                    isSpeaking
                      ? 'bg-white/[0.09] ring-1 ring-sky-400/45'
                      : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9.5px] font-medium tracking-wider text-sky-300/85 uppercase">
                      [{item.tacticalTagFr}]
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Volume2
                        className={`h-3 w-3 transition-colors ${
                          isSpeaking
                            ? 'animate-pulse text-sky-300'
                            : 'text-slate-600 group-hover:text-slate-400'
                        }`}
                      />
                      <span className="font-mono text-[10px] text-slate-600">0{idx + 1}</span>
                    </span>
                  </div>
                  <p className="mt-0.5 text-[13.5px] leading-tight font-semibold tracking-tight text-slate-100">
                    {item.chunkDe}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-tight text-slate-400">
                    {item.meaningFr}
                  </p>
                </button>
              )
            })}
          </div>
        </section>
      </div>

      {/* Bottom Controls: Mode Switch [ Vocal | Furtif (Métro) ] + CTA */}
      <footer className="space-y-2.5 pt-0.5">
        <div>
          <div
            role="group"
            aria-label="Mode d'infiltration"
            className="noir-glass grid grid-cols-2 rounded-xl p-1"
          >
            <button
              id="switch-mode-vocal"
              type="button"
              onClick={() => onChangePlayMode('vocal')}
              aria-pressed={playMode === 'vocal'}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-all ${
                playMode === 'vocal'
                  ? 'bg-white/12 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              <span>Vocal</span>
            </button>
            <button
              id="switch-mode-stealth"
              type="button"
              onClick={() => onChangePlayMode('stealth')}
              aria-pressed={playMode === 'stealth'}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-all ${
                playMode === 'stealth'
                  ? 'bg-white/12 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <TrainFront className="h-3.5 w-3.5" />
              <span>Furtif (Métro)</span>
            </button>
          </div>

          {playMode === 'vocal' && !isVoiceSupported && (
            <p className="mt-1.5 text-center font-mono text-[10.5px] text-amber-300/85">
              Micro vocal non supporté sur ce navigateur · Privilégiez Furtif
            </p>
          )}
        </div>

        <button
          id="btn-enter-arena"
          type="button"
          onClick={handleEnterClick}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-slate-100 py-3.5 text-sm font-bold tracking-wide text-slate-950 transition-all hover:bg-white active:scale-[0.99]"
        >
          <span>{sceneConfig.ctaLabel}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </footer>
    </main>
  )
}
