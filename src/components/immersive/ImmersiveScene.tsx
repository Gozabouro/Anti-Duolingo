import { useEffect, useRef, useState } from 'react'
import { Crosshair, Layers, Smartphone } from 'lucide-react'
import { getTensionLevel } from '../../constants/ui'
import { useLookAround } from '../../hooks/useLookAround'
import { LayeredScene } from './LayeredScene'
import { readVisualMode } from './sceneModel'
import type { RenderStats, SceneState, VisualMode } from './sceneModel'
import './immersive.css'

interface Props {
  npcName: string
  suspicion: number
  bulletTime: boolean
  speaking: boolean
  interactionLocked: boolean
}

export function ImmersiveScene({ npcName, suspicion, bulletTime, speaking, interactionLocked }: Props) {
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [mode, setMode] = useState<VisualMode>(() => readVisualMode(reducedMotion))
  const effectiveMode = reducedMotion ? 'static' : mode
  const [webglStatus, setWebglStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [stats, setStats] = useState<RenderStats | null>(null)
  const debug = useRef(new URLSearchParams(window.location.search).has('immersive-fps'))
  const webglHost = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const locked = interactionLocked || bulletTime || speaking || editing || effectiveMode === 'static'
  const state: SceneState = { suspicion, bulletTime, speaking, locked }
  const stateRef = useRef(state)
  stateRef.current = state
  const look = useLookAround(locked)
  const lookRef = look.desired
  const webglReady = effectiveMode === 'auto' && webglStatus === 'ready'
  const showStats = debug.current && effectiveMode !== 'static'

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    let live = true
    const update = () => {
      if (!live) return
      const current = document.activeElement
      setEditing(current instanceof HTMLInputElement || current instanceof HTMLTextAreaElement ||
        (current instanceof HTMLElement && current.isContentEditable))
    }
    const blur = () => queueMicrotask(update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', blur)
    return () => {
      live = false
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', blur)
    }
  }, [])

  useEffect(() => {
    setStats(null)
    setWebglStatus('loading')
    if (effectiveMode !== 'auto' || !webglHost.current) return
    let live = true
    let dispose: (() => void) | undefined
    const host = webglHost.current
    // Dynamic import keeps the engine out of the three other encounters and the initial app bundle.
    void import('./sceneRenderer').then(({ mountGleis7Renderer }) => {
      if (!live) return
      dispose = mountGleis7Renderer(host, {
        readLook: () => lookRef.current,
        readState: () => stateRef.current,
        onReady: () => { if (live) { setStats(null); setWebglStatus('ready') } },
        onFailure: () => { if (live) { setStats(null); setWebglStatus('failed') } },
        onStats: (sample) => { if (live && debug.current) setStats(sample) },
      })
    }).catch(() => { if (live) setWebglStatus('failed') })
    return () => { live = false; dispose?.() }
  }, [effectiveMode, lookRef])

  function cycleMode() {
    const next = mode === 'auto' ? 'layered' : mode === 'layered' ? 'static' : 'auto'
    look.recenter()
    setMode(next)
    try { localStorage.setItem('gleis7_visual_mode', next) } catch { /* optional preference */ }
  }

  const label = effectiveMode === 'static' ? 'Fixe'
    : webglReady ? '3D' : effectiveMode === 'auto' && webglStatus === 'loading' ? '2.5D…' : '2.5D'
  const modeTitle = effectiveMode === 'static' ? 'Mode fixe'
    : webglReady ? 'WebGL 3D hybride' : webglStatus === 'failed' ? 'Repli 2.5D (WebGL indisponible ou trop lent)' : '2.5D multicouche'
  const sensorTitle = {
    off: 'Activer le gyroscope', waiting: 'Recherche des capteurs…',
    active: 'Désactiver le gyroscope', unavailable: 'Capteurs indisponibles : utiliser le glissement',
  }[look.sensorStatus]
  const mood = getTensionLevel(suspicion)

  return (
    <div className="gleis7-immersive" data-renderer={label} data-bullet={bulletTime}>
      <div className="gleis7-world" role="img" aria-label={`Quai 7, ${npcName} ${mood === 'calm' ? 'calme' : mood === 'suspicious' ? 'méfiant' : 'hostile'}`}>
        <LayeredScene
          active={!webglReady && effectiveMode !== 'static'}
          visible={!webglReady}
          state={state}
          look={lookRef}
          onStats={(sample) => { if (showStats && !webglReady) setStats(sample) }}
        />
        <div ref={webglHost} className={`gleis7-webgl ${webglReady ? 'gleis7-webgl-ready' : ''}`} aria-hidden="true" />
        <div className="gleis7-grade" data-mood={mood} data-bullet={bulletTime} data-speaking={speaking} />
        <div className="gleis7-vignette" />
      </div>

      <div
        className="gleis7-look-area"
        tabIndex={locked ? -1 : 0}
        role="region"
        aria-label="Explorer le quai : glisser ou utiliser les flèches. Début pour recentrer."
        onPointerDown={look.pointerDown}
        onPointerMove={look.pointerMove}
        onPointerUp={look.pointerEnd}
        onPointerCancel={look.pointerEnd}
        onLostPointerCapture={look.pointerEnd}
        onKeyDown={look.keyDown}
        data-locked={locked}
      />

      <div className="gleis7-tools" aria-label="Rendu immersif Gleis 7">
        <button type="button" className="gleis7-tool" title={modeTitle + ' · changer de mode'}
          aria-label={modeTitle + ' ; changer de mode graphique'} disabled={reducedMotion || bulletTime || interactionLocked || speaking || editing}
          onClick={cycleMode}>
          <Layers size={13} aria-hidden="true" /><span>{label}</span>
        </button>
        {showStats && <output className="gleis7-fps" aria-label="Fréquence de rendu">
          {stats ? `${stats.fps} FPS${webglReady ? ' · ' + stats.quality : ''}` : 'Mesure…'}
        </output>}
        {effectiveMode !== 'static' && (
          <div className="gleis7-camera-tools">
            <button type="button" className="gleis7-tool" title={sensorTitle} aria-label={sensorTitle}
              disabled={locked} aria-pressed={look.sensorStatus === 'active' || look.sensorStatus === 'waiting'}
              onClick={() => void look.toggleSensor()}>
              <Smartphone size={13} aria-hidden="true" />
              <span>{look.sensorStatus === 'active' ? 'Gyro ✓' : look.sensorStatus === 'waiting' ? 'Gyro…' : look.sensorStatus === 'unavailable' ? 'Gyro —' : 'Gyro'}</span>
            </button>
            <button type="button" className="gleis7-tool gleis7-tool-icon" aria-label="Recentrer la caméra"
              title="Recentrer" disabled={locked} onClick={look.recenter}>
              <Crosshair size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
