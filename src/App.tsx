import { useCallback, useEffect, useRef, useState } from 'react'
import { AmbientHalo } from './components/AmbientHalo'
import { ApiKeyModal } from './components/ApiKeyModal'
import { AreneScreen } from './components/AreneScreen'
import { AutopsieScreen } from './components/AutopsieScreen'
import { PlanqueScreen } from './components/PlanqueScreen'
import { pickOpeningTurn, SCENE_1_CONFIG } from './data/scenarios'
import { audioService } from './services/audioService'
import { GeminiServiceError, generateHerrWeberTurn } from './services/geminiService'
import {
  getStoredApiKey,
  getStoredPlayMode,
  getStoredScars,
  saveRunScars,
  setStoredApiKey,
  setStoredPlayMode,
} from './services/storageService'
import type {
  DefeatReason,
  DialogueTurnRecord,
  LLMTurnResponse,
  PlayMode,
  ScreenId,
  StoredScar,
} from './types/game'

export default function App() {
  // Persistent settings & memory
  const [apiKey, setApiKey] = useState<string>(() => getStoredApiKey())
  const [playMode, setPlayMode] = useState<PlayMode>(() => getStoredPlayMode())
  const [storedScars, setStoredScars] = useState<StoredScar[]>(() => getStoredScars())

  // API Key modal state
  const [isApiModalOpen, setIsApiModalOpen] = useState(false)
  const [apiModalPrompt, setApiModalPrompt] = useState<string | null>(null)
  const [pendingArenaEntry, setPendingArenaEntry] = useState(false)

  // Screen & run state machine
  const [screen, setScreen] = useState<ScreenId>('planque')
  const [remainingMs, setRemainingMs] = useState<number>(SCENE_1_CONFIG.durationMs)
  const [suspicion, setSuspicion] = useState<number>(SCENE_1_CONFIG.initialSuspicion)
  const [bulletTimeCharges, setBulletTimeCharges] = useState<number>(
    SCENE_1_CONFIG.initialBulletTimeCharges,
  )
  const [bulletTimeUsedThisTurn, setBulletTimeUsedThisTurn] = useState(false)
  const [isBulletTimeActive, setIsBulletTimeActive] = useState(false)

  // Audio playback state (synchronized with soundwave & 5s post-audio ephemeral text)
  const [isNpcSpeaking, setIsNpcSpeaking] = useState(false)

  // Turn & conversation state
  const [currentTurn, setCurrentTurn] = useState<LLMTurnResponse>(() => pickOpeningTurn())
  const [dialogueAgeMs, setDialogueAgeMs] = useState(0)
  const [history, setHistory] = useState<DialogueTurnRecord[]>([])
  const [turnNumber, setTurnNumber] = useState(1)
  const [runScars, setRunScars] = useState<StoredScar[]>([])

  // Async & terminal transitions
  const [isLoading, setIsLoading] = useState(false)
  const [isClosingBeat, setIsClosingBeat] = useState(false)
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

  useEffect(() => {
    isBulletTimeRef.current = isBulletTimeActive
    audioService.setBulletTimeFilter(isBulletTimeActive)
  }, [isBulletTimeActive])

  useEffect(() => {
    isNpcSpeakingRef.current = isNpcSpeaking
  }, [isNpcSpeaking])

  useEffect(() => {
    isChronoPausedRef.current =
      screen !== 'arene' || isLoading || apiError !== null || isClosingBeat || isApiModalOpen
  }, [screen, isLoading, apiError, isClosingBeat, isApiModalOpen])

  useEffect(() => {
    runScarsRef.current = runScars
  }, [runScars])

  useEffect(() => {
    return () => {
      if (closingTimeoutRef.current !== null) {
        window.clearTimeout(closingTimeoutRef.current)
      }
      audioService.stopAll()
    }
  }, [])

  const speakHerrWeberLine = useCallback((dialogueDe: string, immediate = false) => {
    setDialogueAgeMs(0)
    setIsNpcSpeaking(true)
    audioService.speakGerman(dialogueDe, {
      rate: 0.9,
      pitch: 0.95,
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
  }, [])

  const finalizeRun = useCallback(
    (finalOutcome: 'victory' | 'defeat', reason: DefeatReason, scarsToSave: StoredScar[]) => {
      audioService.stopAll()
      setIsNpcSpeaking(false)
      setIsBulletTimeActive(false)
      setIsClosingBeat(false)
      const critical = scarsToSave.slice(0, 2)
      const updatedAll = saveRunScars(critical)
      setStoredScars(updatedAll)
      setOutcome(finalOutcome)
      setDefeatReason(reason)
      setScreen('autopsie')
    },
    [],
  )

  const launchScene1Run = useCallback(() => {
    if (closingTimeoutRef.current !== null) {
      window.clearTimeout(closingTimeoutRef.current)
      closingTimeoutRef.current = null
    }

    const opening = pickOpeningTurn()

    // Unlock Web Audio API & Android Chrome speechSynthesis synchronously inside the user's click gesture
    audioService.startStationAmbience()
    audioService.setBulletTimeFilter(false)
    speakHerrWeberLine(opening.dialogue_de, true)

    setRemainingMs(SCENE_1_CONFIG.durationMs)
    setSuspicion(SCENE_1_CONFIG.initialSuspicion)
    setBulletTimeCharges(SCENE_1_CONFIG.initialBulletTimeCharges)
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
  }, [speakHerrWeberLine])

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
      const timeFactor = bulletActive ? SCENE_1_CONFIG.bulletTimeSlowFactor : 1

      // Keep ephemeral text at 100% visibility while Herr Weber is speaking or in Bullet-Time;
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
  }, [screen, isLoading, apiError, isClosingBeat, isApiModalOpen, finalizeRun])

  const handleChangePlayMode = useCallback((mode: PlayMode) => {
    setPlayMode(mode)
    setStoredPlayMode(mode)
  }, [])

  const handleEnterArenaRequest = useCallback(() => {
    if (!apiKey.trim()) {
      setPendingArenaEntry(true)
      setApiModalPrompt('Renseignez votre clé API Gemini pour lancer la simulation sur le Gleis 7.')
      setIsApiModalOpen(true)
      return
    }
    launchScene1Run()
  }, [apiKey, launchScene1Run])

  const handleSaveApiKey = useCallback(
    (newKey: string) => {
      setApiKey(newKey)
      setStoredApiKey(newKey)
      setIsApiModalOpen(false)
      setApiModalPrompt(null)

      if (newKey && pendingArenaEntry) {
        setPendingArenaEntry(false)
        launchScene1Run()
        return
      }
      setPendingArenaEntry(false)

      if (newKey && apiError?.isAuthError) {
        setApiError(null)
      }
    },
    [pendingArenaEntry, launchScene1Run, apiError],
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
        const response = await generateHerrWeberTurn({
          apiKey,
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
        if (response.scar_detected.triggered && response.scar_detected.native_upgrade_de) {
          const newScar: StoredScar = {
            id: `scar-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sceneId: SCENE_1_CONFIG.id,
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
          }
        }

        const nextSuspicion = Math.max(0, Math.min(100, suspicion + response.suspicion_delta))

        // Speak Herr Weber's new line automatically in de-DE
        speakHerrWeberLine(response.dialogue_de)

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
      history,
      isClosingBeat,
      isLoading,
      remainingMs,
      suspicion,
      turnNumber,
      finalizeRun,
      speakHerrWeberLine,
    ],
  )

  const handleRetryLastMessage = useCallback(() => {
    if (lastFailedInput) {
      void submitPlayerTurn(lastFailedInput)
    } else {
      setApiError(null)
    }
  }, [lastFailedInput, submitPlayerTurn])

  const handleRewindToPlanque = useCallback(() => {
    if (closingTimeoutRef.current !== null) {
      window.clearTimeout(closingTimeoutRef.current)
      closingTimeoutRef.current = null
    }
    audioService.stopAll()
    setIsNpcSpeaking(false)
    setIsBulletTimeActive(false)
    setIsClosingBeat(false)
    setApiError(null)
    setSuspicion(SCENE_1_CONFIG.initialSuspicion)
    setScreen('planque')
  }, [])

  // Ambient suspicion level for background halo across screens
  const ambientSuspicion =
    screen === 'planque'
      ? 25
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
            hasApiKey={Boolean(apiKey.trim())}
            playMode={playMode}
            savedScarsCount={storedScars.length}
            onChangePlayMode={handleChangePlayMode}
            onOpenApiModal={() => {
              setPendingArenaEntry(false)
              setApiModalPrompt(null)
              setIsApiModalOpen(true)
            }}
            onEnterArena={handleEnterArenaRequest}
          />
        )}

        {screen === 'arene' && (
          <AreneScreen
            remainingMs={remainingMs}
            suspicion={suspicion}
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
            onReplayDialogue={() => speakHerrWeberLine(currentTurn.dialogue_de, true)}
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
            outcome={outcome}
            defeatReason={defeatReason}
            finalTurn={currentTurn}
            criticalScars={runScars.slice(0, 2)}
            totalStoredScars={storedScars.length}
            onRewind={handleRewindToPlanque}
          />
        )}

        <ApiKeyModal
          isOpen={isApiModalOpen}
          initialApiKey={apiKey}
          promptMessage={apiModalPrompt}
          onSave={handleSaveApiKey}
          onClose={() => {
            setIsApiModalOpen(false)
            setApiModalPrompt(null)
            setPendingArenaEntry(false)
          }}
        />
      </div>
    </div>
  )
}
