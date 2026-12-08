import { computed, ref, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type {
  LocalPlayerConfig,
  LocalPlayerHudState
} from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import type { AiBotConfig } from '~/components/Race/AiBotKarts.client.vue'
import type { LocalCupStanding } from '~/components/Race/LocalSplitscreenSetup.client.vue'
import { LOCAL_CONTROL_BINDINGS } from '~/composables/useCarControls'
import type { ControlBinding } from '~/composables/useCarControls'
import { refreshConnectedGamepads } from '~/composables/useGamepad'
import { pickRandomFunName } from '~/composables/usePlayerProfile'
import {
  AVATAR_FACES,
  DEFAULT_AVATAR,
  SUIT_COLOR_COMBOS
} from '~/types/avatar'
import type { FaceSoundEvent } from '~/types/avatar'
import { DEFAULT_KART_ID } from '~/types/car'
import type { CarData } from '~/types/car'
import type { CourseData } from '~/types/course'
import type { RaceResults } from '~/types/race'
import type { RaceSpeedClass } from '~/types/items'
import { AI_BOT_PRESETS } from '~/types/gameModes'
import type { ChaosRuleId, GameModeId } from '~/types/gameModes'
import { loadAndPreloadRaceAssets } from '~/utils/raceAssetLoader'

export const LOCAL_PLAYER_COLORS = ['#ffd60a', '#ff2e63', '#00e5ff', '#4ade80'] as const

export interface UseLocalSplitscreenOptions {
  selectedCourseId: Ref<string>
  loadedCourseData: Ref<CourseData | null>
  isPreparingRaceAssets: Ref<boolean>
  assetLoadProgress: Ref<{ done: number, total: number }>
  ensureCarLoaded: (kartId: string) => Promise<CarData>
  onPlayUiSelect: () => void
  onPlayUiBack: () => void
  onPlayCountdown: (isGo: boolean) => void
  onPlayFaceSound: (faceId: string, event: FaceSoundEvent) => void
  onShowCeremony: (results: RaceResults) => void
  onExitToLocalTab: () => void
}

/**
 * Orchestrates 2-4 player local couch splitscreen setup, input binding assignment,
 * countdown/clock lifecycle, asset preloading, and cumulative Couch Cup standings.
 */
export function useLocalSplitscreen(options: UseLocalSplitscreenOptions) {
  const localPlayers = ref<LocalPlayerConfig[]>([
    {
      id: 'local-p1',
      slotIndex: 0,
      name: 'Player 1',
      kartId: DEFAULT_KART_ID,
      avatar: { ...DEFAULT_AVATAR },
      binding: 'kb_wasd',
      badgeColor: LOCAL_PLAYER_COLORS[0]
    },
    {
      id: 'local-p2',
      slotIndex: 1,
      name: 'Player 2',
      kartId: DEFAULT_KART_ID,
      avatar: {
        faceId: AVATAR_FACES[1]?.id ?? DEFAULT_AVATAR.faceId,
        suitComboId: SUIT_COLOR_COMBOS[1]?.id ?? DEFAULT_AVATAR.suitComboId
      },
      binding: 'kb_arrows',
      badgeColor: LOCAL_PLAYER_COLORS[1]
    }
  ])

  const localSplitLayout2P = ref<'horizontal' | 'vertical'>('horizontal')
  const localSpeedClass = ref<RaceSpeedClass>('100cc')
  const localMirrored = ref(false)
  const localGameMode = ref<GameModeId>('grand_prix')
  const localChaosRules = ref<ChaosRuleId[]>([])
  const localBotCount = ref(0)

  const localBots = computed<AiBotConfig[]>(() => {
    const count = Math.max(0, Math.min(5, localBotCount.value))
    const baseGrid = localPlayers.value.length
    const list: AiBotConfig[] = []
    for (let i = 0; i < count; i++) {
      const preset = AI_BOT_PRESETS[i % AI_BOT_PRESETS.length]!
      list.push({
        id: `local-bot-${i + 1}`,
        name: preset.name,
        kartId: preset.kartId,
        avatar: { faceId: preset.faceId, suitComboId: preset.suitComboId },
        gridIndex: baseGrid + i,
        skill: preset.skill
      })
    }
    return list
  })

  function toggleLocalChaosRule(rule: ChaosRuleId) {
    options.onPlayUiSelect()
    if (localChaosRules.value.includes(rule)) {
      localChaosRules.value = localChaosRules.value.filter(r => r !== rule)
    } else {
      localChaosRules.value = [...localChaosRules.value, rule]
    }
  }
  const localRaceActive = ref(false)
  const localRaceId = ref('local-race-1')
  const localCanDrive = ref(false)
  const localCountdownLabel = ref<string | null>(null)
  const localFinishCountdownMs = ref<number | null>(null)
  const localRaceElapsedMs = ref(0)
  const localHuds = ref<LocalPlayerHudState[]>([])
  const localCupStandings = ref<LocalCupStanding[]>([])
  const lastLocalRaceResults = ref<RaceResults | null>(null)

  const timeouts: number[] = []
  let clockInterval: number | null = null
  let runStartAt = 0

  function clearTimers() {
    for (const id of timeouts) window.clearTimeout(id)
    timeouts.length = 0
    if (clockInterval !== null) {
      window.clearInterval(clockInterval)
      clockInterval = null
    }
  }

  function syncPlayerOneProfile(name: string, kartId: string, faceId: string, suitComboId: string) {
    const p1 = localPlayers.value[0]
    if (!p1) return
    if (name.trim()) p1.name = name.trim()
    p1.kartId = kartId
    p1.avatar = { faceId, suitComboId }
  }

  function pickNextUnusedBinding(): Exclude<ControlBinding, 'all'> {
    const used = new Set(localPlayers.value.map(p => p.binding))
    const padsCount = refreshConnectedGamepads().length
    const preferredOrder: Array<Exclude<ControlBinding, 'all'>> = padsCount >= 3
      ? ['gamepad_0', 'gamepad_1', 'gamepad_2', 'gamepad_3', 'kb_wasd', 'kb_arrows']
      : ['kb_wasd', 'kb_arrows', 'gamepad_0', 'gamepad_1', 'gamepad_2', 'gamepad_3']

    for (const b of preferredOrder) {
      if (!used.has(b)) return b
    }
    return LOCAL_CONTROL_BINDINGS[localPlayers.value.length % LOCAL_CONTROL_BINDINGS.length]!.id
  }

  function addLocalPlayer() {
    if (localPlayers.value.length >= 4) return
    const idx = localPlayers.value.length
    const face = AVATAR_FACES[idx % AVATAR_FACES.length] ?? AVATAR_FACES[0]!
    const suit = SUIT_COLOR_COMBOS[(idx * 2) % SUIT_COLOR_COMBOS.length] ?? SUIT_COLOR_COMBOS[0]!
    localPlayers.value.push({
      id: `local-p${idx + 1}-${Date.now()}`,
      slotIndex: idx,
      name: `Player ${idx + 1}`,
      kartId: DEFAULT_KART_ID,
      avatar: { faceId: face.id, suitComboId: suit.id },
      binding: pickNextUnusedBinding(),
      badgeColor: LOCAL_PLAYER_COLORS[idx] ?? '#00e5ff'
    })
    options.onPlayUiSelect()
    options.onPlayFaceSound(face.id, 'select')
  }

  function removeLocalPlayer(playerId: string) {
    if (localPlayers.value.length <= 2) return
    localPlayers.value = localPlayers.value
      .filter(p => p.id !== playerId)
      .map((p, idx) => ({
        ...p,
        slotIndex: idx,
        badgeColor: LOCAL_PLAYER_COLORS[idx] ?? '#00e5ff'
      }))
    options.onPlayUiBack()
  }

  function updateLocalPlayer(payload: { playerId: string, patch: Partial<LocalPlayerConfig> }) {
    const target = localPlayers.value.find(p => p.id === payload.playerId)
    if (!target) return
    Object.assign(target, payload.patch)
    if (payload.patch.binding || payload.patch.kartId || payload.patch.avatar) {
      options.onPlayUiSelect()
    }
  }

  function rollLocalPlayerName(playerId: string) {
    const target = localPlayers.value.find(p => p.id === playerId)
    if (!target) return
    target.name = pickRandomFunName(localPlayers.value.map(p => p.name))
    options.onPlayUiSelect()
  }

  function selectLocalPlayerFace(payload: { playerId: string, faceId: string }) {
    const target = localPlayers.value.find(p => p.id === payload.playerId)
    if (!target) return
    target.avatar = { ...target.avatar, faceId: payload.faceId }
    options.onPlayUiSelect()
    options.onPlayFaceSound(payload.faceId, 'select')
  }

  function autoAssignLocalInputs() {
    const padsCount = refreshConnectedGamepads().length
    const count = localPlayers.value.length
    let plan: Array<Exclude<ControlBinding, 'all'>>
    if (padsCount >= count) {
      plan = ['gamepad_0', 'gamepad_1', 'gamepad_2', 'gamepad_3']
    } else if (count === 4 && padsCount === 2) {
      plan = ['kb_wasd', 'kb_arrows', 'gamepad_0', 'gamepad_1']
    } else if (count === 3 && padsCount === 1) {
      plan = ['kb_wasd', 'kb_arrows', 'gamepad_0']
    } else {
      plan = ['kb_wasd', 'kb_arrows', 'gamepad_0', 'gamepad_1']
    }
    localPlayers.value.forEach((p, idx) => {
      p.binding = plan[idx] ?? 'gamepad_0'
    })
    options.onPlayUiSelect()
  }

  function launchCountdown() {
    clearTimers()
    localCanDrive.value = false
    localFinishCountdownMs.value = null
    localRaceElapsedMs.value = 0
    localCountdownLabel.value = '3'
    options.onPlayCountdown(false)

    timeouts.push(
      window.setTimeout(() => {
        localCountdownLabel.value = '2'
        options.onPlayCountdown(false)
      }, 1000),
      window.setTimeout(() => {
        localCountdownLabel.value = '1'
        options.onPlayCountdown(false)
      }, 2000),
      window.setTimeout(() => {
        localCountdownLabel.value = 'GO!'
        localCanDrive.value = true
        runStartAt = performance.now()
        clockInterval = window.setInterval(() => {
          localRaceElapsedMs.value = Math.max(0, Math.round(performance.now() - runStartAt))
        }, 60)
      }, 3000),
      window.setTimeout(() => {
        localCountdownLabel.value = null
      }, 3950)
    )
  }

  async function startLocalSplitscreenRace() {
    options.onPlayUiSelect()
    localPlayers.value.forEach((p, idx) => {
      if (!p.name.trim()) p.name = `Player ${idx + 1}`
    })

    localRaceActive.value = true
    localCanDrive.value = false
    localCountdownLabel.value = null
    localFinishCountdownMs.value = null
    localHuds.value = []
    options.isPreparingRaceAssets.value = true
    localRaceId.value = `local-race-${Date.now()}`

    try {
      options.loadedCourseData.value = await loadAndPreloadRaceAssets({
        courseId: options.selectedCourseId.value,
        kartIds: localPlayers.value.map(p => p.kartId),
        ensureCarLoaded: options.ensureCarLoaded,
        onProgress: (done, total) => {
          options.assetLoadProgress.value = { done, total }
        }
      })
    } finally {
      options.isPreparingRaceAssets.value = false
    }

    if (localRaceActive.value) {
      launchCountdown()
    }
  }

  function restartLocalSplitscreenRace() {
    options.onPlayUiSelect()
    localRaceId.value = `local-race-${Date.now()}`
    localHuds.value = []
    launchCountdown()
  }

  function exitLocalSplitscreenRace() {
    clearTimers()
    options.onPlayUiBack()
    localRaceActive.value = false
    localCanDrive.value = false
    localCountdownLabel.value = null
    localFinishCountdownMs.value = null
    options.onExitToLocalTab()
  }

  function handleLocalRaceComplete(results: RaceResults) {
    clearTimers()
    lastLocalRaceResults.value = results

    // MMS-Klausur is a standalone minigame graded by survival hold time — do not add GP Cup points!
    if (results.gameMode === 'mms_klausur') {
      options.onShowCeremony(results)
      return
    }

    const byId = new Map(localCupStandings.value.map(s => [s.playerId, { ...s }]))
    for (const entry of results.entries) {
      const cfg = localPlayers.value.find(p => p.id === entry.playerId)
      const existing = byId.get(entry.playerId)
      if (existing) {
        existing.name = entry.name
        existing.faceId = entry.avatar.faceId
        existing.points += entry.points
        existing.races += 1
        if (entry.position === 1) existing.wins += 1
        byId.set(entry.playerId, existing)
      } else {
        byId.set(entry.playerId, {
          playerId: entry.playerId,
          name: entry.name,
          faceId: entry.avatar.faceId,
          badgeColor: cfg?.badgeColor ?? '#ffd60a',
          points: entry.points,
          wins: entry.position === 1 ? 1 : 0,
          races: 1
        })
      }
    }
    localCupStandings.value = Array.from(byId.values()).sort(
      (a, b) => b.points - a.points || b.wins - a.wins
    )

    options.onShowCeremony(results)
  }

  function resetLocalCup() {
    localCupStandings.value = []
    lastLocalRaceResults.value = null
  }

  onUnmounted(() => {
    clearTimers()
  })

  return {
    localPlayers,
    localSplitLayout2P,
    localSpeedClass,
    localMirrored,
    localGameMode,
    localChaosRules,
    localBotCount,
    localBots,
    toggleLocalChaosRule,
    localRaceActive,
    localRaceId,
    localCanDrive,
    localCountdownLabel,
    localFinishCountdownMs,
    localRaceElapsedMs,
    localHuds,
    localCupStandings,
    lastLocalRaceResults,
    syncPlayerOneProfile,
    addLocalPlayer,
    removeLocalPlayer,
    updateLocalPlayer,
    rollLocalPlayerName,
    selectLocalPlayerFace,
    autoAssignLocalInputs,
    startLocalSplitscreenRace,
    restartLocalSplitscreenRace,
    exitLocalSplitscreenRace,
    handleLocalRaceComplete,
    resetLocalCup,
    clearTimers
  }
}
