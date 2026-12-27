import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent, KeyboardEvent } from 'react'
import { CENTER, clampLook, orientationLook } from '../components/immersive/sceneModel'
import type { Look } from '../components/immersive/sceneModel'

type SensorStatus = 'off' | 'waiting' | 'active' | 'unavailable'
type OrientationConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

function isEditing() {
  const target = document.activeElement
  return target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
}

export function useLookAround(locked: boolean) {
  const desired = useRef<Look>({ ...CENTER })
  const lockedRef = useRef(locked)
  lockedRef.current = locked
  const baseline = useRef<{ beta: number; gamma: number } | null>(null)
  const sensor = useRef<Look>({ ...CENTER })
  const offset = useRef<Look>({ ...CENTER })
  const drag = useRef<{ pointerId: number; x: number; y: number; initial: Look } | null>(null)
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>('off')
  const sensorEnabled = sensorStatus === 'waiting' || sensorStatus === 'active'
  const alive = useRef(false)
  const requestId = useRef(0)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; requestId.current += 1 }
  }, [])

  const recenter = useCallback(() => {
    baseline.current = null
    sensor.current = { ...CENTER }
    offset.current = { ...CENTER }
    desired.current = { ...CENTER }
    drag.current = null
  }, [])

  const blocked = useCallback(() =>
    lockedRef.current || document.hidden || isEditing(), [])

  useEffect(() => {
    if (locked) recenter()
  }, [locked, recenter])

  useEffect(() => {
    const focus = () => { if (isEditing()) recenter() }
    document.addEventListener('focusin', focus)
    document.addEventListener('visibilitychange', recenter)
    window.addEventListener('blur', recenter)
    window.addEventListener('orientationchange', recenter)
    return () => {
      document.removeEventListener('focusin', focus)
      document.removeEventListener('visibilitychange', recenter)
      window.removeEventListener('blur', recenter)
      window.removeEventListener('orientationchange', recenter)
    }
  }, [recenter])

  useEffect(() => {
    if (!sensorEnabled) return
    let received = false
    const timeout = window.setTimeout(() => {
      if (!received) setSensorStatus('unavailable')
    }, 3500)
    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null ||
        !Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return
      if (!received) {
        received = true
        setSensorStatus('active')
      }
      if (blocked()) {
        recenter()
        return
      }
      if (!baseline.current) baseline.current = { beta: event.beta, gamma: event.gamma }
      sensor.current = orientationLook(event.beta, event.gamma, baseline.current)
      if (!drag.current) {
        desired.current = clampLook({
          x: sensor.current.x + offset.current.x,
          y: sensor.current.y + offset.current.y,
        })
      }
    }
    window.addEventListener('deviceorientation', handleOrientation)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('deviceorientation', handleOrientation)
    }
  }, [sensorEnabled, blocked, recenter])

  async function toggleSensor() {
    const id = ++requestId.current
    recenter()
    if (sensorEnabled) {
      setSensorStatus('off')
      return
    }
    const OrientationEvent = window.DeviceOrientationEvent as OrientationConstructor | undefined
    if (!window.isSecureContext || !OrientationEvent) {
      setSensorStatus('unavailable')
      return
    }
    try {
      if (typeof OrientationEvent.requestPermission === 'function') {
        const permission = await OrientationEvent.requestPermission()
        if (!alive.current || id !== requestId.current) return
        if (permission !== 'granted') {
          setSensorStatus('unavailable')
          return
        }
      }
      if (alive.current && id === requestId.current) setSensorStatus('waiting')
    } catch {
      if (alive.current && id === requestId.current) setSensorStatus('unavailable')
    }
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (blocked() || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    drag.current = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      initial: { ...desired.current },
    }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* synthetic input */ }
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || start.pointerId !== event.pointerId || blocked()) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    desired.current = clampLook({
      x: start.initial.x - (event.clientX - start.x) / (rect.width * 0.38),
      y: start.initial.y + (event.clientY - start.y) / (rect.height * 0.62),
    })
    offset.current = { x: desired.current.x - sensor.current.x, y: desired.current.y - sensor.current.y }
  }

  function pointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch { /* pointer already released */ }
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (blocked()) return
    const steps: Record<string, Look> = {
      ArrowLeft: { x: -0.25, y: 0 }, ArrowRight: { x: 0.25, y: 0 },
      ArrowUp: { x: 0, y: -0.25 }, ArrowDown: { x: 0, y: 0.25 },
    }
    if (event.key === 'Home') {
      event.preventDefault()
      recenter()
    } else if (steps[event.key]) {
      event.preventDefault()
      const step = steps[event.key]
      desired.current = clampLook({ x: desired.current.x + step.x, y: desired.current.y + step.y })
      offset.current = { x: desired.current.x - sensor.current.x, y: desired.current.y - sensor.current.y }
    }
  }

  return { desired, sensorStatus, toggleSensor, recenter, pointerDown, pointerMove, pointerEnd, keyDown }
}
