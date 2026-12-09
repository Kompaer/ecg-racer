import { ref, computed } from 'vue'
import {
  getAchievementsCatalog,
  IN_ROUND_EVENT_TYPES,
  normalizeProfileId
} from '~/types/achievements'
import type {
  AchievementDefinition,
  AchievementEventPayload,
  PlayerAchievementProfile
} from '~/types/achievements'
import { useAudioSettings } from '~/composables/useAudioSettings'

export interface AchievementToastItem {
  uid: string
  achievement: AchievementDefinition
  createdAt: number
}

const profile = ref<PlayerAchievementProfile | null>(null)
const isLoading = ref(false)
const isModalOpen = ref(false)
const toastQueue = ref<AchievementToastItem[]>([])
let initialized = false
let initPromise: Promise<void> | null = null
let toastCounter = 0

// Track single-shot local guards so 60fps hooks don't spam the server
const sentSingleShotEvents = new Set<string>()
const recordedRaceIds = new Set<string>()
let currentRunClean = true
let vrLastToFirstSwapAtMs: number | null = null
let vrClutchLockedIn = false
let raceRammbockHitsCount = 0
let raceFantaSlipsCount = 0
let hitByEduroamThisRace = false
let hitByKlausurenThisRace = false

function playAchievementChime() {
  if (typeof window === 'undefined') return
  const { effectiveSfxGain } = useAudioSettings()
  const gain = effectiveSfxGain.value
  if (gain <= 0.001) return

  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    // Bright celebratory 4-note arcade arpeggio (C5 -> E5 -> G5 -> C6)
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const env = ctx.createGain()
      osc.type = idx === notes.length - 1 ? 'triangle' : 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.085)

      const start = now + idx * 0.085
      const dur = idx === notes.length - 1 ? 0.45 : 0.16
      env.gain.setValueAtTime(0.0001, start)
      env.gain.linearRampToValueAtTime(0.16 * gain, start + 0.015)
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur)

      osc.connect(env)
      env.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + dur + 0.02)
    })

    window.setTimeout(() => {
      ctx.close().catch(() => {})
    }, 1100)
  } catch {
    // Ignore audio context autoplay errors
  }
}

function enqueueToasts(unlocked: AchievementDefinition[]) {
  if (!unlocked.length) return
  playAchievementChime()

  unlocked.forEach((achievement, index) => {
    const uid = `ach-toast-${++toastCounter}-${achievement.id}`
    const push = () => {
      toastQueue.value = [
        ...toastQueue.value.slice(-3),
        { uid, achievement, createdAt: Date.now() }
      ]
      window.setTimeout(() => {
        toastQueue.value = toastQueue.value.filter(t => t.uid !== uid)
      }, 5400)
    }
    if (index === 0) push()
    else window.setTimeout(push, index * 650)
  })
}

export function useAchievements() {
  const catalog = getAchievementsCatalog()

  const profileId = computed(() => profile.value?.profileId ?? '')
  const unlockedMap = computed(() => profile.value?.unlocked ?? {})
  const statsMap = computed(() => profile.value?.stats ?? {})

  const totalCount = computed(() => catalog.length)
  const unlockedCount = computed(() => {
    const map = unlockedMap.value
    return catalog.filter(a => Boolean(map[a.id])).length
  })
  const totalPoints = computed(() => catalog.reduce((sum, a) => sum + (a.points || 0), 0))
  const earnedPoints = computed(() => {
    const map = unlockedMap.value
    return catalog.reduce((sum, a) => sum + (map[a.id] ? (a.points || 0) : 0), 0)
  })
  const completionPercent = computed(() => {
    if (totalCount.value === 0) return 0
    return Math.round((unlockedCount.value / totalCount.value) * 100)
  })

  const getProgress = (def: AchievementDefinition): { current: number, target: number, percent: number, unlocked: boolean } => {
    const unlocked = Boolean(unlockedMap.value[def.id])
    const target = Math.max(1, def.target ?? 1)
    if (unlocked) {
      return { current: target, target, percent: 100, unlocked: true }
    }
    if (def.statKey) {
      const current = Math.min(target, statsMap.value[def.statKey] ?? 0)
      return {
        current,
        target,
        percent: Math.round((current / target) * 100),
        unlocked: false
      }
    }
    return { current: 0, target, percent: 0, unlocked: false }
  }

  const refreshProfile = async (requestedProfileCode?: string | null): Promise<void> => {
    if (typeof window === 'undefined') return
    isLoading.value = true
    try {
      const query = requestedProfileCode ? `?profile=${encodeURIComponent(requestedProfileCode)}` : ''
      const res = await $fetch<{ profile: PlayerAchievementProfile }>(`/api/achievements${query}`)
      profile.value = res.profile
    } catch {
      // Offline or vault locked — retry on next interaction
    } finally {
      isLoading.value = false
    }
  }

  const ensureLoaded = async (): Promise<void> => {
    if (typeof window === 'undefined') return
    if (initialized && profile.value) return
    if (initPromise) return initPromise

    initPromise = (async () => {
      // Support 1-click device transfer via URL query: ?profile=UDE-XXXX-XXXX
      const url = new URL(window.location.href)
      const queryCode = normalizeProfileId(url.searchParams.get('profile'))
      if (queryCode) {
        await refreshProfile(queryCode)
        url.searchParams.delete('profile')
        window.history.replaceState({}, '', url.toString())
      } else {
        await refreshProfile()
      }
      initialized = true
      initPromise = null
    })()

    return initPromise
  }

  const recordEvent = async (payload: AchievementEventPayload): Promise<AchievementDefinition[]> => {
    if (typeof window === 'undefined') return []

    // Block in-round achievements when playing alone (requires at least 1 other player or bot!)
    if (IN_ROUND_EVENT_TYPES.has(payload.type) && (payload.participantCount ?? 0) < 2) {
      return []
    }

    // Avoid redundant network hits for already-unlocked single-shot achievements
    if (payload.type === 'fanta_slip') {
      currentRunClean = false
      raceFantaSlipsCount += 1
      payload = { ...payload, raceFantaSlips: raceFantaSlipsCount }
    } else if (payload.type === 'unstuck_used') {
      currentRunClean = false
    } else if (payload.type === 'rammbock_hit') {
      raceRammbockHitsCount += 1
      payload = { ...payload, raceRammbockHits: raceRammbockHitsCount }
    }
    if (payload.type === 'top_speed') {
      if ((payload.speedKmh ?? 0) < 110) return []
      if (unlockedMap.value.race_speed_demon || sentSingleShotEvents.has('top_speed_110')) return []
      sentSingleShotEvents.add('top_speed_110')
    } else if (payload.type === 'puddle_drift') {
      if (unlockedMap.value.race_puddle_surfer || sentSingleShotEvents.has('puddle_drift')) return []
      sentSingleShotEvents.add('puddle_drift')
    } else if (payload.type === 'kaffee_flatrate_spree') {
      if (unlockedMap.value.race_kaffee_flatrate_5 || sentSingleShotEvents.has('kaffee_flatrate_5')) return []
      sentSingleShotEvents.add('kaffee_flatrate_5')
    } else if (payload.type === 'splitscreen_started') {
      if (unlockedMap.value.social_splitscreen_play || sentSingleShotEvents.has('splitscreen_started')) return []
      sentSingleShotEvents.add('splitscreen_started')
    } else if (payload.type === 'lobby_chat' && unlockedMap.value.social_chat) {
      return []
    } else if (payload.type === 'lobby_honk' && unlockedMap.value.social_honk) {
      return []
    } else if (payload.type === 'spectator_vote' && unlockedMap.value.social_spectator_vote) {
      return []
    }

    try {
      const res = await $fetch<{
        profile: PlayerAchievementProfile
        newlyUnlocked: AchievementDefinition[]
      }>('/api/achievements/event', {
        method: 'POST',
        body: payload
      })
      profile.value = res.profile
      if (res.newlyUnlocked && res.newlyUnlocked.length > 0) {
        enqueueToasts(res.newlyUnlocked)
      }
      return res.newlyUnlocked ?? []
    } catch {
      return []
    }
  }

  const switchProfile = async (
    targetCode: string,
    mergeCurrent = false
  ): Promise<{ ok: boolean, message: string, existed?: boolean, merged?: boolean }> => {
    const normalized = normalizeProfileId(targetCode)
    if (!normalized) {
      return { ok: false, message: 'Ungültiger Code — Format: UDE-XXXX-XXXX' }
    }
    isLoading.value = true
    try {
      const res = await $fetch<{
        profile: PlayerAchievementProfile
        existed: boolean
        merged: boolean
      }>('/api/achievements/switch', {
        method: 'POST',
        body: { profileId: normalized, mergeCurrent }
      })
      profile.value = res.profile
      sentSingleShotEvents.clear()
      const msg = res.merged
        ? `Profil ${res.profile.profileId} geladen & Fortschritt zusammengeführt!`
        : res.existed
          ? `Profil ${res.profile.profileId} geladen!`
          : `Neues Profil ${res.profile.profileId} erstellt & verknüpft!`
      return { ok: true, message: msg, existed: res.existed, merged: res.merged }
    } catch {
      return { ok: false, message: 'Profil konnte nicht geladen werden (Server erreichbar?).' }
    } finally {
      isLoading.value = false
    }
  }

  const getShareLink = (): string => {
    if (typeof window === 'undefined' || !profileId.value) return ''
    const url = new URL(window.location.href)
    url.searchParams.set('profile', profileId.value)
    return url.toString()
  }

  const dismissToast = (uid: string) => {
    toastQueue.value = toastQueue.value.filter(t => t.uid !== uid)
  }

  const openModal = () => {
    void ensureLoaded()
    isModalOpen.value = true
  }

  const closeModal = () => {
    isModalOpen.value = false
  }

  const resetRunClean = () => {
    currentRunClean = true
    vrLastToFirstSwapAtMs = null
    vrClutchLockedIn = false
    raceRammbockHitsCount = 0
    raceFantaSlipsCount = 0
    hitByEduroamThisRace = false
    hitByKlausurenThisRace = false
  }

  const markVrLastToFirstSwap = () => {
    vrLastToFirstSwapAtMs = performance.now()
  }

  const markPlayerCrossedFinish = () => {
    if (vrLastToFirstSwapAtMs !== null && performance.now() - vrLastToFirstSwapAtMs <= 5000) {
      vrClutchLockedIn = true
    }
  }

  const markHitByEduroam = () => {
    hitByEduroamThisRace = true
  }

  const markHitByKlausuren = () => {
    hitByKlausurenThisRace = true
  }

  const getRunSnapshot = () => ({
    cleanRun: currentRunClean,
    vrLastToFirstClutch: vrClutchLockedIn,
    raceRammbockHits: raceRammbockHitsCount,
    raceFantaSlips: raceFantaSlipsCount,
    hitByEduroam: hitByEduroamThisRace,
    hitByKlausuren: hitByKlausurenThisRace
  })

  const isCurrentRunClean = () => currentRunClean

  const claimRaceResultId = (raceId: string | undefined | null): boolean => {
    if (!raceId) return true
    if (recordedRaceIds.has(raceId)) return false
    recordedRaceIds.add(raceId)
    return true
  }

  return {
    catalog,
    profile,
    profileId,
    unlockedMap,
    statsMap,
    totalCount,
    unlockedCount,
    totalPoints,
    earnedPoints,
    completionPercent,
    isLoading,
    isModalOpen,
    toastQueue,
    getProgress,
    ensureLoaded,
    refreshProfile,
    recordEvent,
    switchProfile,
    getShareLink,
    dismissToast,
    openModal,
    closeModal,
    resetRunClean,
    markVrLastToFirstSwap,
    markPlayerCrossedFinish,
    markHitByEduroam,
    markHitByKlausuren,
    getRunSnapshot,
    isCurrentRunClean,
    claimRaceResultId
  }
}
