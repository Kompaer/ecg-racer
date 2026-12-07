import { getAvatarFace } from '~/types/avatar'
import type { FaceSoundEvent } from '~/types/avatar'
import { useAudioSettings } from '~/composables/useAudioSettings'

/**
 * Plays face-specific sound effects. Configure sounds per face in
 * `AVATAR_FACES[].sounds` (app/types/avatar.ts). Missing sounds are a no-op.
 *
 * Usage:
 *   const { playFaceSound } = useFaceSounds()
 *   playFaceSound(player.avatar.faceId, 'win')
 */
const audioCache = new Map<string, HTMLAudioElement>()

export function resolveFaceSound(faceId: string | null | undefined, event: FaceSoundEvent): string | null {
  const entry = getAvatarFace(faceId).sounds?.[event]
  if (!entry) return null
  if (Array.isArray(entry)) {
    if (entry.length === 0) return null
    return entry[Math.floor(Math.random() * entry.length)] ?? null
  }
  return entry
}

export const useFaceSounds = () => {
  const { effectiveSfxGain } = useAudioSettings()

  const playFaceSound = (
    faceId: string | null | undefined,
    event: FaceSoundEvent,
    volume = 0.8
  ): HTMLAudioElement | null => {
    if (typeof window === 'undefined') return null
    const sfxGain = effectiveSfxGain.value
    if (sfxGain <= 0.001) return null
    const src = resolveFaceSound(faceId, event)
    if (!src) return null

    let base = audioCache.get(src)
    if (!base) {
      base = new Audio(src)
      base.preload = 'auto'
      audioCache.set(src, base)
    }

    // Clone so overlapping plays don't cut each other off
    const audio = base.cloneNode(true) as HTMLAudioElement
    audio.volume = Math.min(Math.max(volume * sfxGain, 0), 1)
    audio.play().catch(() => {
      // Autoplay restrictions / missing file - ignore
    })
    return audio
  }

  return { playFaceSound, resolveFaceSound }
}
