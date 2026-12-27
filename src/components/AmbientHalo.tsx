import { getTensionLevel } from '../constants/ui'

interface AmbientHaloProps {
  suspicion: number
  isBulletTime?: boolean
}

export function getSuspicionTier(suspicion: number): 'cold' | 'amber' | 'alert' {
  const level = getTensionLevel(suspicion)
  if (level === 'calm') return 'cold'
  if (level === 'suspicious') return 'amber'
  return 'alert'
}

export function AmbientHalo({ suspicion, isBulletTime = false }: AmbientHaloProps) {
  const tier = getSuspicionTier(suspicion)

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Cold Midnight Blue Halo (0 - 40%) */}
      <div
        className={`absolute -top-28 left-1/2 h-[420px] w-[420px] -translate-x-1/2 rounded-full blur-[110px] transition-opacity duration-700 ease-out ${
          tier === 'cold' ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(30, 78, 140, 0.42) 0%, rgba(14, 116, 144, 0.14) 55%, rgba(10, 10, 15, 0) 100%)',
        }}
      />

      {/* Tense Sodium Amber Halo (41 - 75%) */}
      <div
        className={`absolute -top-24 left-1/2 h-[440px] w-[440px] -translate-x-1/2 rounded-full blur-[115px] transition-opacity duration-700 ease-out ${
          tier === 'amber' ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(217, 119, 6, 0.38) 0%, rgba(180, 83, 9, 0.15) 55%, rgba(10, 10, 15, 0) 100%)',
        }}
      />

      {/* Alert Crimson Halo (76 - 100%) */}
      <div
        className={`absolute -top-20 left-1/2 h-[460px] w-[460px] -translate-x-1/2 rounded-full blur-[120px] transition-opacity duration-500 ease-out ${
          tier === 'alert' ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(220, 38, 38, 0.46) 0%, rgba(153, 27, 27, 0.2) 55%, rgba(10, 10, 15, 0) 100%)',
        }}
      />

      {/* Subtle bottom rim reflection */}
      <div
        className="absolute -bottom-36 left-1/2 h-[300px] w-[360px] -translate-x-1/2 rounded-full blur-[100px] transition-all duration-700"
        style={{
          background:
            tier === 'cold'
              ? 'radial-gradient(circle, rgba(24, 62, 112, 0.22) 0%, transparent 75%)'
              : tier === 'amber'
                ? 'radial-gradient(circle, rgba(180, 83, 9, 0.2) 0%, transparent 75%)'
                : 'radial-gradient(circle, rgba(185, 28, 28, 0.28) 0%, transparent 75%)',
        }}
      />

      {/* Bullet-Time cryo desaturation veil */}
      <div
        className={`absolute inset-0 bg-sky-950/25 transition-opacity duration-150 ${
          isBulletTime ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Fine analog film grain for tactile Neo-Noir depth */}
      <div className="noir-grain absolute inset-0 opacity-90" />
    </div>
  )
}
