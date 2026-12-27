/**
 * Shared ElevenLabs Voice Personas & Whitelist for Act 1 (client + /api/tts server).
 */

export type VoicePersona = 'male' | 'male_conductor' | 'male_barista' | 'female'

export const ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5'

export const ELEVENLABS_VOICE_IDS: Record<VoicePersona, string> = {
  male: 'pNInz6obpgDQGcFmaJgB', // Adam — Herr Weber (DB Sicherheit)
  male_conductor: 'ErXwobaYiN019PkySvjV', // Antoni — Herr Brandt (ICE 942)
  male_barista: 'TX3LPaxmHKxFdv7VOQHJ', // Liam — Lukas (Café Mitte, universal standard voice)
  female: 'EXAVITQu4vr4xnSDxMaL', // Bella — Frau Vogel (Hôtel Friedrichstraße)
}

export const ALLOWED_ELEVENLABS_VOICE_IDS = new Set<string>(Object.values(ELEVENLABS_VOICE_IDS))
