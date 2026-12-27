import { Eye, EyeOff, KeyRound, Trash2, Volume2, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Z_INDEX } from '../constants/ui'
import { useModalA11y } from '../hooks/useModalA11y'

interface ApiKeyModalProps {
  isOpen: boolean
  initialApiKey: string
  initialElevenLabsKey: string
  promptMessage?: string | null
  onSave: (keys: { geminiKey: string; elevenLabsKey: string }) => void
  onClose: () => void
}

export function ApiKeyModal({
  isOpen,
  initialApiKey,
  initialElevenLabsKey,
  promptMessage,
  onSave,
  onClose,
}: ApiKeyModalProps) {
  const [draftGeminiKey, setDraftGeminiKey] = useState(initialApiKey)
  const [draftElevenKey, setDraftElevenKey] = useState(initialElevenLabsKey)
  const [showGeminiKey, setShowGeminiKey] = useState(false)
  const [showElevenKey, setShowElevenKey] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setDraftGeminiKey(initialApiKey)
      setDraftElevenKey(initialElevenLabsKey)
      setShowGeminiKey(false)
      setShowElevenKey(false)
    }
  }, [isOpen, initialApiKey, initialElevenLabsKey])

  useModalA11y(isOpen, onClose)

  if (!isOpen) return null

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    onSave({
      geminiKey: draftGeminiKey.trim(),
      elevenLabsKey: draftElevenKey.trim(),
    })
  }

  const handleClearGemini = () => {
    setDraftGeminiKey('')
    onSave({
      geminiKey: '',
      elevenLabsKey: draftElevenKey.trim(),
    })
  }

  const handleClearEleven = () => {
    setDraftElevenKey('')
  }

  return (
    <div
      className={`fixed inset-0 ${Z_INDEX.modalApiKey} flex items-center justify-center bg-black/75 px-5 backdrop-blur-md`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-api-title"
    >
      <div className="noir-glass-heavy w-full max-w-[390px] rounded-2xl p-5 text-slate-100">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.05] text-slate-300">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="modal-api-title" className="text-sm font-semibold tracking-tight text-slate-100">
                Clés API Locales
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                gemini-3.5-flash-lite · eleven_flash_v2_5
              </p>
            </div>
          </div>
          <button
            id="btn-close-api-modal"
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200"
            aria-label="Fermer la fenêtre de configuration API"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {promptMessage && (
          <div className="mt-3.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
            {promptMessage}
          </div>
        )}

        <p className="mt-3 text-xs leading-relaxed text-slate-400">
          100 % client-side : vos clés restent stockées uniquement sur cet appareil.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Gemini API Key (Required) */}
          <div className="space-y-1.5">
            <label
              htmlFor="input-gemini-api-key"
              className="flex items-center justify-between text-[11px] font-medium text-slate-300"
            >
              <span>Clé API Gemini (requise)</span>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-sky-400/90 underline decoration-sky-400/30 underline-offset-4 hover:text-sky-300"
              >
                Google AI Studio
              </a>
            </label>
            <div className="relative">
              <input
                id="input-gemini-api-key"
                type={showGeminiKey ? 'text' : 'password'}
                value={draftGeminiKey}
                onChange={(e) => setDraftGeminiKey(e.target.value)}
                placeholder="AIzaSy..."
                autoComplete="off"
                spellCheck={false}
                autoFocus
                className="w-full rounded-xl border border-white/10 bg-black/50 py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400/50 focus:outline-none"
              />
              <button
                id="btn-toggle-api-visibility"
                type="button"
                onClick={() => setShowGeminiKey((prev) => !prev)}
                className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-200"
                aria-label={showGeminiKey ? 'Masquer la clé Gemini' : 'Afficher la clé Gemini'}
              >
                {showGeminiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {initialApiKey && (
              <div className="flex justify-end">
                <button
                  id="btn-clear-api-key"
                  type="button"
                  onClick={handleClearGemini}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-400/80 transition-colors hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Effacer la clé Gemini
                </button>
              </div>
            )}
          </div>

          {/* ElevenLabs API Key (Optional — Realistic Voice) */}
          <div className="space-y-1.5 border-t border-white/[0.07] pt-3.5">
            <label
              htmlFor="input-elevenlabs-api-key"
              className="flex items-center justify-between text-[11px] font-medium text-slate-300"
            >
              <span className="inline-flex items-center gap-1.5">
                <Volume2 className="h-3 w-3 text-sky-400" />
                Clé API ElevenLabs (optionnel — voix réaliste)
              </span>
            </label>
            <div className="relative">
              <input
                id="input-elevenlabs-api-key"
                type={showElevenKey ? 'text' : 'password'}
                value={draftElevenKey}
                onChange={(e) => setDraftElevenKey(e.target.value)}
                placeholder="sk_..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-white/10 bg-black/50 py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400/50 focus:outline-none"
              />
              <button
                id="btn-toggle-eleven-visibility"
                type="button"
                onClick={() => setShowElevenKey((prev) => !prev)}
                className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-200"
                aria-label={showElevenKey ? 'Masquer la clé ElevenLabs' : 'Afficher la clé ElevenLabs'}
              >
                {showElevenKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Sans clé : fallback voix navigateur</span>
              {draftElevenKey.trim() && (
                <button
                  id="btn-clear-eleven-key"
                  type="button"
                  onClick={handleClearEleven}
                  className="inline-flex items-center gap-1 text-rose-400/80 transition-colors hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Retirer
                </button>
              )}
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              id="btn-cancel-api-key"
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-white/[0.08] bg-white/[0.03] py-2.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.07]"
            >
              Annuler
            </button>
            <button
              id="btn-save-api-key"
              type="submit"
              disabled={!draftGeminiKey.trim()}
              className="flex-1 rounded-xl bg-slate-100 py-2.5 text-xs font-semibold text-slate-950 transition-all hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
