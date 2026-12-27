import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AmbientHalo } from './components/AmbientHalo'
import { ApiKeyModal } from './components/ApiKeyModal'
import { AreneScreen } from './components/AreneScreen'
import { AutopsieScreen } from './components/AutopsieScreen'
import { CicatricesModal } from './components/CicatricesModal'
import { OnboardingModal } from './components/OnboardingModal'
import { PlanqueScreen } from './components/PlanqueScreen'
import { SceneTransition } from './components/SceneTransition'
import { getSceneConfig, pickOpeningTurn } from './data/scenarios'
import { audioService, type VoicePersona } from './services/audioService'
import { GeminiServiceError, generateNpcTurn } from './services/geminiService'
import { sfxService } from './services/sfxService'
import {
  getMasteredScarsCount,
  getOnboardingSeen,
  getStoredAct1Branch,
  getStoredApiKey,
  getStoredElevenLabsKey,
  getStoredPlayMode,
  getStoredScars,
  removeStoredScar,
  saveRunScars,
  setOnboardingSeen,
  setStoredAct1Branch,
  setStoredApiKey,
  setStoredElevenLabsKey,
  setStoredPlayMode,
} from './services/storageService'
import type {
  Act1JourneyState,
  DefeatReason,
  DialogueTurnRecord,
  LLMTurnResponse,
  PlayMode,
  SceneId,
  ScreenId,
  StoredScar,
} from './types/game'

export default function App() {
  // Persistent settings & memory
  const [apiKey, setApiKey] = useState<string>(() => getStoredApiKey())
  const [elevenLabsKey, setElevenLabsKey] = useState<string>(() => getStoredElevenLabsKey())
  const [playMode, setPlayMode] = useState<PlayMode>(() => getStoredPlayMode())
  const [storedScars, setStoredScars] = useState<StoredScar[]>(() => getStoredScars())
  const [masteredScarsCount, setMasteredScarsCount] = useState<number>(() =>
    getMasteredScarsCount(),
  )
  const [act1Journey, setAct1Journey] = useState<Act1JourneyState>(() => ({
    branchVisited: getStoredAct1Branch(),
    scene1Outcome: null,
    branchOutcome: null,
    scene3Outcome: null,
  }))

  // Active scenario (Scene 1: Gleis 7 -> Scene 2A/2B -> Scene 3: Café Mitte)
  const [activeSceneId, setActiveSceneId] = useState<SceneId>('scene_1_gleis_7')
  const activeScene = useMemo(() => getSceneConfig(activeSceneId), [activeSceneId])

  // Sync ElevenLabs key with audioService
  useEffect(() => {
    audioService.setElevenLabsApiKey(elevenLabsKey)
  }, [elevenLabsKey])

  // API Key, Onboarding & Carnet de Cicatrices modal state
  const [isApiModalOpen, setIsApiModalOpen] = useState(false)
  const [isCicatricesModalOpen, setIsCicatricesModalOpen] = useState(false)
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(() => !getOnboardingSeen())
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => sfxService.isMuted())
  const [apiModalPrompt, setApiModalPrompt] = useState<string | null>(null)
  const [pendingArenaEntry, setPendingArenaEntry] = useState(false)

  // Screen & run state machine
  const [screen, setScreen] = useState<ScreenId>('planque')
  const [remainingMs, setRemainingMs] = useState<number>(activeScene.durationMs)
  const [suspicion, setSuspicion] = useState<number>(activeScene.initialSuspicion)
  const [suspicionSpikeKey, setSuspicionSpikeKey] = useState<number>(0)
  const [bulletTimeCharges, setBulletTimeCharges] = useState<number>(
    activeScene.initialBulletTimeCharges,
  )
  const [bulletTimeUsedThisTurn, setBulletTimeUsedThisTurn] = useState(false)
  const [isBulletTimeActive, setIsBulletTimeActive] = useState(false)

  // Audio playback state (synchronized with soundwave & 5s post-audio ephemeral text)
  const [isNpcSpeaking, setIsNpcSpeaking] = useState(false)

  // Turn & conversation state
  const [currentTurn, setCurrentTurn] = useState<LLMTurnResponse>(() =>
    pickOpeningTurn('scene_1_gleis_7'),
  )
  const [dialogueAgeMs, setDialogueAgeMs] = useState(0)
  const [history, setHistory] = useState<DialogueTurnRecord[]>([])
  const [turnNumber, setTurnNumber] = useState(1)
  const [runScars, setRunScars] = useState<StoredScar[]>([])

  // Async & terminal transitions
  const [isLoading, setIsLoading] = useState(false)
  const [isClosingBeat, setIsClosingBeat] = useState(false)
  const [transitionScene, setTransitionScene] = useState<{ id: SceneId; key: number } | null>(null)
  const [apiError, setApiError] = useState<{ message: string; isAuthError: boolean } | null>(null)
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<'victory' | 'defeat'>('defeat')
  const [defeatReason, setDefeatReason] = useState<DefeatReason>(null)

  // Refs for accurate frame-delta chrono & clean timeouts
  const isBulletTimeRef = useRef(isBulletTimeActive)
  const isNpcSpeakingRef = useRef(isNpcSpeaking)
  const isChronoPausedRef = useRef(false)
  const runScarsRef = useRef<StoredScar[]>(runScars)
  const closingTimeoutRef = useRef<number | null>(null)
  const scarSfxTimeoutRef = useRef<number | null>(null)

  const triggerSceneTransition = useCallback((sceneId: SceneId) => {
    setTransitionScene({ id: sceneId, key: Date.now() })
  }, [])

  const handleCompleteTransition = useCallback(() => {
    setTransitionScene(null)
  }, [])

  useEffect(() => {
    isBulletTimeRef.current = isBulletTimeActive
    audioService.setBulletTimeFilter(isBulletTimeActive)
  }, [isBulletTimeActive])

  useEffect(() => {
    isNpcSpeakingRef.current = isNpcSpeaking
  }, [isNpcSpeaking])

  useEffect(() => {
    isChronoPausedRef.current =
      screen !== 'arene' ||
      isLoading ||
      apiError !== null ||
      isClosingBeat ||
      isApiModalOpen ||
      transitionScene !== null
  }, [screen, isLoading, apiError, isClosingBeat, isApiModalOpen, transitionScene])

  useEffect(() => {
    runScarsRef.current = runScars
  }, [runScars])

  useEffect(() => {
    return () => {
      if (closingTimeoutRef.current !== null) {
        window.clearTimeout(closingTimeoutRef.current)
      }
      if (scarSfxTimeoutRef.current !== null) {
        window.clearTimeout(scarSfxTimeoutRef.current)
      }
      audioService.stopAll()
      sfxService.stopAllActive()
    }
  }, [])

  const speakNpcLine = useCallback(
    (dialogueDe: string, voicePersona: VoicePersona, immediate = false) => {
      setDialogueAgeMs(0)
      setIsNpcSpeaking(true)
      audioService.speakGerman(dialogueDe, {
        rate: 0.9,
        voicePersona,
        immediate,
        onStart: () => {
          setIsNpcSpeaking(true)
          setDialogueAgeMs(0)
        },
        onEnd: () => {
          setIsNpcSpeaking(false)
          setDialogueAgeMs(0)
        },
      })
    },
    [],
  )

  const finalizeRun = useCallback(
    (finalOutcome: 'victory' | 'defeat', reason: DefeatReason, scarsToSave: StoredScar[]) => {
      if (scarSfxTimeoutRef.current !== null) {
        window.clearTimeout(scarSfxTimeoutRef.current)
        scarSfxTimeoutRef.current = null
      }
      audioService.stopAll()
      setIsNpcSpeaking(false)
      setIsBulletTimeActive(false)
      setIsClosingBeat(false)
      const critical = scarsToSave.slice(0, 2)
      const updatedAll = saveRunScars(critical)
      setStoredScars(updatedAll)
      setOutcome(finalOutcome)
      setDefeatReason(reason)
      setAct1Journey((prev) => {
        if (activeSceneId === 'scene_1_gleis_7') {
          return { ...prev, scene1Outcome: finalOutcome }
        }
        if (activeSceneId === 'scene_2a_ice' || activeSceneId === 'scene_2b_hotel') {
          setStoredAct1Branch(activeSceneId)
          return { ...prev, branchVisited: activeSceneId, branchOutcome: finalOutcome }
        }
        return { ...prev, scene3Outcome: finalOutcome }
      })
      setScreen('autopsie')
    },
    [activeSceneId],
  )

  const launchSceneRun = useCallback(
    (sceneId: SceneId = activeSceneId) => {
      if (closingTimeoutRef.current !== null) {
        window.clearTimeout(closingTimeoutRef.current)
        closingTimeoutRef.current = null
      }
      if (scarSfxTimeoutRef.current !== null) {
        window.clearTimeout(scarSfxTimeoutRef.current)
        scarSfxTimeoutRef.current = null
      }

      if (sceneId === 'scene_2a_ice' || sceneId === 'scene_2b_hotel') {
        setStoredAct1Branch(sceneId)
        setAct1Journey((prev) => ({ ...prev, branchVisited: sceneId }))
      }

      const scene = getSceneConfig(sceneId)
      const opening = pickOpeningTurn(sceneId)

      // Unlock Web Audio API (ambience + SFX) & TTS synchronously inside the user's click gesture
      sfxService.unlock()
      audioService.startStationAmbience()
      audioService.setBulletTimeFilter(false)
      speakNpcLine(opening.dialogue_de, scene.voicePersona, true)

      setActiveSceneId(sceneId)
      setRemainingMs(scene.durationMs)
      setSuspicion(scene.initialSuspicion)
      setSuspicionSpikeKey(0)
      setBulletTimeCharges(scene.initialBulletTimeCharges)
      setBulletTimeUsedThisTurn(false)
      setIsBulletTimeActive(false)
      setCurrentTurn(opening)
      setDialogueAgeMs(0)
      setHistory([
        {
          role: 'model',
          text: opening.dialogue_de,
          rawResponse: opening,
        },
      ])
      setTurnNumber(1)
      setRunScars([])
      setIsLoading(false)
      setIsClosingBeat(false)
      setApiError(null)
      setLastFailedInput(null)
      setDefeatReason(null)
      setScreen('arene')
      triggerSceneTransition(sceneId)
    },
    [activeSceneId, speakNpcLine, triggerSceneTransition],
  )

  // High-precision countdown & post-audio ephemeral text age loop (slows to 10% during Bullet-Time)
  useEffect(() => {
    if (screen !== 'arene' || isLoading || apiError !== null || isClosingBeat || isApiModalOpen) {
      return
    }

    let lastTick = performance.now()

    const intervalId = window.setInterval(() => {
      if (isChronoPausedRef.current) {
        lastTick = performance.now()
        return
      }

      const now = performance.now()
      const dt = Math.min(250, Math.max(0, now - lastTick))
      lastTick = now

      const bulletActive = isBulletTimeRef.current
      const timeFactor = bulletActive ? activeScene.bulletTimeSlowFactor : 1

      // Keep ephemeral text at 100% visibility while NPC is speaking or in Bullet-Time;
      // only start the 5-second fade countdown AFTER audio playback finishes.
      setDialogueAgeMs((prevAge) =>
        bulletActive || isNpcSpeakingRef.current ? 0 : prevAge + dt,
      )

      setRemainingMs((prevRemaining) => {
        const next = prevRemaining - dt * timeFactor
        if (next <= 0) {
          window.clearInterval(intervalId)
          finalizeRun('defeat', 'timeout', runScarsRef.current)
          return 0
        }
        return next
      })
    }, 50)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [
    screen,
    isLoading,
    apiError,
    isClosingBeat,
    isApiModalOpen,
    activeScene.bulletTimeSlowFactor,
    finalizeRun,
  ])

  const handleChangePlayMode = useCallback((mode: PlayMode) => {
    setPlayMode(mode)
    setStoredPlayMode(mode)
  }, [])

  const handleEnterArenaRequest = useCallback(() => {
    if (!apiKey.trim()) {
      setPendingArenaEntry(true)
      setApiModalPrompt(
        `Renseignez votre clé API Gemini pour lancer la simulation (${activeScene.title}).`,
      )
      setIsApiModalOpen(true)
      return
    }
    launchSceneRun(activeSceneId)
  }, [apiKey, activeScene.title, activeSceneId, launchSceneRun])

  const handleSaveApiKeys = useCallback(
    ({ geminiKey, elevenLabsKey: newElevenKey }: { geminiKey: string; elevenLabsKey: string }) => {
      setApiKey(geminiKey)
      setStoredApiKey(geminiKey)
      setElevenLabsKey(newElevenKey)
      setStoredElevenLabsKey(newElevenKey)
      audioService.setElevenLabsApiKey(newElevenKey)

      setIsApiModalOpen(false)
      setApiModalPrompt(null)

      if (geminiKey && pendingArenaEntry) {
        setPendingArenaEntry(false)
        launchSceneRun(activeSceneId)
        return
      }
      setPendingArenaEntry(false)

      if (geminiKey && apiError?.isAuthError) {
        setApiError(null)
      }
    },
    [pendingArenaEntry, activeSceneId, launchSceneRun, apiError],
  )

  const handleStartBulletTime = useCallback(() => {
    if (isClosingBeat || isLoading || apiError !== null) return
    // Strictly locked once all 3 Sang-froid charges are depleted
    if (bulletTimeCharges <= 0) return
    if (!bulletTimeUsedThisTurn) {
      setBulletTimeCharges((prev) => Math.max(0, prev - 1))
      setBulletTimeUsedThisTurn(true)
    }
    setIsBulletTimeActive(true)
  }, [isClosingBeat, isLoading, apiError, bulletTimeUsedThisTurn, bulletTimeCharges])

  const handleEndBulletTime = useCallback(() => {
    setIsBulletTimeActive(false)
  }, [])

  const submitPlayerTurn = useCallback(
    async (playerText: string) => {
      const cleanInput = playerText.trim()
      if (!cleanInput || isLoading || isClosingBeat) return

      // Freeze countdown immediately before async Gemini request begins
      isChronoPausedRef.current = true
      audioService.stopSpeaking()
      setIsNpcSpeaking(false)
      setIsBulletTimeActive(false)
      setIsLoading(true)
      setApiError(null)
      setLastFailedInput(cleanInput)

      try {
        const response = await generateNpcTurn({
          apiKey,
          sceneId: activeSceneId,
          previousBranch: act1Journey.branchVisited,
          history,
          playerInput: cleanInput,
          currentSuspicion: suspicion,
          remainingSeconds: remainingMs / 1000,
          turnNumber,
        })

        setLastFailedInput(null)
        setCurrentTurn(response)
        setDialogueAgeMs(0)
        setBulletTimeUsedThisTurn(false)
        setTurnNumber((prev) => prev + 1)
        setHistory((prev) => [
          ...prev,
          { role: 'user', text: cleanInput },
          { role: 'model', text: response.dialogue_de, rawResponse: response },
        ])

        let updatedRunScars = runScarsRef.current
        let newScarCreated = false
        if (response.scar_detected.triggered && response.scar_detected.native_upgrade_de) {
          const newScar: StoredScar = {
            id: `scar-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sceneId: activeSceneId,
            createdAt: Date.now(),
            player_attempt: response.scar_detected.player_attempt || cleanInput,
            native_upgrade_de: response.scar_detected.native_upgrade_de,
            context_fr: response.scar_detected.context_fr,
          }
          const alreadyHasUpgrade = updatedRunScars.some(
            (s) =>
              s.native_upgrade_de.toLowerCase() === newScar.native_upgrade_de.toLowerCase(),
          )
          if (!alreadyHasUpgrade) {
            updatedRunScars = [...updatedRunScars, newScar].slice(-2)
            setRunScars(updatedRunScars)
            newScarCreated = true
          }
        }

        const nextSuspicion = Math.max(0, Math.min(100, suspicion + response.suspicion_delta))
        if (response.suspicion_delta > 0) {
          setSuspicionSpikeKey((prev) => prev + 1)
        }

        // Play tense scar cue (spaced by 320ms if it immediately follows playTensionHit)
        if (newScarCreated) {
          if (scarSfxTimeoutRef.current !== null) {
            window.clearTimeout(scarSfxTimeoutRef.current)
          }
          if (response.suspicion_delta > 0) {
            scarSfxTimeoutRef.current = window.setTimeout(() => {
              scarSfxTimeoutRef.current = null
              sfxService.playDefeat()
            }, 320)
          } else {
            sfxService.playDefeat()
          }
        }

        // Speak NPC's new line automatically in de-DE with scene persona
        speakNpcLine(response.dialogue_de, activeScene.voicePersona, false)

        if (response.scene_status === 'victory' && nextSuspicion < 100) {
          setSuspicion(nextSuspicion)
          setIsClosingBeat(true)
          closingTimeoutRef.current = window.setTimeout(() => {
            finalizeRun('victory', null, updatedRunScars)
          }, 2200)
          return
        }

        if (nextSuspicion >= 100 || response.scene_status === 'defeat') {
          const terminalSuspicion = nextSuspicion >= 100 ? 100 : Math.max(nextSuspicion, 88)
          const reason: DefeatReason = nextSuspicion >= 100 ? 'suspicion' : 'npc'
          setSuspicion(terminalSuspicion)
          setIsClosingBeat(true)
          closingTimeoutRef.current = window.setTimeout(() => {
            finalizeRun('defeat', reason, updatedRunScars)
          }, 2200)
          return
        }

        setSuspicion(nextSuspicion)
      } catch (err) {
        if (err instanceof GeminiServiceError) {
          setApiError({ message: err.message, isAuthError: err.isAuthError })
        } else {
          setApiError({
            message: 'Erreur inattendue lors de la communication avec Gemini.',
            isAuthError: false,
          })
        }
      } finally {
        setIsLoading(false)
      }
    },
    [
      apiKey,
      activeSceneId,
      activeScene.voicePersona,
      act1Journey.branchVisited,
      history,
      isClosingBeat,
      isLoading,
      remainingMs,
      suspicion,
      turnNumber,
      finalizeRun,
      speakNpcLine,
    ],
  )

  const handleRetryLastMessage = useCallback(() => {
    if (lastFailedInput) {
      void submitPlayerTurn(lastFailedInput)
    } else {
      setApiError(null)
    }
  }, [lastFailedInput, submitPlayerTurn])

  const openPlanqueForScene = useCallback((sceneId: SceneId) => {
    if (closingTimeoutRef.current !== null) {
      window.clearTimeout(closingTimeoutRef.current)
      closingTimeoutRef.current = null
    }
    const targetScene = getSceneConfig(sceneId)
    audioService.stopAll()
    setIsNpcSpeaking(false)
    setIsBulletTimeActive(false)
    setIsClosingBeat(false)
    setApiError(null)
    setActiveSceneId(sceneId)
    setSuspicion(targetScene.initialSuspicion)
    setRemainingMs(targetScene.durationMs)
    setScreen('planque')
  }, [])

  const handleRewindToPlanque = useCallback(() => {
    openPlanqueForScene(activeSceneId)
  }, [activeSceneId, openPlanqueForScene])

  const handleBranchToScene2A = useCallback(() => {
    openPlanqueForScene('scene_2a_ice')
    triggerSceneTransition('scene_2a_ice')
  }, [openPlanqueForScene, triggerSceneTransition])

  const handleBranchToScene2B = useCallback(() => {
    openPlanqueForScene('scene_2b_hotel')
    triggerSceneTransition('scene_2b_hotel')
  }, [openPlanqueForScene, triggerSceneTransition])

  const handleBranchToScene3 = useCallback(() => {
    openPlanqueForScene('scene_3_cafe')
    triggerSceneTransition('scene_3_cafe')
  }, [openPlanqueForScene, triggerSceneTransition])

  const handleRestartAct1 = useCallback(() => {
    setAct1Journey({
      branchVisited: null,
      scene1Outcome: null,
      branchOutcome: null,
      scene3Outcome: null,
    })
    openPlanqueForScene('scene_1_gleis_7')
    triggerSceneTransition('scene_1_gleis_7')
  }, [openPlanqueForScene, triggerSceneTransition])

  const handleMarkScarMastered = useCallback((scarId: string) => {
    const updated = removeStoredScar(scarId)
    setStoredScars(updated)
    setMasteredScarsCount(getMasteredScarsCount())
  }, [])

  const handleToggleSfxMute = useCallback(() => {
    const next = !sfxMuted
    setSfxMuted(next)
    sfxService.setMuted(next)
    if (!next) {
      sfxService.unlock()
      sfxService.playUiTap()
    }
  }, [sfxMuted])

  const handleFinishOnboarding = useCallback(() => {
    setOnboardingSeen(true)
    setIsOnboardingOpen(false)
  }, [])

  // Latest scars from Scene 1 to display when preparing Scene 2A / 2B / 3
  const reinjectedScars = useMemo(() => {
    const scene1Scars = storedScars.filter((s) => s.sceneId === 'scene_1_gleis_7')
    return (scene1Scars.length > 0 ? scene1Scars : storedScars).slice(0, 2)
  }, [storedScars])

  // Ambient suspicion level for background halo across screens
  const ambientSuspicion =
    screen === 'planque'
      ? activeSceneId === 'scene_2b_hotel'
        ? 45
        : activeSceneId === 'scene_3_cafe'
          ? 48
          : activeSceneId === 'scene_2a_ice'
            ? 32
            : 25
      : screen === 'autopsie'
        ? outcome === 'victory'
          ? 18
          : 82
        : suspicion

  return (
    <div className="flex min-h-[100dvh] w-full items-center justify-center bg-[#050508] sm:p-2.5">
      {/* 9:16 Neo-Noir Mobile Frame (max-width 430px centered on desktop, native fullscreen on mobile) */}
      <div className="relative flex h-[100dvh] w-full max-w-[430px] flex-col overflow-hidden bg-[#0A0A0F] sm:h-[min(96dvh,880px)] sm:rounded-[28px] sm:border sm:border-white/[0.08] sm:shadow-[0_32px_90px_rgba(0,0,0,0.9)]">
        <AmbientHalo suspicion={ambientSuspicion} isBulletTime={isBulletTimeActive} />

        {screen === 'planque' && (
          <PlanqueScreen
            sceneConfig={activeScene}
            hasApiKey={Boolean(apiKey.trim())}
            playMode={playMode}
            sfxMuted={sfxMuted}
            savedScarsCount={storedScars.length}
            reinjectedScars={reinjectedScars}
            onChangePlayMode={(mode) => {
              sfxService.playUiTap()
              handleChangePlayMode(mode)
            }}
            onToggleSfxMute={handleToggleSfxMute}
            onOpenApiModal={() => {
              setPendingArenaEntry(false)
              setApiModalPrompt(null)
              setIsApiModalOpen(true)
            }}
            onOpenOnboarding={() => setIsOnboardingOpen(true)}
            onOpenCicatrices={() => {
              sfxService.playUiTap()
              setIsCicatricesModalOpen(true)
            }}
            onEnterArena={handleEnterArenaRequest}
            onSelectScene={openPlanqueForScene}
          />
        )}

        {screen === 'arene' && (
          <AreneScreen
            npcName={activeScene.npcName}
            sceneVisuals={activeScene.visuals}
            remainingMs={remainingMs}
            suspicion={suspicion}
            suspicionSpikeKey={suspicionSpikeKey}
            playMode={playMode}
            currentTurn={currentTurn}
            dialogueAgeMs={dialogueAgeMs}
            isNpcSpeaking={isNpcSpeaking}
            bulletTimeCharges={bulletTimeCharges}
            isBulletTimeActive={isBulletTimeActive}
            isLoading={isLoading}
            isClosingBeat={isClosingBeat}
            apiError={apiError}
            onSendMessage={(text) => void submitPlayerTurn(text)}
            onReplayDialogue={() =>
              speakNpcLine(currentTurn.dialogue_de, activeScene.voicePersona, true)
            }
            onStartBulletTime={handleStartBulletTime}
            onEndBulletTime={handleEndBulletTime}
            onSwitchToStealth={() => handleChangePlayMode('stealth')}
            onOpenApiModal={() => {
              setPendingArenaEntry(false)
              setApiModalPrompt('Vérifiez ou mettez à jour votre clé API Gemini.')
              setIsApiModalOpen(true)
            }}
            onRetryLastMessage={handleRetryLastMessage}
          />
        )}

        {screen === 'autopsie' && (
          <AutopsieScreen
            sceneConfig={activeScene}
            outcome={outcome}
            defeatReason={defeatReason}
            finalTurn={currentTurn}
            criticalScars={runScars.slice(0, 2)}
            totalStoredScars={storedScars.length}
            masteredScarsCount={masteredScarsCount}
            act1Journey={act1Journey}
            onRewind={handleRewindToPlanque}
            onBranchToScene2A={handleBranchToScene2A}
            onBranchToScene2B={handleBranchToScene2B}
            onBranchToScene3={handleBranchToScene3}
            onRestartAct1={handleRestartAct1}
            onOpenCicatrices={() => setIsCicatricesModalOpen(true)}
          />
        )}

        <ApiKeyModal
          isOpen={isApiModalOpen}
          initialApiKey={apiKey}
          initialElevenLabsKey={elevenLabsKey}
          promptMessage={apiModalPrompt}
          onSave={handleSaveApiKeys}
          onClose={() => {
            setIsApiModalOpen(false)
            setApiModalPrompt(null)
            setPendingArenaEntry(false)
          }}
        />

        <CicatricesModal
          isOpen={isCicatricesModalOpen}
          scars={storedScars}
          onMarkMastered={handleMarkScarMastered}
          onClose={() => setIsCicatricesModalOpen(false)}
        />

        <OnboardingModal isOpen={isOnboardingOpen} onFinish={handleFinishOnboarding} />

        {transitionScene && (
          <SceneTransition
            key={transitionScene.key}
            scene={getSceneConfig(transitionScene.id)}
            onComplete={handleCompleteTransition}
          />
        )}
      </div>
    </div>
  )
}
