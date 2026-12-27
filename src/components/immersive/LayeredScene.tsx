import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { getTensionLevel } from '../../constants/ui'
import { approach, CENTER, GLEIS7_ASSETS, MOODS, FrameMeter } from './sceneModel'
import type { Look, RenderStats, SceneState } from './sceneModel'

interface Props {
  state: SceneState
  look: RefObject<Look>
  active: boolean
  visible: boolean
  onStats: (stats: RenderStats) => void
}

export function LayeredScene({ state, look, active, visible, onStats }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const onStatsRef = useRef(onStats)
  onStatsRef.current = onStats
  const [cutoutFailed, setCutoutFailed] = useState(false)
  const mood = getTensionLevel(state.suspicion)

  useEffect(() => {
    const node = root.current
    if (!node) return
    let frameId = 0
    let current = { ...CENTER }
    let previous = 0
    const meter = new FrameMeter()
    const draw = (timestamp: number) => {
      if (document.hidden) return
      const dt = previous ? Math.min((timestamp - previous) / 1000, 0.1) : 1 / 60
      previous = timestamp
      const currentState = stateRef.current
      const desired = currentState.locked || currentState.bulletTime ? CENTER : look.current
      current.x = approach(current.x, desired.x, dt)
      current.y = approach(current.y, desired.y, dt)
      node.style.setProperty('--look-x', current.x.toFixed(4))
      node.style.setProperty('--look-y', current.y.toFixed(4))
      const stats = meter.sample(timestamp)
      if (stats) onStatsRef.current(stats)
      frameId = requestAnimationFrame(draw)
    }
    const visibility = () => {
      cancelAnimationFrame(frameId)
      previous = 0
      meter.reset()
      node.classList.toggle('gleis7-paused', document.hidden)
      if (!document.hidden && active) frameId = requestAnimationFrame(draw)
    }
    node.style.setProperty('--look-x', '0')
    node.style.setProperty('--look-y', '0')
    if (active) {
      document.addEventListener('visibilitychange', visibility)
      visibility()
    }
    return () => {
      cancelAnimationFrame(frameId)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, look])

  return (
    <div
      ref={root}
      className={`gleis7-layered ${visible ? '' : 'gleis7-hidden'} ${active ? '' : 'gleis7-paused'}`}
      data-bullet={state.bulletTime}
      data-mode={mood}
      aria-hidden="true"
    >
      <div className="gleis7-layer-sky" />
      <div className="gleis7-layer-signal" />
      <div className={`gleis7-layer-npc ${cutoutFailed ? 'gleis7-layer-npc-original' : ''}`}>
        {MOODS.map((entry) => (
          <img
            key={entry}
            src={cutoutFailed ? `/assets/weber-${entry}.jpg` : GLEIS7_ASSETS.portraits[entry]}
            alt=""
            draggable={false}
            className={mood === entry ? 'gleis7-portrait-visible' : ''}
            onError={() => setCutoutFailed(true)}
          />
        ))}
      </div>
      <div className="gleis7-rain" aria-hidden="true">
        {Array.from({ length: 28 }, (_, i) => (
          <i key={i} style={{
            left: `${42 + ((i * 37) % 70)}%`,
            top: `${(i * 43) % 100}%`,
            height: `${11 + ((i * 13) % 26)}px`,
            animationDelay: `-${(i * 0.31) % 2.4}s`,
            animationDuration: `${1.35 + (i % 7) * 0.15}s`,
          }} />
        ))}
      </div>
      <div className="gleis7-layer-sign"><span>GLEIS</span><strong>7</strong></div>
      <div className="gleis7-layer-post" />
    </div>
  )
}
