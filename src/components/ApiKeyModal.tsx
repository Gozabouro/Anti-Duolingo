import { Eye, EyeOff, KeyRound, Trash2, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'

interface ApiKeyModalProps {
  isOpen: boolean
  initialApiKey: string
  promptMessage?: string | null
  onSave: (apiKey: string) => void
  onClose: () => void
}

export function ApiKeyModal({
  isOpen,
  initialApiKey,
  promptMessage,
  onSave,
  onClose,
}: ApiKeyModalProps) {
  const [draftKey, setDraftKey] = useState(initialApiKey)
  const [showKey, setShowKey] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setDraftKey(initialApiKey)
      setShowKey(false)
    }
  }, [isOpen, initialApiKey])

  if (!isOpen) return null

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    onSave(draftKey.trim())
  }

  const handleClear = () => {
    setDraftKey('')
    onSave('')
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-5 backdrop-blur-md"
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
                Accès Moteur Gemini
              </h2>
              <p className="font-mono text-[11px] text-slate-400">gemini-3.5-flash-lite · localStorage</p>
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

        <p className="mt-3.5 text-xs leading-relaxed text-slate-400">
          Architecture 100 % client-side : votre clé reste stockée uniquement sur cet appareil et
          interroge directement l’API Gemini.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="relative">
            <input
              id="input-gemini-api-key"
              type={showKey ? 'text' : 'password'}
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="AIzaSy..."
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className="w-full rounded-xl border border-white/10 bg-black/50 py-3 pr-10 pl-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400/50 focus:outline-none"
            />
            <button
              id="btn-toggle-api-visibility"
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-200"
              aria-label={showKey ? 'Masquer la clé' : 'Afficher la clé'}
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="text-sky-400/90 underline decoration-sky-400/30 underline-offset-4 transition-colors hover:text-sky-300"
            >
              Obtenir une clé Google AI Studio
            </a>
            {initialApiKey && (
              <button
                id="btn-clear-api-key"
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 text-rose-400/80 transition-colors hover:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
                Effacer
              </button>
            )}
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
              disabled={!draftKey.trim()}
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
