<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { TresCanvas } from '@tresjs/core'
import { useMultiplayerSession } from '~/composables/useMultiplayerSession'
import { useVaultAuth } from '~/composables/useVaultAuth'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useGameMusic } from '~/composables/useGameMusic'
import { useGamepadMenuNav } from '~/composables/useGamepad'
import {
  addShowroomSwipeVelocity,
  triggerMobileVibration,
  useTouchControls
} from '~/composables/useTouchControls'
import {
  pickRandomFunName,
  usePlayerProfile
} from '~/composables/usePlayerProfile'
import { useLocalSplitscreen } from '~/composables/useLocalSplitscreen'
import { useRaceEventFeed } from '~/composables/useRaceEventFeed'
import { animatePop, animateStaggerIn, animateTabSweep } from '~/utils/uiMotion'
import { loadAndPreloadRaceAssets } from '~/utils/raceAssetLoader'
import CourseEditorCoursePlaytest from '~/components/CourseEditor/CoursePlaytest.client.vue'
import type { PlaytestHudState } from '~/components/CourseEditor/CoursePlaytest.client.vue'
import LocalSplitscreenPlaytest from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import type {
  LocalPlayerConfig,
  LocalPlayerHudState
} from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import type { ControlBinding } from '~/composables/useCarControls'
import DriverCheckInModal from '~/components/Menu/DriverCheckInModal.client.vue'
import ShowroomStage from '~/components/Menu/ShowroomStage.client.vue'
import LeaderboardPanel from '~/components/Menu/LeaderboardPanel.client.vue'
import PartyLobbyView from '~/components/Lobby/PartyLobbyView.client.vue'
import WaitingRoomView from '~/components/Lobby/WaitingRoomView.client.vue'
import OnlineRaceHud from '~/components/Race/OnlineRaceHud.client.vue'
import LocalSplitscreenSetup from '~/components/Race/LocalSplitscreenSetup.client.vue'
import LocalSplitscreenHud from '~/components/Race/LocalSplitscreenHud.client.vue'
import MinigameArenaPlaytest from '~/components/Minigames/MinigameArenaPlaytest.client.vue'
import type { MinigameSpectateInfo } from '~/components/Minigames/MinigameArenaPlaytest.client.vue'
import MinigameHud from '~/components/Minigames/MinigameHud.client.vue'
import VictoryCeremonyOverlay from '~/components/Race/VictoryCeremonyOverlay.client.vue'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import AchievementsButton from '~/components/Achievements/AchievementsButton.client.vue'
import { useAchievements } from '~/composables/useAchievements'
import {
  AVATAR_FACES,
  AVATAR_MODEL_URL,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection, FaceSoundEvent } from '~/types/avatar'
import { DEFAULT_KART_ID, createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { isCourseCompatibleWithMode } from '~/types/course'
import type { CourseData } from '~/types/course'
import { formatRaceTime } from '~/types/race'
import type { LobbyTauntPayload, RaceResults, SpectatorReactionPayload } from '~/types/race'
import { formatRaceEventMessage } from '~/types/items'
import type {
  RaceFeedEvent,
  RaceSpeedClass,
  TrackHazardEntry,
  VrTeleportBeamEffect
} from '~/types/items'
import { AI_BOT_PRESETS, GAME_MODES, isArenaMinigameMode } from '~/types/gameModes'
import type { ArenaMinigameModeId, ChaosRuleId, GameModeId, MmsKlausurState } from '~/types/gameModes'
import type { AnyMinigameState } from '~/minigames/types'
import type { AiBotConfig, AiBotSnapshotEntry } from '~/components/Race/AiBotKarts.client.vue'
import type { GhostFrame, GhostRecording, GhostSummary } from '~/types/ghost'
import { preloadAssets } from '~/utils/gltfCache'

interface CourseListSummary {
  id: string
  name: string
  laps: number
  supportedModes?: GameModeId[]
}

interface CarListSummary {
  id: string
  name: string
  archetype: string
}

type HomeTab = 'play' | 'local' | 'garage' | 'records'

const HOME_TABS: Array<{ id: HomeTab, label: string }> = [
  { id: 'play', label: 'Online' },
  { id: 'local', label: 'Local 2-4P' },
  { id: 'garage', label: 'Garage' },
  { id: 'records', label: 'Records' }
]

const menuRootRef = ref<HTMLElement | null>(null)
const panelAnimRef = ref<HTMLElement | null>(null)
const nameInputRef = ref<HTMLInputElement | null>(null)
const showroomRef = ref<InstanceType<typeof ShowroomStage> | null>(null)
const onlinePlaytestRef = ref<InstanceType<typeof CourseEditorCoursePlaytest> | null>(null)
const onlineSplitscreenPlaytestRef = ref<InstanceType<typeof LocalSplitscreenPlaytest> | null>(null)
const onlineMinigamePlaytestRef = ref<InstanceType<typeof MinigameArenaPlaytest> | null>(null)
const localMinigamePlaytestRef = ref<InstanceType<typeof MinigameArenaPlaytest> | null>(null)
const localMinigameState = ref<AnyMinigameState | null>(null)
const onlineHostMinigameState = ref<AnyMinigameState | null>(null)
const localMinigameSpectate = ref<Record<string, MinigameSpectateInfo>>({})
const onlineMinigameSpectate = ref<Record<string, MinigameSpectateInfo>>({})
const onlineSplitHuds = ref<LocalPlayerHudState[]>([])
const onlineLocalBindings = ref<Record<string, Exclude<ControlBinding, 'all'>>>({})
const spectatorHazards = ref<TrackHazardEntry[]>([])
const spectatorVrBeams = ref<VrTeleportBeamEffect[]>([])
const lastSpectatorReaction = ref<SpectatorReactionPayload | null>(null)
const lastLobbyTaunt = ref<LobbyTauntPayload | null>(null)
const offlineMmsState = ref<MmsKlausurState | null>(null)
const offlineBotSnapshots = ref<AiBotSnapshotEntry[]>([])
const onlineBotSnapshots = ref<AiBotSnapshotEntry[]>([])

const homeTab = ref<HomeTab>('play')
const lastTabDir = ref<-1 | 1>(1)
const nameNudge = ref(false)
const newSessionName = ref('Campus Duisburg Grand Prix')
const selectedHostGameMode = ref<GameModeId>('grand_prix')
const selectedCourseId = ref('mario-circuit-prototype')
const selectedSpeedClass = ref<RaceSpeedClass>('100cc')
const selectedMirrored = ref(false)
const ghostEnabled = ref(true)
const ghostSummaries = ref<GhostSummary[]>([])
const selectedGhostId = ref<string | null>(null)
const activeGhostRecording = ref<GhostRecording | null>(null)
const availableCourses = ref<CourseListSummary[]>([])
const hostCompatibleCourses = computed(() =>
  availableCourses.value.filter(c => isCourseCompatibleWithMode(c, selectedHostGameMode.value))
)
const availableCars = ref<CarListSummary[]>([])
const carsById = ref<Record<string, CarData>>({
  [DEFAULT_KART_ID]: createDefaultOfficeChairCar()
})

const loadedCourseData = ref<CourseData | null>(null)
const isPreparingRaceAssets = ref(false)
const assetLoadProgress = ref({ done: 0, total: 0 })
const preparedRaceId = ref<string | null>(null)
const leaderboardTab = ref<'overall' | 'tracks'>('overall')
const leaderboardCourseFilter = ref('mario-circuit-prototype')
const showLobbyCustomizer = ref(false)
const ceremonyResults = ref<RaceResults | null>(null)
const achievements = useAchievements()
const lastGhostBeatFlag = ref(false)

const handleSendLobbyChat = (text: string) => {
  sendChatMessage(text)
  void achievements.recordEvent({
    type: 'lobby_chat',
    displayName: playerName.value.trim() || 'Driver'
  })
}

const handleVoteKlausuraufsicht = (pollId: string, eventId: Parameters<typeof voteKlausuraufsicht>[1]) => {
  voteKlausuraufsicht(pollId, eventId)
  void achievements.recordEvent({
    type: 'spectator_vote',
    displayName: playerName.value.trim() || 'Driver'
  })
}

const evaluateResultsAchievements = (results: RaceResults | null) => {
  if (!results || !achievements.claimRaceResultId(results.raceId)) return
  const mode = results.gameMode || 'race'
  const isLocal = localRaceActive.value
  const localIds = isLocal
    ? localPlayers.value.map(p => p.id)
    : onlineSplitPlayers.value.length > 0
      ? onlineSplitPlayers.value.map(p => p.id)
      : (myPeerId.value ? [myPeerId.value] : [])

  const matchingEntries = results.entries.filter(e => localIds.includes(e.playerId))
  if (matchingEntries.length === 0) return

  const speedClass = isLocal ? localSpeedClass.value : activeOnlineSpeedClass.value
  const mirrored = isLocal ? localMirrored.value : activeOnlineMirrored.value
  const chaosCount = isLocal ? localChaosRules.value.length : activeOnlineChaosRules.value.length
  const runSnap = achievements.getRunSnapshot()
  const beatGhost = lastGhostBeatFlag.value
  lastGhostBeatFlag.value = false

  // Compute win margin ahead of 2nd place for Foto-Finish (< 500ms)
  const firstEntry = results.entries.find(e => e.position === 1 && e.finished && typeof e.timeMs === 'number')
  const secondEntry = results.entries.find(e => e.position === 2 && e.finished && typeof e.timeMs === 'number')
  const winMarginMs = firstEntry && secondEntry && firstEntry.timeMs !== null && secondEntry.timeMs !== null
    ? Math.max(0, secondEntry.timeMs - firstEntry.timeMs)
    : null

  const participantCount = results.entries.length
  if (participantCount < 2) return

  for (const entry of matchingEntries) {
    if (mode === 'race') {
      void achievements.recordEvent({
        type: 'race_finish',
        displayName: entry.name,
        participantCount,
        faceId: entry.avatar.faceId,
        position: entry.position,
        finished: entry.finished,
        speedClass,
        mirrored,
        chaosRuleCount: chaosCount,
        kartId: entry.kartId,
        cleanRun: runSnap.cleanRun,
        beatGhost,
        vrLastToFirstClutch: runSnap.vrLastToFirstClutch,
        winMarginMs: entry.position === 1 ? winMarginMs : null,
        raceRammbockHits: runSnap.raceRammbockHits,
        raceFantaSlips: runSnap.raceFantaSlips,
        hitByEduroam: runSnap.hitByEduroam,
        hitByKlausuren: runSnap.hitByKlausuren
      })
    } else if (mode === 'mms_klausur') {
      void achievements.recordEvent({
        type: 'mms_finish',
        displayName: entry.name,
        participantCount,
        faceId: entry.avatar.faceId,
        won: entry.position === 1,
        mmsHoldMs: entry.mmsHoldMs ?? entry.timeMs ?? undefined
      })
    } else {
      // Fallback for non-host online players finishing a minigame
      const st = room.value?.race?.minigameState
      const role = st?.kind === 'achtung_security'
        ? (st.guardId === entry.playerId ? 'guard' as const : 'hider' as const)
        : undefined
      const score = st && (st.kind === 'ects_jagd' || st.kind === 'hiwi_delivery')
        ? (st.scoresByPlayerId[entry.playerId] ?? 0)
        : undefined
      const koCount = st?.kind === 'le_sumo'
        ? (st.koCountByPlayerId[entry.playerId] ?? 0)
        : undefined
      const securityCaughtWithin60s = st?.kind === 'achtung_security' && st.guardId === entry.playerId
        ? st.caughtIds.filter(id => (st.survivalMsByPlayerId[id] ?? 999_999) <= 60_000).length
        : undefined
      const hiwiHoldMs = st?.kind === 'hiwi_delivery'
        ? (st.holdMsByPlayerId?.[entry.playerId] ?? 0)
        : undefined
      const hiwiMatchDurationMs = st?.kind === 'hiwi_delivery'
        ? (st.matchDurationMs ?? 90_000)
        : undefined
      const hiwiDeliveries = st?.kind === 'hiwi_delivery'
        ? (st.deliveriesByPlayerId[entry.playerId] ?? 0)
        : undefined
      const sumoFirstOutRounds = st?.kind === 'le_sumo'
        ? (st.firstOutCountByPlayerId?.[entry.playerId] ?? 0)
        : undefined
      void achievements.recordEvent({
        type: 'minigame_finish',
        displayName: entry.name,
        participantCount,
        faceId: entry.avatar.faceId,
        gameMode: mode,
        won: entry.position === 1,
        role,
        score,
        koCount,
        securityCaughtWithin60s,
        hiwiHoldMs,
        hiwiMatchDurationMs,
        hiwiDeliveries,
        sumoFirstOutRounds
      })
    }
  }
}

const raceHud = ref<PlaytestHudState>({
  lap: 1,
  totalLaps: 3,
  checkpointIndex: 0,
  totalCheckpoints: 3,
  surface: 'road',
  boostActive: false,
  heldItem: null,
  statusBanner: null,
  speedKmh: 0,
  position: 1,
  totalRacers: 1,
  bestLapMs: null,
  finished: false
})

// Core composables
const { lockVault } = useVaultAuth()
const gameMusic = useGameMusic()
const { playFaceSound } = useFaceSounds()
const { playCountdown, playAirhorn, playUiMove, playUiSelect, playUiTab, playUiBack } = useRaceAudio()
const { isTouchDevice, showTouchControls, toggleTouchControls } = useTouchControls()

const {
  playerName,
  hasConfirmedName,
  showNameCheckIn,
  selectedKartId,
  selectedAvatar,
  selectedSuitCombo,
  selectedFace,
  loadProfileFromStorage,
  saveProfileToStorage
} = usePlayerProfile()

const { events: raceEvents, pushEvent: pushRaceEvent, clearEvents: clearRaceEvents } = useRaceEventFeed()

const {
  isConnected,
  myPeerId,
  sessions,
  currentSessionId,
  currentSessionName,
  currentCourseId,
  room,
  isHost,
  roomPhase,
  myRoomPlayer,
  localPlayer,
  localOwnedPlayers,
  hostControlledBots,
  remotePlayers,
  chatMessages,
  initialHazards,
  leaderboard,
  countdownRemainingMs,
  raceEndRemainingMs,
  raceElapsedMs,
  errorMessage,
  refreshSessions,
  refreshLeaderboard,
  createSession,
  joinSession,
  leaveSession,
  addLocalGuest,
  removeLocalGuest,
  removeBot,
  sendChatMessage,
  sendLobbyTaunt,
  sendSpectatorReaction,
  voteKlausuraufsicht,
  sendMmsTagPass,
  sendMinigameStateSync,
  sendMinigameAction,
  sendMinigameImpulse,
  sendMinigameFinish,
  updateProfile,
  selectCourse,
  selectRaceSettings,
  setLobbySetup,
  startRace,
  notifyPlayerLoaded,
  sendRaceProgress,
  notifyPlayerFinished,
  returnToLobby,
  sendTransform,
  sendUseItem,
  sendRammbockHit,
  sendRaceEvent,
  sendHazardHit,
  onItemEffect,
  onVrTeleportSwap,
  onRaceEvent,
  onHazardSpawned,
  onHazardRemoved,
  onSpectatorReaction,
  onKlausuraufsichtEvent,
  onLobbyTaunt,
  onMinigameAction,
  onMinigameImpulse
} = useMultiplayerSession()

const ONLINE_SLOT_BADGE_COLORS = ['#ffd60a', '#00e5ff', '#ff2e63', '#4ade80'] as const
const ONLINE_BINDING_ORDER: Array<Exclude<ControlBinding, 'all'>> = [
  'kb_wasd',
  'kb_arrows',
  'gamepad_0',
  'gamepad_1',
  'gamepad_2',
  'gamepad_3'
]

watch(
  localOwnedPlayers,
  (owned) => {
    const next = { ...onlineLocalBindings.value }
    const activeIds = new Set(owned.map(p => p.id))
    let changed = false
    for (const key of Object.keys(next)) {
      if (!activeIds.has(key)) {
        delete next[key]
        changed = true
      }
    }
    const used = new Set(Object.values(next))
    for (const p of owned) {
      if (!next[p.id]) {
        const picked = ONLINE_BINDING_ORDER.find(b => !used.has(b)) ?? 'gamepad_0'
        next[p.id] = picked
        used.add(picked)
        changed = true
      }
    }
    if (changed) {
      onlineLocalBindings.value = next
    }
  },
  { immediate: true }
)

watch(
  initialHazards,
  (list) => {
    spectatorHazards.value = [...list]
  },
  { immediate: true }
)

const stopItemEffect = onItemEffect((eff) => {
  onlinePlaytestRef.value?.applyIncomingItemEffect(eff)
  onlineSplitscreenPlaytestRef.value?.applyIncomingItemEffect(eff)
})
const stopVrSwap = onVrTeleportSwap((swap) => {
  onlinePlaytestRef.value?.applyVrTeleportSwap(swap)
  onlineSplitscreenPlaytestRef.value?.applyVrTeleportSwap(swap)

  // Also show the 3D cyan teleport beam arc in live Spectator / Watch Mode!
  if (myRoomPlayer.value?.status === 'waiting') {
    const beamId = swap.beamId || `spec-vr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
    spectatorVrBeams.value = [
      ...spectatorVrBeams.value,
      {
        id: beamId,
        from: swap.fromPos,
        to: swap.toPos,
        createdAtMs: performance.now(),
        durationMs: 1450
      }
    ]
    window.setTimeout(() => {
      spectatorVrBeams.value = spectatorVrBeams.value.filter(b => b.id !== beamId)
    }, 1550)
  }
})
const stopRaceEvent = onRaceEvent((ev) => {
  pushRaceEvent(ev)
})
const stopHazardSpawn = onHazardSpawned((hazard) => {
  onlinePlaytestRef.value?.spawnTrackHazard(hazard)
  onlineSplitscreenPlaytestRef.value?.spawnTrackHazard(hazard)
  if (!spectatorHazards.value.some(h => h.id === hazard.id)) {
    spectatorHazards.value = [...spectatorHazards.value.slice(-13), hazard]
  }
})
const stopHazardRemove = onHazardRemoved((hazardId) => {
  onlinePlaytestRef.value?.removeTrackHazard(hazardId)
  onlineSplitscreenPlaytestRef.value?.removeTrackHazard(hazardId)
  spectatorHazards.value = spectatorHazards.value.filter(h => h.id !== hazardId)
})
const stopSpectatorReaction = onSpectatorReaction((reaction) => {
  lastSpectatorReaction.value = reaction
  if (reaction.emoji === '📣') {
    playAirhorn()
  }
  const targetSuffix = reaction.targetName ? ` (${reaction.targetName})` : ''
  pushRaceEvent({
    id: reaction.id,
    text: `${reaction.emoji} ${reaction.senderName}: ${reaction.label}${targetSuffix}`,
    badge: 'CROWD',
    icon: 'i-lucide-megaphone',
    accent: 'yellow',
    faceId: reaction.faceId
  })
})
const stopKlausuraufsicht = onKlausuraufsichtEvent((ev) => {
  onlinePlaytestRef.value?.applyKlausuraufsichtEvent(ev)
  onlineSplitscreenPlaytestRef.value?.applyKlausuraufsichtEvent(ev)
})
const stopLobbyTaunt = onLobbyTaunt((taunt) => {
  lastLobbyTaunt.value = taunt
  playFaceSound(taunt.faceId, taunt.soundEvent)
  if (taunt.senderId === myPeerId.value) {
    triggerMobileVibration(18)
  }
})
const stopMinigameAction = onMinigameAction((action) => {
  onlineMinigamePlaytestRef.value?.applyRemoteAction(action)
})
const stopMinigameImpulse = onMinigameImpulse((impulse) => {
  onlineMinigamePlaytestRef.value?.applyIncomingImpulse(impulse)
})

onUnmounted(() => {
  stopItemEffect()
  stopVrSwap()
  stopRaceEvent()
  stopHazardSpawn()
  stopHazardRemove()
  stopSpectatorReaction()
  stopKlausuraufsicht()
  stopLobbyTaunt()
  stopMinigameAction()
  stopMinigameImpulse()
})

const ensureCarLoaded = async (kartId: string): Promise<CarData> => {
  if (carsById.value[kartId]) {
    return carsById.value[kartId]!
  }
  try {
    const res = await $fetch<{ car: CarData }>(`/api/cars/${kartId}`)
    if (res?.car) {
      carsById.value = { ...carsById.value, [kartId]: res.car }
      return res.car
    }
  } catch {
    // Fallback to default kart if missing
  }
  const fallback = createDefaultOfficeChairCar()
  carsById.value = { ...carsById.value, [kartId]: fallback }
  return fallback
}

// Local 2-4P Splitscreen Session Manager
const {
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
  resetLocalCup
} = useLocalSplitscreen({
  selectedCourseId,
  loadedCourseData,
  isPreparingRaceAssets,
  assetLoadProgress,
  ensureCarLoaded,
  onPlayUiSelect: playUiSelect,
  onPlayUiBack: playUiBack,
  onPlayCountdown: playCountdown,
  onPlayFaceSound: (faceId, event) => playFaceSound(faceId, event),
  onShowCeremony: (results) => {
    ceremonyResults.value = results
    evaluateResultsAchievements(results)
  },
  onExitToLocalTab: () => {
    homeTab.value = 'local'
  }
})

const previewCarData = computed<CarData>(() => {
  return carsById.value[selectedKartId.value] ?? createDefaultOfficeChairCar()
})

const isInActiveRace = computed(() => {
  return (
    Boolean(currentSessionId.value)
    && roomPhase.value === 'racing'
    && myRoomPlayer.value?.status !== 'waiting'
  )
})

const onlineSplitPlayers = computed<LocalPlayerConfig[]>(() => {
  return localOwnedPlayers.value.map((p, idx) => ({
    id: p.id,
    slotIndex: idx,
    name: p.name,
    kartId: p.kartId || DEFAULT_KART_ID,
    avatar: {
      faceId: p.avatar?.faceId || AVATAR_FACES[0]!.id,
      suitComboId: p.avatar?.suitComboId || SUIT_COLOR_COMBOS[0]!.id
    },
    binding: onlineLocalBindings.value[p.id] ?? ONLINE_BINDING_ORDER[idx] ?? 'gamepad_0',
    badgeColor: ONLINE_SLOT_BADGE_COLORS[idx % ONLINE_SLOT_BADGE_COLORS.length]!
  }))
})

const onlineGridIndicesByPlayerId = computed<Record<string, number>>(() => {
  const map: Record<string, number> = {}
  const participants = room.value?.race?.participants ?? []
  participants.forEach((pid, idx) => {
    map[pid] = idx
  })
  for (const p of localOwnedPlayers.value) {
    if (typeof p.race?.gridIndex === 'number') {
      map[p.id] = p.race.gridIndex
    }
  }
  return map
})

const isOnlineSplitscreenRace = computed(() => {
  return isInActiveRace.value && onlineSplitPlayers.value.length > 1
})

const handleAddOnlineLocalGuest = () => {
  if (!currentSessionId.value || localOwnedPlayers.value.length >= 4) return
  const usedNames = (room.value?.players ?? []).map(p => p.name)
  const usedFaces = new Set(localOwnedPlayers.value.map(p => p.avatar?.faceId))
  const usedSuits = new Set(localOwnedPlayers.value.map(p => p.avatar?.suitComboId))
  const face = AVATAR_FACES.find(f => !usedFaces.has(f.id))
    ?? AVATAR_FACES[localOwnedPlayers.value.length % AVATAR_FACES.length]!
  const suit = SUIT_COLOR_COMBOS.find(s => !usedSuits.has(s.id))
    ?? SUIT_COLOR_COMBOS[localOwnedPlayers.value.length % SUIT_COLOR_COMBOS.length]!
  playUiSelect()
  playFaceSound(face.id, 'select')
  addLocalGuest({
    playerName: pickRandomFunName(usedNames),
    kartId: selectedKartId.value || DEFAULT_KART_ID,
    avatar: { faceId: face.id, suitComboId: suit.id },
    color: suit.suit1
  })
}

const handleRemoveOnlineLocalGuest = (playerId: string) => {
  playUiBack()
  removeLocalGuest(playerId)
}

const handleUpdateOnlineLocalGuest = (payload: {
  playerId: string
  playerName?: string
  kartId?: string
  avatar?: AvatarSelection
}) => {
  if (payload.avatar?.faceId) {
    playFaceSound(payload.avatar.faceId, 'select')
  }
  updateProfile({
    playerId: payload.playerId,
    playerName: payload.playerName,
    kartId: payload.kartId,
    avatar: payload.avatar,
    color: payload.avatar ? getSuitCombo(payload.avatar.suitComboId).suit1 : undefined
  })
}

const handleSetOnlineLocalBinding = (payload: {
  playerId: string
  binding: Exclude<ControlBinding, 'all'>
}) => {
  playUiSelect()
  onlineLocalBindings.value = {
    ...onlineLocalBindings.value,
    [payload.playerId]: payload.binding
  }
}

const desiredMusicMode = computed(() => {
  if (ceremonyResults.value) return 'finish' as const
  if (localRaceActive.value) {
    return localCanDrive.value ? ('race' as const) : ('countdown' as const)
  }
  if (!currentSessionId.value) return 'menu' as const
  if (roomPhase.value === 'lobby') return 'lobby' as const
  if (isInActiveRace.value) {
    const allFinished = isOnlineSplitscreenRace.value
      ? onlineSplitHuds.value.length > 0 && onlineSplitHuds.value.every(h => h.finished)
      : raceHud.value.finished
    if (allFinished) return 'finish' as const
    if ((countdownRemainingMs.value ?? 0) > 0) return 'countdown' as const
    return 'race' as const
  }
  if (roomPhase.value === 'racing' && myRoomPlayer.value?.status === 'waiting') {
    return 'race' as const
  }
  return 'lobby' as const
})

watch(
  desiredMusicMode,
  (mode) => {
    gameMusic.setMode(mode)
  },
  { immediate: true }
)

onUnmounted(() => {
  gameMusic.stop()
})

const statPercent = (val: number, max: number) => Math.max(12, Math.min(100, Math.round((val / max) * 100)))

const switchHomeTab = (target: HomeTab) => {
  if (homeTab.value === target) return
  const fromIdx = HOME_TABS.findIndex(t => t.id === homeTab.value)
  const toIdx = HOME_TABS.findIndex(t => t.id === target)
  lastTabDir.value = toIdx >= fromIdx ? 1 : -1
  homeTab.value = target
  playUiTab()
}

const cycleHomeTab = (delta: number) => {
  const idx = HOME_TABS.findIndex(t => t.id === homeTab.value)
  const next = (idx + delta + HOME_TABS.length) % HOME_TABS.length
  lastTabDir.value = delta >= 0 ? 1 : -1
  homeTab.value = HOME_TABS[next]!.id
  playUiTab()
  void nextTick(() => {
    menuRootRef.value?.querySelector<HTMLElement>('[data-gp-default="true"]')?.focus({ preventScroll: true })
  })
}

const { isGamepadConnected, gamepadName, activeInputMode } = useGamepadMenuNav({
  enabled: () =>
    roomPhase.value !== 'racing'
    && !localRaceActive.value
    && !ceremonyResults.value
    && !showNameCheckIn.value,
  containerRef: menuRootRef,
  onMove: () => playUiMove(),
  onPrevTab: () => {
    if (!currentSessionId.value) {
      cycleHomeTab(-1)
    } else if (roomPhase.value === 'lobby') {
      leaderboardTab.value = leaderboardTab.value === 'overall' ? 'tracks' : 'overall'
      playUiTab()
    }
  },
  onNextTab: () => {
    if (!currentSessionId.value) {
      cycleHomeTab(1)
    } else if (roomPhase.value === 'lobby') {
      leaderboardTab.value = leaderboardTab.value === 'overall' ? 'tracks' : 'overall'
      playUiTab()
    }
  },
  onBack: () => {
    if (!currentSessionId.value && homeTab.value !== 'play') {
      lastTabDir.value = -1
      homeTab.value = 'play'
      playUiBack()
      return
    }
    if (currentSessionId.value && roomPhase.value === 'lobby' && showLobbyCustomizer.value) {
      showLobbyCustomizer.value = false
      playUiBack()
      return
    }
    if (currentSessionId.value && roomPhase.value === 'lobby' && isHost.value && room.value?.setupOpen) {
      handleHostSetLobbySetup(false)
    }
  },
  onX: () => {
    if (!currentSessionId.value) {
      if (homeTab.value === 'play') {
        playUiSelect()
        refreshSessions()
      } else if (homeTab.value === 'records') {
        playUiSelect()
        refreshLeaderboard()
      } else if (homeTab.value === 'garage') {
        playFaceSound(selectedAvatar.faceId, 'select')
        showroomRef.value?.triggerDriverSlam(-6)
      }
    } else if (roomPhase.value === 'lobby') {
      playUiSelect()
      refreshLeaderboard()
    }
  },
  onY: () => {
    if (currentSessionId.value && roomPhase.value === 'lobby') {
      showLobbyCustomizer.value = !showLobbyCustomizer.value
      playUiTab()
    } else if (!currentSessionId.value) {
      switchHomeTab(homeTab.value === 'garage' ? 'play' : 'garage')
    }
  },
  onStart: () => {
    if (currentSessionId.value && roomPhase.value === 'lobby' && isHost.value) {
      if (!room.value?.setupOpen) {
        handleHostSetLobbySetup(true)
      } else {
        handleHostStartRace()
      }
    } else if (!currentSessionId.value && homeTab.value === 'play' && isConnected.value) {
      handleCreateSession()
    }
  }
})

const isTouchHudVisible = computed(() => showTouchControls.value && activeInputMode.value !== 'gamepad')

// Subtle tab & menu entrance animations
watch(homeTab, () => {
  void nextTick(() => {
    animateTabSweep(panelAnimRef.value, lastTabDir.value, 320)
    animateStaggerIn(panelAnimRef.value, '[data-anim-item]', {
      staggerMs: 36,
      distanceX: lastTabDir.value * 16,
      distanceY: 8
    })
  })
})

watch([currentSessionId, roomPhase], ([sid]) => {
  if (!sid) {
    void nextTick(() => {
      animateStaggerIn(menuRootRef.value, '[data-anim-item]', {
        staggerMs: 35,
        distanceX: 0,
        distanceY: 14
      })
    })
  }
})

// Data loading
const fetchAvailableCourses = async () => {
  try {
    const res = await $fetch<{ courses: CourseListSummary[] }>('/api/courses')
    availableCourses.value = res.courses
    const firstCourse = res.courses[0]
    if (firstCourse && !res.courses.some(c => c.id === selectedCourseId.value)) {
      selectedCourseId.value = firstCourse.id
      leaderboardCourseFilter.value = firstCourse.id
    }
  } catch {
    // Ignore on initial load
  }
}

const fetchAvailableCars = async () => {
  try {
    const res = await $fetch<{ cars: CarListSummary[] }>('/api/cars')
    availableCars.value = res.cars
    await Promise.all(
      res.cars.map(async (c) => {
        try {
          const detail = await $fetch<{ car: CarData }>(`/api/cars/${c.id}`)
          if (detail?.car) {
            carsById.value = { ...carsById.value, [c.id]: detail.car }
          }
        } catch {
          await ensureCarLoaded(c.id)
        }
      })
    )
    if (res.cars.length > 0 && !res.cars.some(c => c.id === selectedKartId.value)) {
      const preferred = res.cars.find(c => c.id === DEFAULT_KART_ID) ?? res.cars[0]!
      selectedKartId.value = preferred.id
    }
  } catch {
    availableCars.value = [{ id: DEFAULT_KART_ID, name: 'Office Chair', archetype: 'office_chair' }]
    selectedKartId.value = DEFAULT_KART_ID
  }
}

onMounted(async () => {
  loadProfileFromStorage()
  void preloadAssets([AVATAR_MODEL_URL], AVATAR_FACES.map(f => f.texture))
  await Promise.all([fetchAvailableCourses(), fetchAvailableCars()])
  void nextTick(() => {
    animateStaggerIn(menuRootRef.value, '[data-anim-item]', {
      staggerMs: 40,
      distanceX: 0,
      distanceY: 16
    })
  })
})

// Sync primary profile to storage, online room, and local P1
watch(
  [playerName, selectedKartId, () => selectedAvatar.faceId, () => selectedAvatar.suitComboId],
  ([name, kartId, faceId, suitComboId]) => {
    saveProfileToStorage()
    syncPlayerOneProfile(name, kartId, faceId, suitComboId)
    if (currentSessionId.value && roomPhase.value !== 'racing') {
      updateProfile({
        playerName: name.trim() || 'Driver',
        kartId,
        avatar: { faceId, suitComboId },
        color: selectedSuitCombo.value.suit1
      })
    }
  }
)

// Driver Name Check-In & Party Actions
const triggerNameNudge = (targetInput?: HTMLInputElement | null) => {
  nameNudge.value = false
  void nextTick(() => {
    nameNudge.value = true
    targetInput?.focus()
    window.setTimeout(() => {
      nameNudge.value = false
    }, 420)
  })
}

const pickRandomDriverName = (ev?: MouseEvent) => {
  playerName.value = pickRandomFunName([playerName.value])
  hasConfirmedName.value = true
  playUiSelect()
  triggerMobileVibration(14)
  animatePop(ev?.currentTarget as Element | null, 1.18)
  showroomRef.value?.triggerDriverSlam(-5)
}

const confirmNameCheckIn = () => {
  const clean = playerName.value.trim()
  if (!clean) {
    playUiBack()
    triggerNameNudge()
    return
  }
  playerName.value = clean
  hasConfirmedName.value = true
  showNameCheckIn.value = false
  saveProfileToStorage()
  playUiSelect()
  playFaceSound(selectedAvatar.faceId, 'select')
  addShowroomSwipeVelocity(0.36)
  showroomRef.value?.triggerDriverSlam(-8)
  showroomRef.value?.triggerFlash(480)
}

const triggerPartyTaunt = (ev?: MouseEvent) => {
  const events: Array<'select' | 'boost' | 'win'> = ['select', 'boost', 'win']
  const picked = events[Math.floor(Math.random() * events.length)]!
  animatePop(ev?.currentTarget as Element | null, 1.16)
  if (currentSessionId.value && roomPhase.value === 'lobby' && isConnected.value) {
    // Broadcast to the whole online lobby so EVERY player hears the honk/voice line & sees the 3D kart hop!
    sendLobbyTaunt(picked)
    void achievements.recordEvent({
      type: 'lobby_honk',
      displayName: playerName.value.trim() || 'Driver'
    })
    return
  }
  playFaceSound(selectedAvatar.faceId, picked)
  triggerMobileVibration(18)
  addShowroomSwipeVelocity(0.42)
  showroomRef.value?.triggerDriverSlam(-8)
  showroomRef.value?.triggerFlash(420)
}

const randomizeLook = (ev?: MouseEvent) => {
  const face = AVATAR_FACES[Math.floor(Math.random() * AVATAR_FACES.length)] ?? AVATAR_FACES[0]!
  const suit = SUIT_COLOR_COMBOS[Math.floor(Math.random() * SUIT_COLOR_COMBOS.length)] ?? SUIT_COLOR_COMBOS[0]!
  selectedAvatar.faceId = face.id
  selectedAvatar.suitComboId = suit.id
  if (availableCars.value.length > 0) {
    selectedKartId.value = availableCars.value[Math.floor(Math.random() * availableCars.value.length)]!.id
  }
  playUiSelect()
  playFaceSound(face.id, 'select')
  addShowroomSwipeVelocity(0.5)
  animatePop(ev?.currentTarget as Element | null, 1.16)
  showroomRef.value?.triggerDriverSlam(-8)
  showroomRef.value?.triggerKartSlam()
  showroomRef.value?.triggerFlash(460)
}

const selectFace = (faceId: string, ev?: MouseEvent) => {
  selectedAvatar.faceId = faceId
  playUiSelect()
  triggerMobileVibration(14)
  playFaceSound(faceId, 'select')
  animatePop(ev?.currentTarget as Element | null, 1.18)
  showroomRef.value?.triggerDriverSlam(-6)
  showroomRef.value?.triggerFlash(420)
}

const selectSuitCombo = (comboId: string, ev?: MouseEvent) => {
  selectedAvatar.suitComboId = comboId
  playUiSelect()
  triggerMobileVibration(12)
  animatePop(ev?.currentTarget as Element | null, 1.24)
  showroomRef.value?.triggerFlash(380)
}

const selectKart = (kartId: string, ev?: MouseEvent) => {
  selectedKartId.value = kartId
  playUiSelect()
  triggerMobileVibration(16)
  animatePop(ev?.currentTarget as Element | null, 1.07)
  showroomRef.value?.triggerKartSlam()
  showroomRef.value?.triggerFlash(420)
}

// Online session watchers & handlers
const activeOnlineSpeedClass = computed<RaceSpeedClass>(
  () => room.value?.race?.speedClass ?? room.value?.speedClass ?? selectedSpeedClass.value
)
const activeOnlineMirrored = computed<boolean>(
  () => room.value?.race?.mirrored ?? room.value?.mirrored ?? selectedMirrored.value
)
const activeOnlineGameMode = computed<GameModeId>(
  () => room.value?.race?.gameMode ?? room.value?.gameMode ?? 'grand_prix'
)
const activeOnlineChaosRules = computed<ChaosRuleId[]>(
  () => room.value?.race?.chaosRules ?? room.value?.chaosRules ?? []
)
const onlineBotCount = computed<number>(
  () => room.value?.botCount ?? 0
)
const onlineMmsState = computed<MmsKlausurState | null>(
  () => room.value?.race?.mmsState ?? null
)
const onlineMmsHolderName = computed<string | null>(() => {
  const holderId = onlineMmsState.value?.holderId
  if (!holderId || !room.value) return null
  return room.value.players.find(p => p.id === holderId)?.name ?? null
})
const offlineMmsHolderName = computed<string | null>(() => {
  const holderId = offlineMmsState.value?.holderId
  if (!holderId) return null
  return localPlayers.value.find(p => p.id === holderId)?.name
    ?? localBots.value.find(b => b.id === holderId)?.name
    ?? null
})
const onlineHostAiBots = computed<AiBotConfig[]>(() => {
  if (!isHost.value) return []
  const participants = room.value?.race?.participants ?? []
  return hostControlledBots.value.map((bot, idx) => {
    const pIdx = participants.indexOf(bot.id)
    const preset = AI_BOT_PRESETS[idx % AI_BOT_PRESETS.length]!
    return {
      id: bot.id,
      name: bot.name,
      kartId: bot.kartId || DEFAULT_KART_ID,
      avatar: bot.avatar,
      gridIndex: bot.race?.gridIndex ?? (pIdx >= 0 ? pIdx : idx + 1),
      skill: preset.skill
    }
  })
})
const isSoloOnlineRace = computed(() => {
  if (activeOnlineGameMode.value !== 'grand_prix') return false
  if (!room.value?.race) return (room.value?.players.length ?? 1) <= 1
  return room.value.race.participants.length <= 1
})
const activeRaceGhost = computed<GhostRecording | null>(() => {
  if (!ghostEnabled.value || !isSoloOnlineRace.value) return null
  return activeGhostRecording.value
})

const fetchCourseGhosts = async (
  courseId: string,
  speedClass: RaceSpeedClass,
  mirrored: boolean,
  ghostId?: string | null
) => {
  if (!courseId) return
  try {
    const res = await $fetch<{ ghost: GhostRecording | null, summaries: GhostSummary[] }>(
      `/api/ghosts/${encodeURIComponent(courseId)}`,
      {
        query: {
          speedClass,
          mirrored: String(mirrored),
          ...(ghostId ? { ghostId } : {})
        }
      }
    )
    ghostSummaries.value = res.summaries || []
    activeGhostRecording.value = res.ghost || null
    if (res.ghost?.kartId) {
      void ensureCarLoaded(res.ghost.kartId)
    }
  } catch {
    ghostSummaries.value = []
    activeGhostRecording.value = null
  }
}

watch(
  [
    () => room.value?.selectedCourseId || selectedCourseId.value,
    activeOnlineSpeedClass,
    activeOnlineMirrored,
    selectedGhostId
  ],
  ([courseId, sc, mir, gId]) => {
    void fetchCourseGhosts(courseId, sc, mir, gId)
  },
  { immediate: true }
)

watch(
  () => room.value?.selectedCourseId,
  (courseId) => {
    if (courseId) {
      selectedCourseId.value = courseId
      leaderboardCourseFilter.value = courseId
    }
  },
  { immediate: true }
)

watch(
  [() => room.value?.speedClass, () => room.value?.mirrored],
  ([sc, mir]) => {
    if (sc) selectedSpeedClass.value = sc
    if (typeof mir === 'boolean') selectedMirrored.value = mir
  },
  { immediate: true }
)

watch(
  () => room.value?.lastResults?.raceId,
  (raceId, prevRaceId) => {
    if (!raceId || raceId === prevRaceId || !room.value?.lastResults) return
    if (Date.now() - (room.value.lastResults.finishedAt || 0) < 20_000) {
      ceremonyResults.value = room.value.lastResults
      evaluateResultsAchievements(room.value.lastResults)
    }
  }
)

watch([isInActiveRace, currentSessionId], ([racing, sessionId], [, prevSessionId]) => {
  if (localRaceActive.value) return
  if (racing || (prevSessionId && !sessionId)) {
    ceremonyResults.value = null
    onlineSplitHuds.value = []
    onlineHostMinigameState.value = null
    spectatorVrBeams.value = []
    lastSpectatorReaction.value = null
    clearRaceEvents()
  }
})

watch(localRaceActive, () => {
  offlineMmsState.value = null
  localMinigameState.value = null
  offlineBotSnapshots.value = []
  clearRaceEvents()
})

watch(
  [
    () => room.value?.phase,
    () => room.value?.race?.raceId,
    () => room.value?.race?.courseId,
    () => myRoomPlayer.value?.status
  ],
  async ([phase, raceId, raceCourseId, myStatus]) => {
    if (phase !== 'racing' || !raceId) {
      preparedRaceId.value = null
      isPreparingRaceAssets.value = false
      return
    }
    if (preparedRaceId.value === raceId && loadedCourseData.value) return

    isPreparingRaceAssets.value = true
    try {
      const targetCourseId = raceCourseId || currentCourseId.value || 'mario-circuit-prototype'
      const raceSpeedClass = room.value?.race?.speedClass ?? selectedSpeedClass.value
      const raceMirrored = room.value?.race?.mirrored ?? selectedMirrored.value
      await fetchCourseGhosts(targetCourseId, raceSpeedClass, raceMirrored, selectedGhostId.value)

      const ghostKartIds = activeGhostRecording.value?.kartId ? [activeGhostRecording.value.kartId] : []
      loadedCourseData.value = await loadAndPreloadRaceAssets({
        courseId: targetCourseId,
        kartIds: [selectedKartId.value, ...(room.value?.players.map(p => p.kartId) ?? []), ...ghostKartIds],
        ensureCarLoaded,
        onProgress: (done, total) => {
          assetLoadProgress.value = { done, total }
        }
      })
      preparedRaceId.value = raceId
    } finally {
      isPreparingRaceAssets.value = false
    }

    if (myStatus === 'racing') {
      notifyPlayerLoaded()
    }
  },
  { immediate: true }
)

const handleLockVault = async () => {
  gameMusic.stop()
  await lockVault()
}

const handleCreateSession = () => {
  const cleanName = playerName.value.trim()
  if (!cleanName) {
    playUiBack()
    triggerNameNudge(nameInputRef.value)
    return
  }
  const compat = hostCompatibleCourses.value
  const courseToUse = compat.some(c => c.id === selectedCourseId.value)
    ? selectedCourseId.value
    : compat[0]?.id || selectedCourseId.value
  hasConfirmedName.value = true
  playUiSelect()
  createSession(
    newSessionName.value.trim() || `Grand Prix #${sessions.value.length + 1}`,
    cleanName,
    selectedSuitCombo.value.suit1,
    courseToUse,
    selectedKartId.value,
    { ...selectedAvatar },
    selectedSpeedClass.value,
    selectedMirrored.value,
    selectedHostGameMode.value
  )
}

const handleSelectHostDraftGameMode = (mode: GameModeId) => {
  selectedHostGameMode.value = mode
  playUiSelect()
  const compat = availableCourses.value.filter(c => isCourseCompatibleWithMode(c, mode))
  if (compat.length > 0 && !compat.some(c => c.id === selectedCourseId.value)) {
    selectedCourseId.value = compat[0]!.id
  }
}

const handleSelectLocalGameMode = (mode: GameModeId) => {
  localGameMode.value = mode
  playUiSelect()
  const compat = availableCourses.value.filter(c => isCourseCompatibleWithMode(c, mode))
  if (compat.length > 0 && !compat.some(c => c.id === selectedCourseId.value)) {
    selectedCourseId.value = compat[0]!.id
  }
}

const handleJoinSession = (sessionId: string) => {
  const cleanName = playerName.value.trim()
  if (!cleanName) {
    playUiBack()
    triggerNameNudge(nameInputRef.value)
    return
  }
  hasConfirmedName.value = true
  playUiSelect()
  joinSession(
    sessionId,
    cleanName,
    selectedSuitCombo.value.suit1,
    selectedKartId.value,
    { ...selectedAvatar }
  )
}

const handleHostSelectCourse = (courseId: string, ev?: MouseEvent) => {
  selectedCourseId.value = courseId
  leaderboardCourseFilter.value = courseId
  selectedGhostId.value = null
  playUiSelect()
  animatePop(ev?.currentTarget as Element | null, 1.05)
  if (isHost.value) {
    selectCourse(courseId)
  }
}

const handleHostSelectSpeedClass = (speedClass: RaceSpeedClass) => {
  selectedSpeedClass.value = speedClass
  selectedGhostId.value = null
  playUiSelect()
  if (isHost.value) {
    selectRaceSettings({ speedClass })
  }
}

const handleHostToggleMirrored = () => {
  selectedMirrored.value = !selectedMirrored.value
  selectedGhostId.value = null
  playUiSelect()
  if (isHost.value) {
    selectRaceSettings({ mirrored: selectedMirrored.value })
  }
}

const handleHostSelectGameMode = (mode: GameModeId) => {
  playUiSelect()
  if (isHost.value) {
    selectRaceSettings({ gameMode: mode })
    const compat = availableCourses.value.filter(c => isCourseCompatibleWithMode(c, mode))
    const currentId = room.value?.selectedCourseId || selectedCourseId.value
    if (compat.length > 0 && !compat.some(c => c.id === currentId)) {
      selectedCourseId.value = compat[0]!.id
      selectCourse(compat[0]!.id)
    }
  }
}

const handleHostToggleChaosRule = (rule: ChaosRuleId) => {
  playUiSelect()
  if (!isHost.value) return
  const current = activeOnlineChaosRules.value
  const next = current.includes(rule)
    ? current.filter(r => r !== rule)
    : [...current, rule]
  selectRaceSettings({ chaosRules: next })
}

const handleHostSetBotCount = (count: number) => {
  playUiSelect()
  if (isHost.value) {
    selectRaceSettings({ botCount: count })
  }
}

const handleHostRemoveBot = (botId: string) => {
  playUiBack()
  if (isHost.value) {
    removeBot(botId)
  }
}

const handleHostSetLobbySetup = (open: boolean) => {
  if (!isHost.value) return
  if (open) {
    playUiSelect()
  } else {
    playUiBack()
  }
  setLobbySetup(open)
}

// Keep all kart 3D definitions loaded for players & bots in the 3D LE Lobby Arena!
watch(
  () => room.value?.players.map(p => p.kartId).join('|') ?? '',
  () => {
    const players = room.value?.players ?? []
    for (const p of players) {
      if (p.kartId) void ensureCarLoaded(p.kartId)
    }
  },
  { immediate: true }
)

const handleOnlineRaceEvent = (ev: Omit<RaceFeedEvent, 'createdAt'>) => {
  pushRaceEvent(ev)
  if (currentSessionId.value) {
    sendRaceEvent(ev)
  }
}

const handleOnlineRaceFinish = async (payload: {
  timeMs: number
  bestLapMs: number | null
  ghostFrames: GhostFrame[]
}) => {
  notifyPlayerFinished(payload.timeMs, payload.bestLapMs)

  const courseId = room.value?.race?.courseId || currentCourseId.value || selectedCourseId.value
  const sc = activeOnlineSpeedClass.value
  const mir = activeOnlineMirrored.value
  const prevGhostMs = activeGhostRecording.value?.timeMs ?? null
  if (prevGhostMs !== null && payload.timeMs > 0 && payload.timeMs < prevGhostMs) {
    lastGhostBeatFlag.value = true
  }
  if (payload.ghostFrames.length >= 10 && courseId) {
    try {
      const res = await $fetch<{ saved: boolean, isRecord: boolean, ghost: GhostRecording | null, summaries: GhostSummary[] }>(
        `/api/ghosts/${encodeURIComponent(courseId)}`,
        {
          method: 'POST',
          body: {
            speedClass: sc,
            mirrored: mir,
            playerName: playerName.value.trim() || 'Driver',
            kartId: selectedKartId.value,
            avatar: { ...selectedAvatar },
            timeMs: payload.timeMs,
            bestLapMs: payload.bestLapMs,
            frames: payload.ghostFrames
          }
        }
      )
      ghostSummaries.value = res.summaries || ghostSummaries.value
      if (res.ghost) {
        activeGhostRecording.value = res.ghost
      }
      if (res.isRecord) {
        pushRaceEvent({
          id: `ghost-rec-${Date.now()}`,
          text: formatRaceEventMessage('ghostNewRecord', {
            actor: playerName.value.trim() || 'Driver',
            time: formatRaceTime(payload.timeMs)
          }),
          badge: 'NEW GHOST #1',
          icon: 'i-lucide-ghost',
          accent: 'cyan',
          faceId: selectedAvatar.faceId
        })
      }
    } catch {
      // Ignore ghost upload errors
    }
  }
}

const handleHostStartRace = () => {
  if (!isHost.value) return
  playUiSelect()
  clearRaceEvents()
  startRace(selectedCourseId.value)
}

const handleCeremonyClose = () => {
  ceremonyResults.value = null
  if (localRaceActive.value) {
    exitLocalSplitscreenRace()
  }
}

const onlineMinigameState = computed<AnyMinigameState | null>(() =>
  isHost.value ? onlineHostMinigameState.value : (room.value?.race?.minigameState ?? null)
)

const localPlayerNamesById = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const p of localPlayers.value) map[p.id] = p.name
  for (const b of localBots.value) map[b.id] = b.name
  return map
})

const onlinePlayerNamesById = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const p of room.value?.players ?? []) map[p.id] = p.name
  return map
})

const onlineMinigamePlayers = computed<LocalPlayerConfig[]>(() => {
  if (onlineSplitPlayers.value.length > 0) return onlineSplitPlayers.value
  return [{
    id: myPeerId.value || 'local',
    slotIndex: 0,
    name: playerName.value.trim() || 'Driver',
    kartId: selectedKartId.value,
    avatar: { ...selectedAvatar },
    binding: 'kb_wasd',
    badgeColor: '#ffd60a'
  }]
})

const handleOnlineMinigameStateUpdate = (state: AnyMinigameState) => {
  onlineHostMinigameState.value = state
  if (isHost.value) {
    sendMinigameStateSync(state)
  }
}

const handleOnlineMinigameComplete = (results: RaceResults) => {
  if (isHost.value) {
    sendMinigameFinish(results)
  }
}

const canDriveNow = computed(() => {
  if (roomPhase.value !== 'racing') return false
  if (myRoomPlayer.value?.status !== 'racing') return false
  if (room.value?.race?.status !== 'running') return false
  if (countdownRemainingMs.value !== null && countdownRemainingMs.value > 0) return false
  return true
})

const countdownLabel = computed<string | null>(() => {
  if (roomPhase.value !== 'racing') return null
  if (room.value?.race?.status === 'loading') {
    const total = room.value.race.participants.length
    const ready = room.value.players.filter(p => p.race?.loaded).length
    return `GRID READY ${ready}/${total}`
  }
  const rem = countdownRemainingMs.value
  if (rem === null) return null
  if (rem > 2700) return '3'
  if (rem > 1700) return '2'
  if (rem > 700) return '1'
  if (rem > -900) return 'GO!'
  return null
})

watch(countdownLabel, (val, prev) => {
  if (!val || val === prev) return
  if (val === '3' || val === '2' || val === '1') {
    playCountdown(false)
  }
})

const courseNameById = (courseId?: string | null) => {
  if (!courseId) return 'Mario Circuit Prototype'
  return availableCourses.value.find(c => c.id === courseId)?.name || courseId
}

const carNameById = (kartId?: string | null) => {
  if (!kartId) return 'Office Chair'
  return availableCars.value.find(c => c.id === kartId)?.name || carsById.value[kartId]?.meta.name || kartId
}

const waitingRacersStandings = computed(() => {
  if (!room.value) return []
  return room.value.players
    .filter(p => p.status === 'racing')
    .sort((a, b) => {
      if (a.race?.finished && b.race?.finished) {
        return (a.race.finishTimeMs ?? 0) - (b.race.finishTimeMs ?? 0)
      }
      if (a.race?.finished) return -1
      if (b.race?.finished) return 1
      const lapDiff = (b.race?.lap ?? 1) - (a.race?.lap ?? 1)
      if (lapDiff !== 0) return lapDiff
      return (b.race?.checkpoint ?? 0) - (a.race?.checkpoint ?? 0)
    })
})
</script>

<template>
  <div
    ref="menuRootRef"
    class="racing-bg min-h-screen text-white"
  >
    <!-- 0. FIRST-TIME DRIVER CHECK-IN MODAL -->
    <DriverCheckInModal
      :open="showNameCheckIn && !currentSessionId && !localRaceActive"
      :model-value="playerName"
      :face-id="selectedAvatar.faceId"
      :name-nudge="nameNudge"
      @update:model-value="playerName = $event"
      @select-face="selectFace"
      @roll-name="pickRandomDriverName"
      @confirm="confirmNameCheckIn"
    />

    <!-- Global Offline Warning Banner when disconnected mid-session -->
    <ClientOnly>
      <div
        v-if="!isConnected && currentSessionId && !localRaceActive"
        class="fixed top-3 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 border-2 border-[#04060f] bg-[#ff2e63] px-4 py-1.5 text-xs font-extrabold text-white shadow-[4px_4px_0_#04060f]"
      >
        <UIcon
          name="i-lucide-wifi-off"
          class="size-4 shrink-0 animate-pulse text-[#ffd60a]"
        />
        <span>Connection lost &mdash; reconnecting to server&hellip;</span>
      </div>
    </ClientOnly>

    <!-- 1. ACTIVE LOCAL MULTIPLAYER (2-4P SPLITSCREEN) 3D RACE -->
    <div
      v-if="localRaceActive"
      class="relative h-screen w-full overflow-hidden bg-[#0b0e1f]"
    >
      <div
        v-if="isPreparingRaceAssets || !loadedCourseData"
        class="flex h-full flex-col items-center justify-center gap-3 text-white"
      >
        <div class="party-rainbow-bar h-2 w-56" />
        <p class="font-display text-4xl font-black tracking-wider uppercase italic">
          Loading {{ courseNameById(selectedCourseId) }}
        </p>
        <p class="font-mono text-xs font-extrabold text-[#00e5ff] uppercase">
          {{ localPlayers.length }}-Player Splitscreen
          <span v-if="assetLoadProgress.total > 0">
            &bull; {{ assetLoadProgress.done }}/{{ assetLoadProgress.total }} assets
          </span>
        </p>
      </div>

      <!-- 1A. Local Splitscreen Modular Arena Minigames (Workday, Security, HiWi Vision Pro, ECTS, Prüfungsamt, Sumo) -->
      <template v-else-if="isArenaMinigameMode(localGameMode)">
        <MinigameHud
          :game-mode="(localGameMode as ArenaMinigameModeId)"
          :course-name="loadedCourseData.meta.name"
          :players="localPlayers"
          :all-player-names-by-id="localPlayerNamesById"
          :state="localMinigameState"
          :spectate-by-player-id="localMinigameSpectate"
          :countdown-label="localCountdownLabel"
          :race-events="raceEvents"
          :split-layout2-p="localSplitLayout2P"
          @restart="localMinigameState = null; localMinigameSpectate = {}; clearRaceEvents(); restartLocalSplitscreenRace()"
          @exit="exitLocalSplitscreenRace"
          @cycle-spectate="localMinigamePlaytestRef?.cycleSpectateTarget($event.playerId, $event.dir)"
        >
          <div
            class="h-full w-full"
            :class="localMirrored ? '-scale-x-100' : ''"
          >
            <ClientOnly>
              <TresCanvas
                :key="`local-mg-${localRaceId}`"
                shadows
              >
                <Suspense>
                  <MinigameArenaPlaytest
                    ref="localMinigamePlaytestRef"
                    :course="loadedCourseData"
                    :game-mode="(localGameMode as ArenaMinigameModeId)"
                    :players="localPlayers"
                    :ai-bots="localBots"
                    :cars-by-id="carsById"
                    :can-drive="localCanDrive"
                    :split-layout2-p="localSplitLayout2P"
                    :speed-class="localSpeedClass"
                    :mirrored="localMirrored"
                    :chaos-rules="localChaosRules"
                    :race-id="localRaceId"
                    @state-update="localMinigameState = $event"
                    @spectate-update="localMinigameSpectate = $event"
                    @race-complete="handleLocalRaceComplete"
                    @race-event="pushRaceEvent($event)"
                  />
                </Suspense>
              </TresCanvas>
            </ClientOnly>
          </div>
        </MinigameHud>
      </template>

      <template v-else>
        <LocalSplitscreenHud
          :course="loadedCourseData"
          :players="localPlayers"
          :huds="localHuds"
          :course-name="loadedCourseData.meta.name"
          :total-laps="Math.max(1, loadedCourseData.meta.laps || 3)"
          :split-layout2-p="localSplitLayout2P"
          :speed-class="localSpeedClass"
          :mirrored="localMirrored"
          :game-mode="localGameMode"
          :mms-state="offlineMmsState"
          :mms-holder-name="offlineMmsHolderName"
          :bots="offlineBotSnapshots"
          :countdown-label="localCountdownLabel"
          :finish-countdown-ms="localFinishCountdownMs"
          :race-elapsed-ms="localRaceElapsedMs"
          :race-events="raceEvents"
          @restart="offlineMmsState = null; clearRaceEvents(); restartLocalSplitscreenRace()"
          @exit="exitLocalSplitscreenRace"
        >
          <div
            class="h-full w-full"
            :class="localMirrored ? '-scale-x-100' : ''"
          >
            <ClientOnly>
              <TresCanvas
                :key="localRaceId"
                shadows
              >
                <Suspense>
                  <LocalSplitscreenPlaytest
                    :course="loadedCourseData"
                    :players="localPlayers"
                    :cars-by-id="carsById"
                    :can-drive="localCanDrive"
                    :split-layout2-p="localSplitLayout2P"
                    :speed-class="localSpeedClass"
                    :mirrored="localMirrored"
                    :game-mode="localGameMode"
                    :chaos-rules="localChaosRules"
                    :ai-bots="localBots"
                    :race-id="localRaceId"
                    @huds-update="localHuds = $event"
                    @finish-countdown="localFinishCountdownMs = $event"
                    @race-complete="handleLocalRaceComplete"
                    @race-event="pushRaceEvent($event)"
                    @mms-state-update="offlineMmsState = $event"
                    @bots-snapshot="offlineBotSnapshots = $event"
                  />
                </Suspense>
              </TresCanvas>
            </ClientOnly>
          </div>
        </LocalSplitscreenHud>
      </template>
    </div>

    <!-- 2. MAIN MENU: Online, Local 2-4P Splitscreen, Garage & Records -->
    <div
      v-else-if="!currentSessionId"
      class="flex min-h-screen flex-col"
    >
      <header class="border-b-2 border-[#2b3663] bg-[#0e1228]">
        <div class="party-rainbow-bar h-1.5 w-full" />
        <div class="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-4 px-5 py-3">
          <div class="flex items-center gap-3">
            <span class="checkered-bar inline-block h-8 w-3.5 -skew-x-12 border-2 border-[#04060f] shadow-[3px_3px_0_#04060f]" />
            <h1 class="font-display flex items-center gap-1.5 text-3xl leading-none font-black tracking-wider text-white uppercase italic drop-shadow-[3px_3px_0_#04060f]">
              <span>SUPER</span>
              <span class="text-[#ffd60a]">MARIUS</span>
              <span class="-skew-x-10 border-2 border-[#04060f] bg-[#ff2e63] px-2 py-0.5 text-2xl text-white shadow-[3px_3px_0_#04060f]">
                <span class="inline-block skew-x-10">KART</span>
              </span>
            </h1>
          </div>

          <nav class="flex items-center gap-2">
            <span
              v-if="isGamepadConnected"
              class="gp-glyph gp-bumper mr-1"
            >LB</span>
            <button
              v-for="tab in HOME_TABS"
              :key="tab.id"
              type="button"
              data-gp-item
              class="font-display relative -skew-x-10 cursor-pointer border-2 px-5 py-1.5 text-lg font-black tracking-wider uppercase transition-all duration-150"
              :class="
                homeTab === tab.id
                  ? tab.id === 'play'
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                    : tab.id === 'local'
                      ? 'border-[#04060f] bg-[#4ade80] text-[#090b1a] shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                      : tab.id === 'garage'
                        ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                        : 'border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                  : 'border-[#2b3663] bg-[#161d3d] text-slate-200 shadow-[2px_2px_0_#04060f] hover:-translate-y-0.5 hover:border-white hover:text-white'
              "
              @click="switchHomeTab(tab.id)"
            >
              <span class="inline-block skew-x-10">{{ tab.label }}</span>
            </button>
            <span
              v-if="isGamepadConnected"
              class="gp-glyph gp-bumper ml-1"
            >RB</span>
          </nav>

          <div class="flex items-center gap-2">
            <button
              type="button"
              data-gp-item
              class="btn-party-chip cursor-pointer p-2 text-slate-200 hover:text-[#ffd60a]"
              title="Tresor schließen / Campus Duisburg Intro erneut ansehen"
              @click="handleLockVault"
            >
              <UIcon
                name="i-lucide-lock"
                class="size-4"
              />
            </button>
            <ClientOnly>
              <AchievementsButton />
              <AudioSettingsPopover />
              <GameSettingsPopover />
            </ClientOnly>
            <div
              v-if="isGamepadConnected"
              class="flex items-center gap-1.5 border-2 border-[#04060f] bg-emerald-400 px-2.5 py-1 text-xs font-extrabold text-[#090b1a] shadow-[3px_3px_0_#04060f]"
              :title="gamepadName"
            >
              <UIcon
                name="i-lucide-gamepad-2"
                class="size-3.5"
              />
              <span class="hidden sm:inline">{{ gamepadName }}</span>
            </div>
          </div>
        </div>
      </header>

      <ClientOnly>
        <div
          v-if="!isConnected"
          class="mx-auto mt-3 w-full max-w-[1480px] px-5"
        >
          <div class="flex flex-wrap items-center justify-between gap-3 border-2 border-[#04060f] bg-[#ff2e63] px-4 py-2.5 text-sm font-extrabold text-white shadow-[4px_4px_0_#04060f]">
            <div class="flex items-center gap-2.5">
              <UIcon
                name="i-lucide-wifi-off"
                class="size-4 shrink-0 animate-pulse text-[#ffd60a]"
              />
              <span>Offline &mdash; unable to reach the multiplayer server. Reconnecting automatically&hellip;</span>
            </div>
            <button
              v-if="homeTab !== 'local'"
              type="button"
              class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-3 py-1 font-mono text-[11px] font-black tracking-wider text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
              @click="switchHomeTab('local')"
            >
              Play Local Splitscreen
            </button>
          </div>
        </div>
      </ClientOnly>

      <div
        v-if="errorMessage"
        class="mx-auto mt-3 w-full max-w-[1480px] px-5"
      >
        <div class="flex items-center gap-2 border-2 border-[#04060f] bg-[#ff2e63] px-4 py-2.5 text-sm font-extrabold text-white shadow-[4px_4px_0_#04060f]">
          <UIcon
            name="i-lucide-alert-triangle"
            class="size-4 shrink-0 text-[#ffd60a]"
          />
          <span>{{ errorMessage }}</span>
        </div>
      </div>

      <main class="mx-auto flex w-full max-w-[1480px] flex-1 flex-col px-5 py-4">
        <!-- ONLINE & GARAGE TABS -->
        <div
          v-if="homeTab === 'play' || homeTab === 'garage'"
          class="grid flex-1 gap-5 lg:grid-cols-12"
        >
          <ShowroomStage
            ref="showroomRef"
            :player-name="playerName"
            :car="previewCarData"
            :avatar="selectedAvatar"
            :preset="homeTab === 'garage' ? 'garage' : 'play'"
            :show-quick-dock="homeTab === 'play'"
            @select-face="selectFace"
            @select-suit="selectSuitCombo"
            @taunt="triggerPartyTaunt"
            @shuffle="randomizeLook"
          />

          <div
            ref="panelAnimRef"
            class="flex flex-col gap-4 lg:col-span-5"
          >
            <!-- ONLINE PLAY PANEL -->
            <template v-if="homeTab === 'play'">
              <!-- Driver Pit-Pass -->
              <div
                data-anim-item
                class="party-card-yellow overflow-hidden"
                :class="{ 'name-nudge-shake': nameNudge }"
              >
                <div class="flex items-center justify-between border-b-2 border-[#04060f] bg-[#ffd60a] px-3.5 py-1.5 text-[#090b1a]">
                  <div class="flex items-center gap-1.5">
                    <UIcon
                      name="i-lucide-id-card"
                      class="size-4"
                    />
                    <span class="font-display text-sm font-black tracking-widest uppercase italic">
                      Your Driver Pass
                    </span>
                  </div>
                  <span class="font-mono text-[10px] font-extrabold tracking-wider uppercase">
                    {{ nameNudge ? 'Enter a name first!' : 'Tap name to edit' }}
                  </span>
                </div>

                <div class="flex items-center gap-3 p-3.5">
                  <button
                    type="button"
                    title="Click to play voice taunt!"
                    class="relative size-13 shrink-0 cursor-pointer overflow-hidden border-2 border-[#ffd60a] bg-[#0c1024] shadow-[3px_3px_0_#04060f] transition hover:scale-105 active:scale-95"
                    @click="triggerPartyTaunt($event)"
                  >
                    <img
                      :src="selectedFace.thumbnail || selectedFace.texture"
                      :alt="selectedFace.name"
                      class="size-full object-cover"
                    >
                  </button>

                  <div class="min-w-0 flex-1">
                    <div class="relative flex items-center">
                      <input
                        ref="nameInputRef"
                        v-model="playerName"
                        type="text"
                        maxlength="24"
                        autocomplete="nickname"
                        placeholder="Enter your driver name..."
                        class="font-display w-full border-2 bg-[#0b0e1f] py-1.5 pr-8 pl-3 text-2xl font-black tracking-wide text-white uppercase placeholder-slate-500 transition focus:outline-none"
                        :class="nameNudge ? 'border-[#ff2e63]' : 'border-[#2b3663] focus:border-[#00e5ff]'"
                        @input="hasConfirmedName = true"
                      >
                      <UIcon
                        name="i-lucide-pencil"
                        class="pointer-events-none absolute right-2.5 size-4 text-slate-400"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    data-gp-item
                    title="Roll a funny random name"
                    class="btn-party-chip flex size-11 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                    @click="pickRandomDriverName($event)"
                  >
                    <UIcon
                      name="i-lucide-dices"
                      class="size-5"
                    />
                  </button>

                  <button
                    type="button"
                    data-gp-item
                    class="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-3 text-xs font-black tracking-wider text-white uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778]"
                    @click="switchHomeTab('garage')"
                  >
                    <span
                      v-if="isGamepadConnected"
                      class="gp-glyph gp-face gp-y"
                    >Y</span>
                    <UIcon
                      v-else
                      name="i-lucide-wrench"
                      class="size-3.5"
                    />
                    <span>Garage</span>
                  </button>
                </div>
              </div>

              <!-- Open Online Lobbies -->
              <div
                data-anim-item
                class="party-card-cyan flex flex-1 flex-col p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <h2 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
                      Open Parties
                    </h2>
                    <span class="font-mono-num border-2 border-[#04060f] bg-[#00e5ff] px-2 py-0.5 text-xs font-black text-[#090b1a] shadow-[2px_2px_0_#04060f]">
                      {{ sessions.length }}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-gp-item
                    class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold uppercase"
                    @click="playUiSelect(); refreshSessions()"
                  >
                    <span
                      v-if="isGamepadConnected"
                      class="gp-glyph gp-face gp-x"
                    >X</span>
                    <UIcon
                      v-else
                      name="i-lucide-refresh-cw"
                      class="size-3.5"
                    />
                    <span>Refresh</span>
                  </button>
                </div>

                <div
                  v-if="sessions.length === 0"
                  class="party-subcard flex flex-1 flex-col items-center justify-center border-dashed py-7 text-center"
                >
                  <p class="font-display text-2xl font-black tracking-wider text-slate-200 uppercase italic">
                    Grid Is Empty!
                  </p>
                  <p class="mt-0.5 text-xs font-medium text-slate-400">
                    Host an online party below or start a local splitscreen match.
                  </p>
                </div>

                <div
                  v-else
                  class="max-h-56 space-y-2.5 overflow-y-auto pr-1"
                >
                  <div
                    v-for="(session, idx) in sessions"
                    :key="session.id"
                    class="party-subcard flex items-center justify-between gap-3 px-3.5 py-2.5 shadow-[3px_3px_0_#04060f] transition duration-150 hover:-translate-y-0.5 hover:border-[#00e5ff]"
                  >
                    <div class="min-w-0">
                      <div class="flex items-center gap-2">
                        <span class="truncate text-sm font-extrabold text-white">{{ session.name }}</span>
                        <span
                          class="shrink-0 border border-[#04060f] px-1.5 py-0.5 text-[10px] font-black tracking-wider uppercase"
                          :class="
                            session.phase === 'racing'
                              ? 'bg-[#ff2e63] text-white'
                              : session.setupOpen
                                ? 'bg-[#ffd60a] text-[#090b1a]'
                                : 'bg-[#00e5ff] text-[#090b1a]'
                          "
                        >
                          {{ session.phase === 'racing' ? 'In Race' : session.setupOpen ? 'Setup' : 'Lobby' }}
                        </span>
                      </div>
                      <div class="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                        <div class="flex -space-x-1.5">
                          <img
                            v-for="p in session.players.slice(0, 5)"
                            :key="p.id"
                            :src="getAvatarFace(p.avatar?.faceId).texture"
                            :alt="p.name"
                            :title="p.name"
                            class="size-6 border-2 border-[#04060f] object-cover"
                          >
                        </div>
                        <span class="font-bold text-[#ffd60a]">{{ courseNameById(session.courseId) }}</span>
                        <span class="text-slate-500">&middot;</span>
                        <span class="font-semibold">
                          {{ session.players.length }} {{ session.players.length === 1 ? 'driver' : 'drivers' }}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-gp-item
                      :data-gp-default="idx === 0 ? 'true' : undefined"
                      :disabled="!isConnected"
                      class="font-display shrink-0 cursor-pointer border-2 border-[#04060f] px-4 py-1.5 text-lg font-black tracking-wider uppercase italic shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
                      :class="session.phase === 'racing' || session.setupOpen ? 'bg-[#ff2e63] text-white hover:bg-[#ff4778]' : 'bg-[#ffd60a] text-[#090b1a] hover:bg-[#ffe347]'"
                      @click="handleJoinSession(session.id)"
                    >
                      {{ session.phase === 'racing' || session.setupOpen ? 'Watch' : 'Join!' }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- Host Party + Local Splitscreen Shortcut -->
              <form
                data-anim-item
                class="party-card-magenta p-4"
                @submit.prevent="handleCreateSession"
              >
                <div class="mb-3 flex items-center justify-between">
                  <h2 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
                    Host Party
                  </h2>
                  <span class="font-mono-num border border-[#04060f] bg-[#ff2e63] px-2 py-0.5 text-[10px] font-black text-white">
                    {{ hostCompatibleCourses.length }} TRACKS
                  </span>
                </div>

                <div class="space-y-3">
                  <input
                    v-model="newSessionName"
                    type="text"
                    maxlength="32"
                    placeholder="Party room name"
                    class="w-full border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-2 text-sm font-bold text-white placeholder-slate-500 focus:border-[#ff2e63] focus:outline-none"
                  >

                  <!-- 1. Game Mode FIRST (filters compatible tracks below!) -->
                  <div>
                    <div class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-widest text-[#ffd60a] uppercase">
                      <span>1. Game Mode</span>
                      <span class="text-slate-400">{{ GAME_MODES.find(m => m.id === selectedHostGameMode)?.shortName }}</span>
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                      <button
                        v-for="mode in GAME_MODES"
                        :key="`host-mode-${mode.id}`"
                        type="button"
                        data-gp-item
                        :title="mode.description"
                        class="flex cursor-pointer items-center gap-2 border-2 px-2.5 py-2 text-left transition duration-150"
                        :class="
                          selectedHostGameMode === mode.id
                            ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#ffd60a] -translate-y-0.5'
                            : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white hover:text-white'
                        "
                        @click="handleSelectHostDraftGameMode(mode.id)"
                      >
                        <UIcon
                          :name="mode.icon"
                          class="size-4 shrink-0"
                        />
                        <span class="font-display truncate text-base font-black uppercase italic">{{ mode.name }}</span>
                      </button>
                    </div>
                  </div>

                  <!-- 2. Compatible Tracks -->
                  <div>
                    <div class="mb-1 font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
                      2. Track
                    </div>
                    <div
                      v-if="hostCompatibleCourses.length === 0"
                      class="party-subcard border-dashed px-3 py-3 text-center font-mono text-[11px] text-slate-400"
                    >
                      No tracks support this mode yet — enable it in Track Editor!
                    </div>
                    <div
                      v-else
                      class="grid grid-cols-2 gap-2"
                    >
                      <button
                        v-for="c in hostCompatibleCourses"
                        :key="c.id"
                        type="button"
                        data-gp-item
                        class="flex cursor-pointer items-center justify-between border-2 px-3 py-2 text-left transition duration-150"
                        :class="
                          selectedCourseId === c.id
                            ? 'border-[#04060f] bg-[#00539b] text-white shadow-[3px_3px_0_#ffd60a] -translate-y-0.5'
                            : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff] hover:text-white'
                        "
                        @click="handleHostSelectCourse(c.id, $event)"
                      >
                        <span class="truncate text-xs font-extrabold">{{ c.name }}</span>
                        <span
                          class="font-mono-num ml-1.5 shrink-0 text-[10px] font-bold"
                          :class="selectedCourseId === c.id ? 'text-[#ffd60a]' : 'text-slate-400'"
                        >
                          {{ selectedHostGameMode === 'mms_klausur' ? '90s' : `${c.laps}L` }}
                        </span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    data-gp-item
                    :data-gp-default="sessions.length === 0 ? 'true' : undefined"
                    :disabled="!isConnected || hostCompatibleCourses.length === 0"
                    class="btn-arcade-cta font-display flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-3 text-2xl font-black tracking-wider uppercase italic disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span
                      v-if="isGamepadConnected"
                      class="gp-glyph gp-bumper"
                    >START</span>
                    <span>Create Party Lobby</span>
                  </button>

                  <button
                    type="button"
                    data-gp-item
                    class="flex w-full cursor-pointer items-center justify-center gap-2 border-2 border-[#04060f] bg-[#4ade80] px-4 py-2 font-display text-lg font-black tracking-wider text-[#090b1a] uppercase italic shadow-[4px_4px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#6ee7a0]"
                    @click="switchHomeTab('local')"
                  >
                    <UIcon
                      name="i-lucide-users"
                      class="size-4"
                    />
                    <span>Play Local Splitscreen (2-4 Players)</span>
                  </button>
                </div>
              </form>
            </template>

            <!-- GARAGE PANEL -->
            <template v-else-if="homeTab === 'garage'">
              <div
                data-anim-item
                class="party-card-magenta p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <span class="font-display text-2xl font-black tracking-wider text-white uppercase italic">Driver</span>
                  <span
                    class="font-display border-2 border-[#04060f] bg-[#0b0e1f] px-2.5 py-0.5 text-lg font-black tracking-wider uppercase italic shadow-[2px_2px_0_#04060f]"
                    :style="{ color: selectedSuitCombo.suit1 }"
                  >
                    {{ selectedFace.name }}
                  </span>
                </div>
                <div class="grid grid-cols-3 gap-3">
                  <button
                    v-for="(face, idx) in AVATAR_FACES"
                    :key="face.id"
                    type="button"
                    data-gp-item
                    :data-gp-default="idx === 0 ? 'true' : undefined"
                    :aria-label="face.name"
                    class="roster-tile aspect-square cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-1"
                    :class="selectedAvatar.faceId === face.id ? 'roster-tile-active border-[#ffd60a]' : 'border-[#2b3663] opacity-85 hover:border-white hover:opacity-100'"
                    @click="selectFace(face.id, $event)"
                  >
                    <img
                      :src="face.thumbnail || face.texture"
                      :alt="face.name"
                      class="size-full object-cover"
                    >
                    <span
                      v-if="selectedAvatar.faceId === face.id"
                      class="pointer-events-none absolute top-1.5 right-1.5 border border-[#04060f] bg-[#ffd60a] px-1 font-mono text-[9px] font-black text-[#090b1a]"
                    >
                      OK
                    </span>
                  </button>
                </div>
              </div>

              <div
                data-anim-item
                class="party-card-cyan p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <span class="font-display text-2xl font-black tracking-wider text-white uppercase italic">Racing Suit</span>
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="size-4 border-2 border-[#04060f]"
                      :style="{ backgroundColor: selectedSuitCombo.suit1 }"
                    />
                    <span
                      class="size-4 border-2 border-[#04060f]"
                      :style="{ backgroundColor: selectedSuitCombo.suit2 }"
                    />
                  </span>
                </div>
                <div class="grid grid-cols-6 gap-3 sm:grid-cols-8">
                  <button
                    v-for="combo in SUIT_COLOR_COMBOS"
                    :key="combo.id"
                    type="button"
                    data-gp-item
                    :aria-label="combo.name"
                    class="suit-chip aspect-square w-full cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                    :class="selectedAvatar.suitComboId === combo.id ? 'suit-chip-active' : 'opacity-85 hover:opacity-100'"
                    @click="selectSuitCombo(combo.id, $event)"
                  >
                    <span
                      class="block size-full"
                      :style="{ background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)` }"
                    />
                  </button>
                </div>
              </div>

              <div
                data-anim-item
                class="party-card-yellow flex-1 p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <span class="font-display text-2xl font-black tracking-wider text-white uppercase italic">Kart Chassis</span>
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                  <button
                    v-for="car in availableCars"
                    :key="car.id"
                    type="button"
                    data-gp-item
                    class="flex cursor-pointer flex-col items-start border-2 px-3.5 py-3 text-left transition duration-150"
                    :class="
                      selectedKartId === car.id
                        ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[4px_4px_0_#ff2e63] -translate-y-0.5'
                        : 'border-[#232d54] bg-[#0c1024] text-slate-200 hover:border-[#ffd60a]'
                    "
                    @click="selectKart(car.id, $event)"
                  >
                    <span class="font-display text-xl leading-tight font-black tracking-wide uppercase italic">
                      {{ car.name }}
                    </span>
                    <div
                      v-if="carsById[car.id]"
                      class="mt-2 flex w-full gap-1.5"
                    >
                      <span
                        class="h-1.5 flex-1 overflow-hidden border border-[#04060f]"
                        :class="selectedKartId === car.id ? 'bg-[#090b1a]/25' : 'bg-[#1b2244]'"
                      >
                        <span
                          class="block h-full"
                          :class="selectedKartId === car.id ? 'bg-[#090b1a]' : 'bg-[#ffd60a]'"
                          :style="{ width: `${statPercent(carsById[car.id]!.meta.stats.maxSpeed, 35)}%` }"
                        />
                      </span>
                      <span
                        class="h-1.5 flex-1 overflow-hidden border border-[#04060f]"
                        :class="selectedKartId === car.id ? 'bg-[#090b1a]/25' : 'bg-[#1b2244]'"
                      >
                        <span
                          class="block h-full"
                          :class="selectedKartId === car.id ? 'bg-[#ff2e63]' : 'bg-[#00e5ff]'"
                          :style="{ width: `${statPercent(carsById[car.id]!.meta.stats.acceleration, 45)}%` }"
                        />
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- LOCAL 2-4P TAB -->
        <section
          v-else-if="homeTab === 'local'"
          ref="panelAnimRef"
          class="flex flex-1 flex-col"
        >
          <LocalSplitscreenSetup
            :players="localPlayers"
            :available-courses="availableCourses"
            :available-cars="availableCars"
            :selected-course-id="selectedCourseId"
            :split-layout2-p="localSplitLayout2P"
            :speed-class="localSpeedClass"
            :mirrored="localMirrored"
            :game-mode="localGameMode"
            :chaos-rules="localChaosRules"
            :bot-count="localBotCount"
            :cup-standings="localCupStandings"
            :last-race-exists="Boolean(lastLocalRaceResults)"
            @add-player="addLocalPlayer"
            @remove-player="removeLocalPlayer"
            @update-player="updateLocalPlayer"
            @roll-name="rollLocalPlayerName"
            @select-face="selectLocalPlayerFace"
            @select-course="handleHostSelectCourse($event)"
            @update:split-layout2-p="localSplitLayout2P = $event"
            @update:speed-class="playUiSelect(); localSpeedClass = $event"
            @update:mirrored="playUiSelect(); localMirrored = $event"
            @update:game-mode="handleSelectLocalGameMode($event)"
            @toggle-chaos-rule="toggleLocalChaosRule($event)"
            @update:bot-count="playUiSelect(); localBotCount = $event"
            @auto-assign-inputs="autoAssignLocalInputs"
            @start-race="startLocalSplitscreenRace"
            @replay-podium="ceremonyResults = lastLocalRaceResults"
            @reset-cup="resetLocalCup"
          />
        </section>

        <!-- RECORDS TAB -->
        <div
          v-else
          ref="panelAnimRef"
          class="flex flex-1 flex-col"
        >
          <LeaderboardPanel
            :leaderboard="leaderboard"
            :leaderboard-tab="leaderboardTab"
            :course-filter="leaderboardCourseFilter"
            :available-courses="availableCourses"
            :course-name-by-id="courseNameById"
            :is-gamepad-connected="isGamepadConnected"
            @update:leaderboard-tab="playUiTab(); leaderboardTab = $event"
            @update:course-filter="playUiSelect(); leaderboardCourseFilter = $event"
            @refresh="playUiSelect(); refreshLeaderboard()"
          />
        </div>
      </main>

      <!-- Bottom Console Controls Bar -->
      <footer class="border-t-2 border-[#2b3663] bg-[#0e1228] px-5 py-2 text-xs text-slate-300">
        <div class="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3">
          <div
            v-if="isGamepadConnected"
            class="flex flex-wrap items-center gap-4"
          >
            <span class="inline-flex items-center gap-1.5"><span class="gp-glyph gp-face gp-a">A</span> Select</span>
            <span class="inline-flex items-center gap-1.5"><span class="gp-glyph gp-face gp-b">B</span> Back</span>
            <span class="inline-flex items-center gap-1.5"><span class="gp-glyph gp-bumper">LB</span><span class="gp-glyph gp-bumper">RB</span> Tabs</span>
            <span class="inline-flex items-center gap-1.5"><span class="gp-glyph gp-face gp-y">Y</span> Garage</span>
            <span
              v-if="homeTab === 'play'"
              class="inline-flex items-center gap-1.5"
            ><span class="gp-glyph gp-bumper">START</span> Host Party</span>
          </div>
          <div
            v-else-if="isTouchDevice"
            class="flex items-center gap-3 text-slate-300"
          >
            <span>Swipe kart to spin</span>
            <span>&middot;</span>
            <span>Touch pedals &amp; haptics auto-enabled in race</span>
          </div>
          <div
            v-else
            class="flex items-center gap-3 text-slate-400"
          >
            <span>Drive: <strong class="text-[#ffd60a]">WASD / Arrows</strong></span>
            <span>&middot;</span>
            <span>Drift: <strong class="text-[#00e5ff]">Space</strong></span>
            <span>&middot;</span>
            <span>Item: <strong class="text-[#ff2e63]">E / Shift</strong></span>
            <span>&middot;</span>
            <span>Unstuck: <strong class="text-[#4ade80]">R</strong></span>
            <span>&middot;</span>
            <span>Xbox Controller, Local 2-4P &amp; Touch supported</span>
          </div>
          <div class="font-mono-num text-[11px] font-bold text-[#00e5ff]">
            {{ activeInputMode === 'gamepad' ? 'XBOX INPUT ACTIVE' : isTouchDevice ? 'TOUCH MODE READY' : 'KEYBOARD + MOUSE' }}
          </div>
        </div>
      </footer>
    </div>

    <!-- 3. ONLINE PARTY LOBBY -->
    <PartyLobbyView
      v-else-if="roomPhase === 'lobby'"
      :session-name="currentSessionName"
      :room="room"
      :my-peer-id="myPeerId"
      :is-host="isHost"
      :is-gamepad-connected="isGamepadConnected"
      :show-customizer="showLobbyCustomizer"
      :player-name="playerName"
      :selected-kart-id="selectedKartId"
      :selected-avatar="selectedAvatar"
      :preview-car-data="previewCarData"
      :cars-by-id="carsById"
      :selected-course-id="selectedCourseId"
      :speed-class="activeOnlineSpeedClass"
      :mirrored="activeOnlineMirrored"
      :game-mode="activeOnlineGameMode"
      :chaos-rules="activeOnlineChaosRules"
      :bot-count="onlineBotCount"
      :ghost-enabled="ghostEnabled"
      :ghost-summaries="ghostSummaries"
      :selected-ghost-id="selectedGhostId"
      :available-courses="availableCourses"
      :available-cars="availableCars"
      :leaderboard="leaderboard"
      :leaderboard-tab="leaderboardTab"
      :leaderboard-course-filter="leaderboardCourseFilter"
      :chat-messages="chatMessages"
      :incoming-taunt="lastLobbyTaunt"
      :local-bindings="onlineLocalBindings"
      :split-layout2-p="localSplitLayout2P"
      :course-name-by-id="courseNameById"
      :car-name-by-id="carNameById"
      @update:show-customizer="playUiTab(); showLobbyCustomizer = $event"
      @update:player-name="playerName = $event"
      @update:leaderboard-tab="playUiTab(); leaderboardTab = $event"
      @update:leaderboard-course-filter="playUiSelect(); leaderboardCourseFilter = $event"
      @update:split-layout2-p="playUiSelect(); localSplitLayout2P = $event"
      @select-face="selectFace"
      @select-suit="selectSuitCombo"
      @select-kart="selectKart"
      @select-course="handleHostSelectCourse"
      @select-speed-class="handleHostSelectSpeedClass"
      @toggle-mirrored="handleHostToggleMirrored"
      @select-game-mode="handleHostSelectGameMode"
      @toggle-chaos-rule="handleHostToggleChaosRule"
      @update:bot-count="handleHostSetBotCount"
      @remove-bot="handleHostRemoveBot"
      @toggle-ghost="playUiSelect(); ghostEnabled = !ghostEnabled"
      @select-ghost="playUiSelect(); selectedGhostId = $event"
      @add-local-guest="handleAddOnlineLocalGuest"
      @remove-local-guest="handleRemoveOnlineLocalGuest"
      @update-local-guest="handleUpdateOnlineLocalGuest"
      @set-local-binding="handleSetOnlineLocalBinding"
      @send-chat="handleSendLobbyChat"
      @roll-name="pickRandomDriverName"
      @taunt="triggerPartyTaunt"
      @set-lobby-setup="handleHostSetLobbySetup"
      @start-race="handleHostStartRace"
      @leave="playUiBack(); leaveSession()"
      @replay-podium="ceremonyResults = $event"
      @refresh-leaderboard="playUiSelect(); refreshLeaderboard()"
    />

    <!-- 4. LIVE 3D SPECTATOR / WATCH MODE (Joined Mid-Race) -->
    <WaitingRoomView
      v-else-if="roomPhase === 'racing' && myRoomPlayer?.status === 'waiting'"
      :course="loadedCourseData"
      :session-name="currentSessionName"
      :course-name="room?.race?.courseName || courseNameById(currentCourseId)"
      :total-laps="room?.race?.laps || 3"
      :speed-class="activeOnlineSpeedClass"
      :mirrored="activeOnlineMirrored"
      :race-elapsed-ms="raceElapsedMs"
      :standings="waitingRacersStandings"
      :remote-players="remotePlayers"
      :cars-by-id="carsById"
      :preview-car-data="previewCarData"
      :selected-avatar="selectedAvatar"
      :my-peer-id="myPeerId"
      :chat-messages="chatMessages"
      :race-events="raceEvents"
      :hazards="spectatorHazards"
      :vr-beams="spectatorVrBeams"
      :incoming-reaction="lastSpectatorReaction"
      :active-poll="room?.race?.activePoll ?? null"
      :car-name-by-id="carNameById"
      @select-face="selectFace"
      @select-suit="selectSuitCombo"
      @send-chat="handleSendLobbyChat"
      @send-reaction="sendSpectatorReaction"
      @vote-klausuraufsicht="handleVoteKlausuraufsicht($event.pollId, $event.eventId)"
      @leave="playUiBack(); leaveSession()"
    />

    <!-- 5. ACTIVE ONLINE 3D RACE SCENE + BROADCAST HUD (Single-Player OR 2-4P Online Splitscreen!) -->
    <div
      v-else
      class="relative h-screen w-full overflow-hidden bg-[#0b0e1f]"
    >
      <div
        v-if="isPreparingRaceAssets || !loadedCourseData"
        class="flex h-full flex-col items-center justify-center gap-3 text-white"
      >
        <div class="party-rainbow-bar h-2 w-48" />
        <p class="font-display text-3xl font-extrabold tracking-wider uppercase italic">
          Loading {{ room?.race?.courseName || courseNameById(currentCourseId) }}
        </p>
        <p
          v-if="assetLoadProgress.total > 0"
          class="font-mono-num text-xs text-slate-400"
        >
          {{ assetLoadProgress.done }} / {{ assetLoadProgress.total }} assets
        </p>
      </div>

      <!-- 5-MG. Online Modular Arena Minigames (Workday, Security, HiWi Vision Pro, ECTS, Prüfungsamt, Sumo) -->
      <template v-else-if="isArenaMinigameMode(activeOnlineGameMode)">
        <MinigameHud
          :game-mode="(activeOnlineGameMode as ArenaMinigameModeId)"
          :course-name="room?.race?.courseName || loadedCourseData.meta.name"
          :players="onlineMinigamePlayers"
          :all-player-names-by-id="onlinePlayerNamesById"
          :state="onlineMinigameState"
          :spectate-by-player-id="onlineMinigameSpectate"
          :countdown-label="countdownLabel"
          :race-events="raceEvents"
          :split-layout2-p="localSplitLayout2P"
          is-online-mode
          :is-host="isHost"
          @return-lobby="returnToLobby"
          @exit="leaveSession"
          @cycle-spectate="onlineMinigamePlaytestRef?.cycleSpectateTarget($event.playerId, $event.dir)"
        >
          <div
            class="h-full w-full"
            :class="activeOnlineMirrored ? '-scale-x-100' : ''"
          >
            <ClientOnly>
              <TresCanvas
                :key="`online-mg-${room?.race?.raceId || currentCourseId}`"
                shadows
              >
                <Suspense>
                  <MinigameArenaPlaytest
                    ref="onlineMinigamePlaytestRef"
                    :course="loadedCourseData"
                    :game-mode="(activeOnlineGameMode as ArenaMinigameModeId)"
                    :players="onlineMinigamePlayers"
                    :ai-bots="onlineHostAiBots"
                    :cars-by-id="carsById"
                    :can-drive="canDriveNow"
                    :split-layout2-p="localSplitLayout2P"
                    :speed-class="activeOnlineSpeedClass"
                    :mirrored="activeOnlineMirrored"
                    :chaos-rules="activeOnlineChaosRules"
                    :race-id="room?.race?.raceId || currentCourseId || 'online-mg'"
                    is-online-mode
                    :is-host="isHost"
                    :remote-players="remotePlayers"
                    :grid-indices-by-player-id="onlineGridIndicesByPlayerId"
                    :external-minigame-state="room?.race?.minigameState ?? null"
                    @state-update="handleOnlineMinigameStateUpdate"
                    @spectate-update="onlineMinigameSpectate = $event"
                    @race-complete="handleOnlineMinigameComplete"
                    @race-event="handleOnlineRaceEvent($event)"
                    @sync-transform="sendTransform($event)"
                    @minigame-action="sendMinigameAction($event)"
                    @minigame-impulse="sendMinigameImpulse($event)"
                  />
                </Suspense>
              </TresCanvas>
            </ClientOnly>
          </div>
        </MinigameHud>
      </template>

      <!-- 5A. Online 2-4P Couch Splitscreen Mode -->
      <template v-else-if="isOnlineSplitscreenRace">
        <LocalSplitscreenHud
          :course="loadedCourseData"
          :players="onlineSplitPlayers"
          :huds="onlineSplitHuds"
          :course-name="room?.race?.courseName || loadedCourseData.meta.name"
          :total-laps="room?.race?.laps || Math.max(1, loadedCourseData.meta.laps || 3)"
          :split-layout2-p="localSplitLayout2P"
          :speed-class="activeOnlineSpeedClass"
          :mirrored="activeOnlineMirrored"
          :game-mode="activeOnlineGameMode"
          :mms-state="onlineMmsState"
          :mms-holder-name="onlineMmsHolderName"
          :bots="onlineBotSnapshots"
          :countdown-label="countdownLabel"
          :finish-countdown-ms="raceEndRemainingMs"
          :race-elapsed-ms="raceElapsedMs"
          :race-events="raceEvents"
          is-online-mode
          :is-host="isHost"
          :remote-players="remotePlayers"
          @return-lobby="returnToLobby"
          @exit="leaveSession"
        >
          <div
            class="h-full w-full"
            :class="activeOnlineMirrored ? '-scale-x-100' : ''"
          >
            <ClientOnly>
              <TresCanvas
                :key="`online-split-${room?.race?.raceId || currentCourseId}`"
                shadows
              >
                <Suspense>
                  <LocalSplitscreenPlaytest
                    ref="onlineSplitscreenPlaytestRef"
                    :course="loadedCourseData"
                    :players="onlineSplitPlayers"
                    :cars-by-id="carsById"
                    :can-drive="canDriveNow"
                    :split-layout2-p="localSplitLayout2P"
                    :speed-class="activeOnlineSpeedClass"
                    :mirrored="activeOnlineMirrored"
                    :game-mode="activeOnlineGameMode"
                    :chaos-rules="activeOnlineChaosRules"
                    :ai-bots="onlineHostAiBots"
                    :mms-state="onlineMmsState"
                    :race-id="room?.race?.raceId || currentCourseId || 'online-split'"
                    is-online-mode
                    :remote-players="remotePlayers"
                    :grid-indices-by-player-id="onlineGridIndicesByPlayerId"
                    @huds-update="onlineSplitHuds = $event"
                    @sync-transform="sendTransform($event)"
                    @lap-progress="sendRaceProgress($event.lap, $event.checkpoint, $event.bestLapMs, $event.playerId)"
                    @player-finish="notifyPlayerFinished($event.timeMs, $event.bestLapMs, $event.playerId)"
                    @use-item="sendUseItem($event)"
                    @hazard-hit="sendHazardHit($event)"
                    @rammbock-hit="sendRammbockHit($event)"
                    @race-event="handleOnlineRaceEvent($event)"
                    @mms-tag-pass="sendMmsTagPass($event.fromId, $event.toId)"
                    @bots-snapshot="onlineBotSnapshots = $event"
                  />
                </Suspense>
              </TresCanvas>
            </ClientOnly>
          </div>
        </LocalSplitscreenHud>
      </template>

      <!-- 5B. Standard Single-Driver Online Mode -->
      <template v-else>
        <OnlineRaceHud
          :course="loadedCourseData"
          :course-name="room?.race?.courseName || loadedCourseData.meta.name"
          :session-name="currentSessionName"
          :race-hud="raceHud"
          :race-elapsed-ms="raceElapsedMs"
          :race-end-remaining-ms="raceEndRemainingMs"
          :countdown-label="countdownLabel"
          :is-host="isHost"
          :is-gamepad-connected="isGamepadConnected"
          :active-input-mode="activeInputMode"
          :show-touch-controls="showTouchControls"
          :is-touch-hud-visible="isTouchHudVisible"
          :speed-class="activeOnlineSpeedClass"
          :mirrored="activeOnlineMirrored"
          :game-mode="activeOnlineGameMode"
          :mms-state="onlineMmsState"
          :mms-holder-name="onlineMmsHolderName"
          :my-player-id="myPeerId"
          :race-events="raceEvents"
          :active-ghost="activeRaceGhost"
          @toggle-touch="toggleTouchControls"
          @return-lobby="returnToLobby"
          @leave="leaveSession"
        />

        <div
          class="h-full w-full"
          :class="activeOnlineMirrored ? '-scale-x-100' : ''"
        >
          <ClientOnly>
            <TresCanvas
              :key="`race-${room?.race?.raceId || currentCourseId}`"
              shadows
              window-size
            >
              <Suspense>
                <CourseEditorCoursePlaytest
                  ref="onlinePlaytestRef"
                  :course="loadedCourseData"
                  :local-player="localPlayer"
                  :remote-players="remotePlayers"
                  :local-car="previewCarData"
                  :cars-by-id="carsById"
                  :can-drive="canDriveNow"
                  :speed-class="activeOnlineSpeedClass"
                  :mirrored="activeOnlineMirrored"
                  :game-mode="activeOnlineGameMode"
                  :chaos-rules="activeOnlineChaosRules"
                  :ai-bots="onlineHostAiBots"
                  :mms-state="onlineMmsState"
                  :ghost-recording="activeRaceGhost"
                  :show-ghost="Boolean(activeRaceGhost)"
                  is-multiplayer-race
                  @sync-transform="sendTransform"
                  @hud-update="raceHud = $event"
                  @lap-progress="sendRaceProgress($event.lap, $event.checkpoint, $event.bestLapMs)"
                  @race-finish="handleOnlineRaceFinish"
                  @face-sound="playFaceSound($event.faceId, $event.event)"
                  @use-item="sendUseItem($event)"
                  @hazard-hit="sendHazardHit($event)"
                  @rammbock-hit="sendRammbockHit($event)"
                  @race-event="handleOnlineRaceEvent($event)"
                  @mms-tag-pass="sendMmsTagPass($event.fromId, $event.toId)"
                  @bot-sync-transform="sendTransform($event)"
                  @bot-lap-progress="sendRaceProgress($event.lap, $event.checkpoint, $event.bestLapMs, $event.playerId)"
                  @bot-player-finish="notifyPlayerFinished($event.timeMs, $event.bestLapMs, $event.playerId)"
                />
              </Suspense>
            </TresCanvas>
          </ClientOnly>
        </div>
      </template>
    </div>

    <!-- 6. POST-RACE PLAYER-FACE PODIUM VICTORY CEREMONY OVERLAY -->
    <ClientOnly>
      <Transition name="fade">
        <VictoryCeremonyOverlay
          v-if="ceremonyResults"
          :key="ceremonyResults.raceId"
          :results="ceremonyResults"
          :my-peer-id="localRaceActive ? (localPlayers[0]?.id ?? null) : myPeerId"
          :car-name-by-id="carNameById"
          @close="handleCeremonyClose"
        />
      </Transition>
    </ClientOnly>
  </div>
</template>
