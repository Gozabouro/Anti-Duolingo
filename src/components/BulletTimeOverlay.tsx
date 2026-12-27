import { useEffect, useRef } from 'react'
import { Z_INDEX } from '../constants/ui'
import { sfxService } from '../services/sfxService'
import type { LLMTurnResponse } from '../types/game'

interface BulletTimeOverlayProps {
  isOpen: boolean
  npcName: string
  turnData: LLMTurnResponse
  immersive?: boolean
}

function renderHighlightedDialogue(dialogueDe: string, pivotWord: string) {
  const cleanPivot = pivotWord.trim().replace(/[.,!?;:"„“”]+$/g, '')
  if (!cleanPivot) {
    return <span>{dialogueDe}</span>
  }

  const escaped = cleanPivot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  const parts = dialogueDe.split(regex)

  if (parts.length === 1) {
    return <span>{dialogueDe}</span>
  }

  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === cleanPivot.toLowerCase() ? (
          <mark
            key={idx}
            className="rounded-md bg-amber-400/20 px-1.5 py-0.5 font-semibold text-amber-200 ring-1 ring-amber-400/35"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  )
}

export function BulletTimeOverlay({ isOpen, npcName, turnData, immersive = false }: BulletTimeOverlayProps) {
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      sfxService.playBulletTimeIn()
    } else if (!isOpen && wasOpenRef.current) {
      sfxService.playBulletTimeOut()
    }
    wasOpenRef.current = isOpen
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      id="overlay-bullet-time"
      role="region"
      aria-label="Bullet-Time Sang-froid actif"
      className={`pointer-events-none absolute inset-0 ${Z_INDEX.bulletTimeOverlay} flex flex-col px-4 pt-16 pb-[88px] ${immersive ? 'justify-end bg-[#071219]/30' : 'justify-center bg-zinc-950/95 backdrop-blur-xl'}`}
    >
      <div className={`noir-scroll pointer-events-auto flex flex-col justify-between gap-3.5 overflow-y-auto rounded-2xl border border-cyan-400/25 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.95)] ${immersive ? 'max-h-[76%] bg-zinc-950/90' : 'max-h-full bg-zinc-950/95'}`}>
        {/* Status Bar: Time Dilation 10% */}
        <div className={`flex items-center justify-between border-b border-white/[0.08] pb-2.5 ${immersive ? 'gap-2' : ''}`}>
          <span className={`font-mono text-[10.5px] font-semibold text-cyan-300 uppercase ${immersive ? 'tracking-[0.07em] whitespace-nowrap' : 'tracking-[0.2em]'}`}>
            Sang-Froid · Chrono 10 %
          </span>
          <span className="font-mono text-[10px] text-slate-400">Relâcher pour reprendre</span>
        </div>

        {/* 1. Last NPC Sentence + Highlighted Pivot Word + Short French Nuance */}
        <div className="space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.04] p-3.5">
          <span className="font-mono text-[10px] tracking-wider text-slate-400 uppercase">
            {npcName}
          </span>
          <p className="text-[17px] leading-snug font-medium text-slate-50">
            « {renderHighlightedDialogue(turnData.dialogue_de, turnData.pivot_word)} »
          </p>
          {(turnData.pivot_word || turnData.pivot_hint_fr) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
              {turnData.pivot_word && (
                <span className="font-mono font-semibold text-amber-300">
                  {turnData.pivot_word}
                </span>
              )}
              {turnData.pivot_hint_fr && (
                <span className="text-slate-300">— {turnData.pivot_hint_fr}</span>
              )}
            </div>
          )}
        </div>

        {/* 2. Safe A1 Option & 3. Risky i+1 Option */}
        <div className="space-y-2.5">
          <div className="rounded-xl border border-white/[0.08] bg-zinc-900/90 px-3.5 py-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-sky-300 uppercase">
                Option Sûre · A1
              </span>
            </div>
            <p className="mt-1 text-[15px] font-semibold text-slate-50">
              {turnData.safe_chunk_de}
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-zinc-900/90 px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-amber-300 uppercase">
                Option Risquée · A1+
              </span>
            </div>
            <p className="mt-1 text-[15px] font-semibold text-slate-50">
              {turnData.risky_chunk_de}
            </p>
            {turnData.risky_chunk_hint_fr && (
              <p className="mt-0.5 text-[11.5px] text-slate-300">
                {turnData.risky_chunk_hint_fr}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
