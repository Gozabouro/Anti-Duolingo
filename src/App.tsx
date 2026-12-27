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
import {
  GeminiServiceError,
  generateNpcTurn,
  selectReinjectedScars,
} from './services/geminiService'
import { sfxService } from './services/sfxService'
import {
  getMasteredScarsCount,
  getOnboardingSeen,
  getStoredAct1BranchResult,
  getStoredApiKey,
  getStoredElevenLabsKey,
  getStoredPlayMode,
  getStoredScars,
  removeStoredScar,
  setOnboardingSeen,
  setStoredAct1BranchResult,
  setStoredApiKey,
  setStoredElevenLabsKey,
  setStoredPlayMode,
  updateStoredScarsAtomic,
} from './services/storageService'
import type {
  Act1JourneyState,
  DialogueTurnRecord,
  LLMTurnResponse,
  PlayMode,
  RunEndReason,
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
    branchResult: getStoredAct1BranchResult(),
    scene1Outcome: null,
    scene3Outcome: null,
    playedScenes: [],
  }))

  // Active scenario (Scene 1: Gleis 7 -> Scene 2A/2B -> Scene 3: Café Mitte)
  const [activeSceneId, setActiveSceneId] = useState<SceneId>('scene_1_gleis_7')
  const activeScene = useMemo(() => getSceneConfig(activeSceneId), [activeSceneId])

  // Sync ElevenLabs key with audioService
  useEffect(() => {
    audioService.setElevenLabsApiKey(elevenLabsKey)
  }, [elevenLabsKey])

  // Modals & settings state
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

  // Audio playback state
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
  const [endReason, setEndReason] = useState<RunEndReason>('timeout')

  // Session isolation, monotonic chrono & cleanup refs
  const runIdRef = useRef(0)
  const turnIdRef = useRef(0)
  const finalizedRunIdRef = useRef<number | null>(null)
  const remainingMsRef = useRef(activeScene.durationMs)
  const geminiAbortRef = useRef<AbortController | null>(null)
  const pendingOpeningSpeechRef = useRef<{
    runId: number
    text: string
    persona: VoicePersona
  } | null>(null)

  const isBulletTimeRef = useRef(isBulletTimeActive)
  const isNpcSpeakingRef = useRef(isNpcSpeaking)
  const isChronoPausedRef = useRef(false)
  const runScarsRef = useRef<StoredScar[]>(runScars)
  const storedScarsRef = useRef<StoredScar[]>(storedScars)
  const closingTimeoutRef = useRef<number | null>(null)
  const scarSfxTimeoutRef = useRef<number | null>(null)

  const triggerSceneTransition = useCallback((sceneId: SceneId) => {
    setTransitionScene({ id: sceneId, key: Date.now() })
  }, [])

  const speakNpcLine = useCallback(
    (
      dialogueDe: string,
      voicePersona: VoicePersona,
      immediate = false,
      onFinished?: () => void,
    ) => {
      if (audioService.getMicState() !== 'idle') {
        setIsNpcSpeaking(false)
        onFinished?.()
        return
      }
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
          onFinished?.()
        },
      })
    },
    [],
  )

  const handleCompleteTransition = useCallback(() => {
    setTransitionScene(null)
    const pending = pendingOpeningSpeechRef.current
    if (pending && pending.runId === runIdRef.current) {
      pendingOpeningSpeechRef.current = null
      speakNpcLine(pending.text, pending.persona, true)
    }
  }, [speakNpcLine])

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
    storedScarsRef.current = storedScars
  }, [storedScars])

  useEffect(() => {
    return () => {
      runIdRef.current += 1
      if (geminiAbortRef.current) {
        geminiAbortRef.current.abort()
        geminiAbortRef.current = null
      }
      if (closingTimeoutRef.current !== null) {
        window.clearTimeout(closingTimeoutRef.current)
      }
      if (scarSfxTimeoutRef.current !== null) {
        window.clearTimeout(scarSfxTimeoutRef.current)
      }
      pendingOpeningSpeechRef.current = null
      audioService.stopAllMedia()
    }
  }, [])

  const finalizeRun = useCallback(
    (expectedRunId: number, finalOutcome: 'victory' | 'defeat', reason: RunEndReason) => {
      // Synchronous lock: never finalize a stale run or finalize the same run twice
      if (expectedRunId !== runIdRef.current || finalizedRunIdRef.current === expectedRunId) {
        return
      }
      finalizedRunIdRef.current = expectedRunId
      pendingOpeningSpeechRef.current = null

      if (geminiAbortRef.current) {
        geminiAbortRef.current.abort()
        geminiAbortRef.current = null
      }
      if (closingTimeoutRef.current !== null) {
        window.clearTimeout(closingTimeoutRef.current)
        closingTimeoutRef.current = null
      }
      if (scarSfxTimeoutRef.current !== null) {
        window.clearTimeout(scarSfxTimeoutRef.current)
        scarSfxTimeoutRef.current = null
      }

      audioService.stopAllMedia()
      setIsNpcSpeaking(false)
      setIsBulletTimeActive(false)
      setIsClosingBeat(false)

      // Persist Act 1 branch result OUTSIDE React's state updater (no side effects inside setState)
      const branchResultForPersist =
        activeSceneId === 'scene_2a_ice' || activeSceneId === 'scene_2b_hotel'
          ? { sceneId: activeSceneId, outcome: finalOutcome }
          : null
      if (branchResultForPersist) {
        setStoredAct1BranchResult(branchResultForPersist)
      }

      setOutcome(finalOutcome)
      setEndReason(reason)

      setAct1Journey((prev) => {
        const nextPlayed = prev.playedScenes.includes(activeSceneId)
          ? prev.playedScenes
          : [...prev.playedScenes, activeSceneId]

        if (activeSceneId === 'scene_1_gleis_7') {
          return { ...prev, scene1Outcome: finalOutcome, playedScenes: nextPlayed }
        }
        if (branchResultForPersist) {
          return { ...prev, branchResult: branchResultForPersist, playedScenes: nextPlayed }
        }
        return { ...prev, scene3Outcome: finalOutcome, playedScenes: nextPlayed }
      })

      setScreen('autopsie')
    },
    [activeSceneId],
  )

  const launchSceneRun = useCallback(
    (sceneId: SceneId = activeSceneId) => {
      const nextRunId = ++runIdRef.current
      turnIdRef.current += 1
      finalizedRunIdRef.current = null

      if (geminiAbortRef.current) {
        geminiAbortRef.current.abort()
        geminiAbortRef.current = null
      }
      if (closingTimeoutRef.current !== null) {
        window.clearTimeout(closingTimeoutRef.current)
        closingTimeoutRef.current = null
      }
      if (scarSfxTimeoutRef.current !== null) {
        window.clearTimeout(scarSfxTimeoutRef.current)
        scarSfxTimeoutRef.current = null
      }

      const scene = getSceneConfig(sceneId)
      const opening = pickOpeningTurn(sceneId)

      // Unlock Web Audio API (SFX + ambience) synchronously inside the user's click gesture;
      // defer opening NPC speech until SceneTransition finishes so voice aligns with the reveal.
      audioService.cancelPushToTalk()
      audioService.stopSpeaking()
      sfxService.unlock()
      audioService.startStationAmbience()
      audioService.setBulletTimeFilter(false)
      pendingOpeningSpeechRef.current = {
        runId: nextRunId,
        text: opening.dialogue_de,
        persona: scene.voicePersona,
      }

      remainingMsRef.current = scene.durationMs
      setActiveSceneId(sceneId)
      setRemainingMs(scene.durationMs)
      setSuspicion(scene.initialSuspicion)
      setSuspicionSpikeKey(0)
      setBulletTimeCharges(scene.initialBulletTimeCharges)
      setBulletTimeUsedThisTurn(false)
      setIsBulletTimeActive(false)
      setIsNpcSpeaking(false)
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
      setEndReason('timeout')
      setScreen('arene')
      triggerSceneTransition(sceneId)
    },
    [activeSceneId, triggerSceneTransition],
  )

  // Monotonic countdown using performance.now() (uncapped delta, pure state updates)
  useEffect(() => {
    if (
      screen !== 'arene' ||
      isLoading ||
      apiError !== null ||
      isClosingBeat ||
      isApiModalOpen ||
      transitionScene !== null
    ) {
      return
    }

    const activeRunId = runIdRef.current
    let lastTick = performance.now()

    const intervalId = window.setInterval(() => {
      if (isChronoPausedRef.current || activeRunId !== runIdRef.current) {
        lastTick = performance.now()
        return
      }

      const now = performance.now()
      const dt = Math.max(0, now - lastTick)
      lastTick = now

      const bulletActive = isBulletTimeRef.current
      const timeFactor = bulletActive ? activeScene.bulletTimeSlowFactor : 1

      setDialogueAgeMs((prevAge) =>
        bulletActive || isNpcSpeakingRef.current ? 0 : prevAge + dt,
      )

      const nextRemaining = Math.max(0, remainingMsRef.current - dt * timeFactor)
      remainingMsRef.current = nextRemaining
      setRemainingMs(nextRemaining)

      if (nextRemaining <= 0) {
        window.clearInterval(intervalId)
        finalizeRun(activeRunId, 'defeat', 'timeout')
      }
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
    transitionScene,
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
    if (isClosingBeat || isLoading || apiError !== null || transitionScene !== null) return
    if (bulletTimeCharges <= 0) return
    if (!bulletTimeUsedThisTurn) {
      setBulletTimeCharges((prev) => Math.max(0, prev - 1))
      setBulletTimeUsedThisTurn(true)
    }
    setIsBulletTimeActive(true)
  }, [
    isClosingBeat,
    isLoading,
    apiError,
    transitionScene,
    bulletTimeUsedThisTurn,
    bulletTimeCharges,
  ])

  const handleEndBulletTime = useCallback(() => {
    setIsBulletTimeActive(false)
  }, [])

  const submitPlayerTurn = useCallback(
    async (playerText: string) => {
      const cleanInput = playerText.trim()
      if (!cleanInput || isLoading || isClosingBeat) return

      const currentRunId = runIdRef.current
      const currentTurnId = ++turnIdRef.current

      if (geminiAbortRef.current) {
        geminiAbortRef.current.abort()
      }
      const abortController = new AbortController()
      geminiAbortRef.current = abortController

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
          previousBranchResult: act1Journey.branchResult,
          history,
          playerInput: cleanInput,
          currentSuspicion: suspicion,
          remainingSeconds: remainingMsRef.current / 1000,
          turnNumber,
          signal: abortController.signal,
        })

        // Ignore stale async response from a previous run or superseded turn
        if (currentRunId !== runIdRef.current || currentTurnId !== turnIdRef.current) {
          return
        }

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
        let createdScar: StoredScar | null = null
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
            createdScar = newScar
          }
        }

        // Atomically apply both scar addition and mastered_scar_ids removals in a single localStorage write
        const masteredIds = response.mastered_scar_ids ?? []
        if (createdScar !== null || masteredIds.length > 0) {
          const atomicResult = updateStoredScarsAtomic({
            addScars: createdScar ? [createdScar] : [],
            removeScarIds: masteredIds,
            currentFallback: storedScarsRef.current,
          })
          if (atomicResult.ok) {
            setStoredScars(atomicResult.scars)
            setMasteredScarsCount(atomicResult.masteredCount)
          }
        }

        const nextSuspicion = Math.max(0, Math.min(100, suspicion + response.suspicion_delta))
        if (response.suspicion_delta > 0) {
          setSuspicionSpikeKey((prev) => prev + 1)
        }

        if (createdScar !== null) {
          if (scarSfxTimeoutRef.current !== null) {
            window.clearTimeout(scarSfxTimeoutRef.current)
          }
          if (response.suspicion_delta > 0) {
            scarSfxTimeoutRef.current = window.setTimeout(() => {
              scarSfxTimeoutRef.current = null
              if (currentRunId === runIdRef.current) {
                sfxService.playDefeat()
              }
            }, 320)
          } else {
            sfxService.playDefeat()
          }
        }

        const isVictoryTerminal = response.scene_status === 'victory' && nextSuspicion < 100
        const isDefeatTerminal =
          !isVictoryTerminal && (nextSuspicion >= 100 || response.scene_status === 'defeat')

        if (isVictoryTerminal || isDefeatTerminal) {
          const terminalOutcome: 'victory' | 'defeat' = isVictoryTerminal ? 'victory' : 'defeat'
          const terminalReason: RunEndReason = isVictoryTerminal
            ? 'victory'
            : nextSuspicion >= 100
              ? 'suspicion_max'
              : 'npc_rejection'
          const terminalSuspicion = isVictoryTerminal
            ? nextSuspicion
            : nextSuspicion >= 100
              ? 100
              : Math.max(nextSuspicion, 88)

          setSuspicion(terminalSuspicion)
          setIsClosingBeat(true)

          // 8-second safety net in case TTS never resolves on a quirky mobile browser
          closingTimeoutRef.current = window.setTimeout(() => {
            finalizeRun(currentRunId, terminalOutcome, terminalReason)
          }, 8000)

          // Let the NPC's closing line finish naturally before transitioning to AutopsieScreen
          speakNpcLine(response.dialogue_de, activeScene.voicePersona, false, () => {
            if (currentRunId !== runIdRef.current) return
            if (closingTimeoutRef.current !== null) {
              window.clearTimeout(closingTimeoutRef.current)
            }
            closingTimeoutRef.current = window.setTimeout(() => {
              finalizeRun(currentRunId, terminalOutcome, terminalReason)
            }, 350)
          })
          return
        }

        speakNpcLine(response.dialogue_de, activeScene.voicePersona, false)
        setSuspicion(nextSuspicion)
      } catch (err) {
        if (currentRunId !== runIdRef.current || currentTurnId !== turnIdRef.current) {
          return
        }
        if (err instanceof GeminiServiceError && err.isAborted) {
          return
        }
        if (err instanceof GeminiServiceError) {
          setApiError({ message: err.message, isAuthError: err.isAuthError })
        } else {
          setApiError({
            message: 'Erreur inattendue lors de la communication avec Gemini.',
            isAuthError: false,
          })
        }
      } finally {
        if (currentRunId === runIdRef.current && currentTurnId === turnIdRef.current) {
          setIsLoading(false)
        }
      }
    },
    [
      apiKey,
      activeSceneId,
      activeScene.voicePersona,
      act1Journey.branchResult,
      history,
      isClosingBeat,
      isLoading,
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
    runIdRef.current += 1
    turnIdRef.current += 1
    finalizedRunIdRef.current = null
    pendingOpeningSpeechRef.current = null

    if (geminiAbortRef.current) {
      geminiAbortRef.current.abort()
      geminiAbortRef.current = null
    }
    if (closingTimeoutRef.current !== null) {
      window.clearTimeout(closingTimeoutRef.current)
      closingTimeoutRef.current = null
    }
    if (scarSfxTimeoutRef.current !== null) {
      window.clearTimeout(scarSfxTimeoutRef.current)
      scarSfxTimeoutRef.current = null
    }

    const targetScene = getSceneConfig(sceneId)
    audioService.stopAllMedia()
    remainingMsRef.current = targetScene.durationMs
    setIsNpcSpeaking(false)
    setIsBulletTimeActive(false)
    setIsClosingBeat(false)
    setIsLoading(false)
    setApiError(null)
    setLastFailedInput(null)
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
    setStoredAct1BranchResult(null)
    setAct1Journey({
      branchResult: null,
      scene1Outcome: null,
      scene3Outcome: null,
      playedScenes: [],
    })
    openPlanqueForScene('scene_1_gleis_7')
    triggerSceneTransition('scene_1_gleis_7')
  }, [openPlanqueForScene, triggerSceneTransition])

  const handleMarkScarMastered = useCallback((scarId: string) => {
    const result = removeStoredScar(scarId, storedScarsRef.current)
    if (result.ok) {
      setStoredScars(result.scars)
      setMasteredScarsCount(result.masteredCount)
    }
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

  // Unbiased recency-based scar reinjection across all scenes (including replayed Gleis 7)
  const reinjectedScars = useMemo(
    () => selectReinjectedScars(storedScars, activeSceneId, 2),
    [storedScars, activeSceneId],
  )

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
            onReturnToPlanque={handleRewindToPlanque}
          />
        )}

        {screen === 'autopsie' && (
          <AutopsieScreen
            sceneConfig={activeScene}
            outcome={outcome}
            endReason={endReason}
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
