<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, nextTick } from 'vue'
import { TresCanvas } from '@tresjs/core'
import { useMultiplayerSession } from '~/composables/useMultiplayerSession'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useGamepadMenuNav } from '~/composables/useGamepad'
import CourseEditorCoursePlaytest from '~/components/CourseEditor/CoursePlaytest.client.vue'
import type { PlaytestHudState } from '~/components/CourseEditor/CoursePlaytest.client.vue'
import KartPreview from '~/components/Kart/KartPreview.client.vue'
import RaceJuiceOverlay from '~/components/Race/RaceJuiceOverlay.client.vue'
import {
  AVATAR_FACES,
  AVATAR_MODEL_URL,
  DEFAULT_AVATAR,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo,
  sanitizeAvatarSelection
} from '~/types/avatar'
import type { AvatarSelection, FaceSoundEvent } from '~/types/avatar'
import { createDefaultOfficeChairCar, createRollingShelfCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { createDefaultCourse } from '~/types/course'
import type { CourseData } from '~/types/course'
import { formatRaceTime, ordinal } from '~/types/race'
import { preloadAssets } from '~/utils/gltfCache'

interface CourseListSummary {
  id: string
  name: string
  laps: number
}

interface CarListSummary {
  id: string
  name: string
  archetype: string
}

type HomeTab = 'play' | 'garage' | 'records'

const HOME_TABS: Array<{ id: HomeTab, label: string }> = [
  { id: 'play', label: 'Play' },
  { id: 'garage', label: 'Garage' },
  { id: 'records', label: 'Records' }
]

const STORAGE_KEY = 'mk_player_profile_v1'

const menuRootRef = ref<HTMLElement | null>(null)
const homeTab = ref<HomeTab>('play')
const playerName = ref('')
const selectedKartId = ref('turbo-office-chair')
const selectedAvatar = reactive<AvatarSelection>({
  faceId: DEFAULT_AVATAR.faceId,
  suitComboId: DEFAULT_AVATAR.suitComboId
})

const newSessionName = ref('Friday Grand Prix')
const selectedCourseId = ref('mario-circuit-prototype')
const availableCourses = ref<CourseListSummary[]>([])
const availableCars = ref<CarListSummary[]>([])
const carsById = ref<Record<string, CarData>>({
  'turbo-office-chair': createDefaultOfficeChairCar(),
  'rolling-warehouse-shelf': createRollingShelfCar()
})

const loadedCourseData = ref<CourseData | null>(null)
const isPreparingRaceAssets = ref(false)
const assetLoadProgress = ref({ done: 0, total: 0 })
const preparedRaceId = ref<string | null>(null)
const leaderboardTab = ref<'overall' | 'tracks'>('overall')
const leaderboardCourseFilter = ref('mario-circuit-prototype')
const showLobbyCustomizer = ref(false)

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

const { playFaceSound } = useFaceSounds()
const { isMuted: isAudioMuted, toggleMute: toggleAudioMute, playCountdown } = useRaceAudio()

const recordAndPlayFaceSound = (faceId: string, event: FaceSoundEvent) => {
  playFaceSound(faceId, event)
}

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
  remotePlayers,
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
  updateProfile,
  selectCourse,
  startRace,
  notifyPlayerLoaded,
  sendRaceProgress,
  notifyPlayerFinished,
  returnToLobby,
  sendTransform
} = useMultiplayerSession()

const selectedSuitCombo = computed(() => getSuitCombo(selectedAvatar.suitComboId))
const selectedFace = computed(() => getAvatarFace(selectedAvatar.faceId))
const previewCarData = computed<CarData>(() => {
  return carsById.value[selectedKartId.value] ?? createDefaultOfficeChairCar()
})

const isInActiveRace = computed(() => {
  return Boolean(currentSessionId.value)
    && roomPhase.value === 'racing'
    && myRoomPlayer.value?.status !== 'waiting'
})

const statPercent = (val: number, max: number) => {
  return Math.max(12, Math.min(100, Math.round((val / max) * 100)))
}

const cycleHomeTab = (delta: number) => {
  const idx = HOME_TABS.findIndex(t => t.id === homeTab.value)
  const next = (idx + delta + HOME_TABS.length) % HOME_TABS.length
  homeTab.value = HOME_TABS[next]!.id
  void nextTick(() => {
    const preferred = menuRootRef.value?.querySelector<HTMLElement>('[data-gp-default="true"]')
    preferred?.focus({ preventScroll: true })
  })
}

const {
  isGamepadConnected,
  gamepadName,
  activeInputMode
} = useGamepadMenuNav({
  enabled: () => !isInActiveRace.value,
  containerRef: menuRootRef,
  onPrevTab: () => {
    if (!currentSessionId.value) {
      cycleHomeTab(-1)
    } else if (roomPhase.value === 'lobby') {
      leaderboardTab.value = leaderboardTab.value === 'overall' ? 'tracks' : 'overall'
    }
  },
  onNextTab: () => {
    if (!currentSessionId.value) {
      cycleHomeTab(1)
    } else if (roomPhase.value === 'lobby') {
      leaderboardTab.value = leaderboardTab.value === 'overall' ? 'tracks' : 'overall'
    }
  },
  onBack: () => {
    if (!currentSessionId.value && homeTab.value !== 'play') {
      homeTab.value = 'play'
      return
    }
    if (currentSessionId.value && roomPhase.value === 'lobby' && showLobbyCustomizer.value) {
      showLobbyCustomizer.value = false
    }
  },
  onX: () => {
    if (!currentSessionId.value) {
      if (homeTab.value === 'play') refreshSessions()
      else if (homeTab.value === 'records') refreshLeaderboard()
      else if (homeTab.value === 'garage') recordAndPlayFaceSound(selectedAvatar.faceId, 'select')
    } else if (roomPhase.value === 'lobby') {
      refreshLeaderboard()
    }
  },
  onY: () => {
    if (currentSessionId.value && roomPhase.value === 'lobby') {
      showLobbyCustomizer.value = !showLobbyCustomizer.value
    } else if (!currentSessionId.value) {
      homeTab.value = homeTab.value === 'garage' ? 'play' : 'garage'
    }
  },
  onStart: () => {
    if (currentSessionId.value && roomPhase.value === 'lobby' && isHost.value) {
      handleHostStartRace()
    } else if (!currentSessionId.value && homeTab.value === 'play' && isConnected.value) {
      handleCreateSession()
    }
  }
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
    // Fallback to default kart if not found
  }
  const fallback = createDefaultOfficeChairCar()
  carsById.value = { ...carsById.value, [kartId]: fallback }
  return fallback
}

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
    // Ignore error on initial load
  }
}

const fetchAvailableCars = async () => {
  try {
    const res = await $fetch<{ cars: CarListSummary[] }>('/api/cars')
    availableCars.value = res.cars
    await Promise.all(res.cars.map(c => ensureCarLoaded(c.id)))
  } catch {
    availableCars.value = [
      { id: 'turbo-office-chair', name: 'Turbo Office Chair', archetype: 'office_chair' },
      { id: 'rolling-warehouse-shelf', name: 'Heavy Rolling Shelf', archetype: 'shelf' }
    ]
  }
}

const saveProfileToStorage = () => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        playerName: playerName.value,
        kartId: selectedKartId.value,
        avatar: { ...selectedAvatar }
      })
    )
  } catch {
    // Ignore storage errors
  }
}

onMounted(async () => {
  playerName.value = `Racer-${Math.floor(100 + Math.random() * 900)}`
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (typeof parsed.playerName === 'string' && parsed.playerName.trim()) {
        playerName.value = parsed.playerName.trim()
      }
      if (typeof parsed.kartId === 'string' && parsed.kartId.trim()) {
        selectedKartId.value = parsed.kartId.trim()
      }
      if (parsed.avatar) {
        const clean = sanitizeAvatarSelection(parsed.avatar)
        selectedAvatar.faceId = clean.faceId
        selectedAvatar.suitComboId = clean.suitComboId
      }
    }
  } catch {
    // Ignore storage parse error
  }

  // Warm up the avatar model & face textures for the 3D preview
  void preloadAssets([AVATAR_MODEL_URL], AVATAR_FACES.map(f => f.texture))
  await Promise.all([fetchAvailableCourses(), fetchAvailableCars()])
})

watch(
  [playerName, selectedKartId, () => selectedAvatar.faceId, () => selectedAvatar.suitComboId],
  () => {
    saveProfileToStorage()
    if (currentSessionId.value && roomPhase.value !== 'racing') {
      updateProfile({
        playerName: playerName.value.trim() || 'Driver',
        kartId: selectedKartId.value,
        avatar: { ...selectedAvatar },
        color: selectedSuitCombo.value.suit1
      })
    }
  }
)

const selectFace = (faceId: string) => {
  selectedAvatar.faceId = faceId
  recordAndPlayFaceSound(faceId, 'select')
}

const selectSuitCombo = (comboId: string) => {
  selectedAvatar.suitComboId = comboId
}

// Keep host's course selection synced with room's selectedCourseId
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

// Play win/lose sound when race results arrive
watch(
  () => room.value?.lastResults?.raceId,
  (raceId, prevRaceId) => {
    if (!raceId || raceId === prevRaceId || !room.value?.lastResults) return
    const myEntry = room.value.lastResults.entries.find(e => e.playerId === myPeerId.value)
    if (myEntry) {
      recordAndPlayFaceSound(
        myEntry.avatar.faceId,
        myEntry.position === 1 ? 'win' : 'lose'
      )
    }
  }
)

// Prepare course & all players' karts whenever a race starts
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

    if (preparedRaceId.value === raceId && loadedCourseData.value) {
      return
    }

    const targetCourseId = raceCourseId || currentCourseId.value || 'mario-circuit-prototype'
    isPreparingRaceAssets.value = true

    try {
      let course: CourseData | null = null
      try {
        const res = await $fetch<{ course: CourseData }>(`/api/courses/${targetCourseId}`)
        course = res.course
      } catch {
        course = createDefaultCourse()
      }

      const playerKartIds = new Set<string>([
        selectedKartId.value,
        ...(room.value?.players.map(p => p.kartId) ?? [])
      ])
      const loadedCars = await Promise.all(
        Array.from(playerKartIds).map(id => ensureCarLoaded(id))
      )

      const modelUrls: string[] = [AVATAR_MODEL_URL]
      for (const m of course.meshes) {
        if (m.file && m.file.trim()) modelUrls.push(m.file.trim())
      }
      for (const col of course.colliders) {
        if (col.type === 'mesh' && col.file && col.file.trim()) {
          modelUrls.push(col.file.trim())
        }
      }
      for (const c of loadedCars) {
        for (const m of c.models) {
          if (m.file && m.file.trim()) modelUrls.push(m.file.trim())
        }
        for (const w of c.wheels) {
          if (w.file && w.file.trim()) modelUrls.push(w.file.trim())
        }
      }

      await preloadAssets(
        modelUrls,
        AVATAR_FACES.map(f => f.texture),
        (done, total) => {
          assetLoadProgress.value = { done, total }
        }
      )

      loadedCourseData.value = course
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

const handleCreateSession = () => {
  createSession(
    newSessionName.value.trim() || `Grand Prix #${sessions.value.length + 1}`,
    playerName.value.trim() || 'Driver',
    selectedSuitCombo.value.suit1,
    selectedCourseId.value,
    selectedKartId.value,
    { ...selectedAvatar }
  )
}

const handleJoinSession = (sessionId: string) => {
  joinSession(
    sessionId,
    playerName.value.trim() || 'Driver',
    selectedSuitCombo.value.suit1,
    selectedKartId.value,
    { ...selectedAvatar }
  )
}

const handleHostSelectCourse = (courseId: string) => {
  selectedCourseId.value = courseId
  leaderboardCourseFilter.value = courseId
  if (isHost.value) {
    selectCourse(courseId)
  }
}

const handleHostStartRace = () => {
  if (!isHost.value) return
  startRace(selectedCourseId.value)
}

const handleLapProgress = (payload: { lap: number, checkpoint: number, bestLapMs: number | null }) => {
  sendRaceProgress(payload.lap, payload.checkpoint, payload.bestLapMs)
}

const handleRaceFinish = (payload: { timeMs: number, bestLapMs: number | null }) => {
  notifyPlayerFinished(payload.timeMs, payload.bestLapMs)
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
  const found = availableCourses.value.find(c => c.id === courseId)
  return found?.name || courseId
}

const carNameById = (kartId?: string | null) => {
  if (!kartId) return 'Turbo Office Chair'
  const found = availableCars.value.find(c => c.id === kartId)
  return found?.name || carsById.value[kartId]?.meta.name || kartId
}

const activeTrackLeaderboard = computed(() => {
  if (!leaderboard.value?.tracks) return null
  return leaderboard.value.tracks[leaderboardCourseFilter.value] ?? null
})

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

const rankAccentClass = (rank: number) => {
  if (rank === 1) return 'bg-[#f5b700] text-zinc-950'
  if (rank === 2) return 'bg-stone-300 text-zinc-950'
  if (rank === 3) return 'bg-amber-700 text-white'
  return 'bg-white/8 text-stone-300'
}
</script>

<template>
  <div
    ref="menuRootRef"
    class="racing-bg min-h-screen text-stone-100"
  >
    <!-- =================================================================== -->
    <!-- 1. MAIN MENU: 3D Garage Showcase + Play / Garage / Records          -->
    <!-- =================================================================== -->
    <div
      v-if="!currentSessionId"
      class="flex min-h-screen flex-col"
    >
      <!-- Top Motorsport Bar -->
      <header class="border-b border-white/10 bg-[#12151c]/95 backdrop-blur">
        <div class="checkered-accent h-1 w-full opacity-90" />
        <div class="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 py-3">
          <!-- Brand -->
          <div class="flex items-center gap-3">
            <span class="checkered-bar inline-block h-7 w-3 -skew-x-12 rounded-xs border border-white/20" />
            <div class="leading-none">
              <h1 class="font-display text-3xl font-extrabold tracking-wider text-white uppercase italic">
                KART <span class="text-[#f5b700]">PARTY</span>
              </h1>
            </div>
          </div>

          <!-- Primary Tabs (LB / RB on Xbox) -->
          <nav class="flex items-center gap-1.5">
            <span
              v-if="isGamepadConnected"
              class="gp-glyph gp-bumper mr-1"
            >LB</span>

            <button
              v-for="tab in HOME_TABS"
              :key="tab.id"
              type="button"
              data-gp-item
              class="font-display relative -skew-x-10 cursor-pointer border px-5 py-1.5 text-lg font-bold tracking-wider uppercase transition"
              :class="homeTab === tab.id
                ? 'border-[#f5b700] bg-[#f5b700] text-zinc-950'
                : 'border-white/10 bg-white/4 text-stone-300 hover:border-white/25 hover:bg-white/8 hover:text-white'"
              @click="homeTab = tab.id"
            >
              <span class="inline-block skew-x-10">{{ tab.label }}</span>
            </button>

            <span
              v-if="isGamepadConnected"
              class="gp-glyph gp-bumper ml-1"
            >RB</span>
          </nav>

          <!-- Tools & Live Status -->
          <div class="flex items-center gap-2">
            <NuxtLink
              to="/editor"
              data-gp-item
              class="rounded border border-white/10 bg-white/4 px-3 py-1.5 text-xs font-semibold tracking-wide text-stone-300 uppercase transition hover:border-white/25 hover:text-white"
            >
              Track Editor
            </NuxtLink>
            <NuxtLink
              to="/car-editor"
              data-gp-item
              class="rounded border border-white/10 bg-white/4 px-3 py-1.5 text-xs font-semibold tracking-wide text-stone-300 uppercase transition hover:border-white/25 hover:text-white"
            >
              Kart Editor
            </NuxtLink>

            <div
              v-if="isGamepadConnected"
              class="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1.5 text-xs font-semibold text-emerald-300"
              :title="gamepadName"
            >
              <UIcon
                name="i-lucide-gamepad-2"
                class="size-3.5"
              />
              <span class="hidden sm:inline">{{ gamepadName }}</span>
            </div>

            <div
              class="flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold uppercase"
              :class="isConnected
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'"
            >
              <span
                class="size-2 rounded-full"
                :class="isConnected ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'"
              />
              {{ isConnected ? 'Online' : 'Offline' }}
            </div>
          </div>
        </div>
      </header>

      <!-- Error Strip -->
      <div
        v-if="errorMessage"
        class="mx-auto mt-3 w-full max-w-[1440px] px-5"
      >
        <div class="flex items-center gap-2 rounded border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-sm font-medium text-red-200">
          <UIcon
            name="i-lucide-alert-triangle"
            class="size-4 shrink-0 text-red-400"
          />
          <span>{{ errorMessage }}</span>
        </div>
      </div>

      <!-- Main Body -->
      <main class="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-5 py-5">
        <!-- PLAY & GARAGE: Big 3D Showroom Left + Focused Right Panel -->
        <div
          v-if="homeTab === 'play' || homeTab === 'garage'"
          class="grid flex-1 gap-5 lg:grid-cols-12"
        >
          <!-- LEFT: Live 3D Pit-Lane Kart Showcase -->
          <section class="relative flex min-h-[380px] flex-col overflow-hidden rounded-lg border border-white/12 bg-[#111317] lg:col-span-7 lg:min-h-[560px]">
            <!-- 3D Viewport -->
            <div class="relative flex-1">
              <ClientOnly>
                <TresCanvas shadows>
                  <Suspense>
                    <KartPreview
                      :car="previewCarData"
                      :avatar="selectedAvatar"
                      :accent-color="selectedSuitCombo.suit1"
                    />
                  </Suspense>
                </TresCanvas>
              </ClientOnly>

              <!-- Top-left Driver Tag Overlay -->
              <div class="pointer-events-none absolute top-4 left-4 flex items-center gap-3 rounded border border-white/12 bg-[#0e1015]/85 px-3 py-2 backdrop-blur-sm">
                <img
                  :src="selectedFace.thumbnail || selectedFace.texture"
                  :alt="selectedFace.name"
                  class="size-10 rounded-full border-2 object-cover"
                  :style="{ borderColor: selectedSuitCombo.suit1 }"
                >
                <div class="leading-tight">
                  <div class="font-display text-xl font-bold tracking-wide text-white uppercase">
                    {{ playerName || 'Driver' }}
                  </div>
                  <div class="flex items-center gap-1.5 text-xs text-stone-400">
                    <span>{{ selectedFace.name }}</span>
                    <span>&middot;</span>
                    <span class="inline-flex items-center gap-1">
                      <span class="inline-flex size-2.5 overflow-hidden rounded-full">
                        <span
                          class="h-full w-1/2"
                          :style="{ backgroundColor: selectedSuitCombo.suit1 }"
                        />
                        <span
                          class="h-full w-1/2"
                          :style="{ backgroundColor: selectedSuitCombo.suit2 }"
                        />
                      </span>
                      {{ selectedSuitCombo.name }}
                    </span>
                  </div>
                </div>
              </div>

              <!-- Top-right Turntable Hint -->
              <div
                v-if="isGamepadConnected"
                class="pointer-events-none absolute top-4 right-4 flex items-center gap-1.5 rounded border border-white/10 bg-[#0e1015]/80 px-2.5 py-1 text-[11px] font-medium text-stone-300 backdrop-blur-sm"
              >
                <span class="gp-glyph gp-bumper">RS</span>
                <span>Rotate</span>
              </div>

              <!-- Bottom Kart Telemetry Overlay -->
              <div class="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0b0d11] via-[#0b0d11]/90 to-transparent px-5 pt-10 pb-4">
                <div class="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <div class="text-[11px] font-bold tracking-widest text-[#f5b700] uppercase">
                      {{ previewCarData.meta.archetype.replace('_', ' ') }}
                    </div>
                    <h2 class="font-display text-4xl font-extrabold tracking-wide text-white uppercase italic">
                      {{ previewCarData.meta.name }}
                    </h2>
                  </div>

                  <!-- Clean Telemetry Bars -->
                  <div class="grid w-full max-w-xs grid-cols-3 gap-3">
                    <div>
                      <div class="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-stone-400 uppercase">
                        <span>Speed</span>
                        <span class="font-mono-num text-stone-200">{{ previewCarData.meta.stats.maxSpeed }}</span>
                      </div>
                      <div class="h-1.5 overflow-hidden rounded-xs bg-white/10">
                        <div
                          class="h-full bg-[#f5b700] transition-all duration-300"
                          :style="{ width: `${statPercent(previewCarData.meta.stats.maxSpeed, 35)}%` }"
                        />
                      </div>
                    </div>

                    <div>
                      <div class="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-stone-400 uppercase">
                        <span>Accel</span>
                        <span class="font-mono-num text-stone-200">{{ previewCarData.meta.stats.acceleration }}</span>
                      </div>
                      <div class="h-1.5 overflow-hidden rounded-xs bg-white/10">
                        <div
                          class="h-full bg-emerald-400 transition-all duration-300"
                          :style="{ width: `${statPercent(previewCarData.meta.stats.acceleration, 45)}%` }"
                        />
                      </div>
                    </div>

                    <div>
                      <div class="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-stone-400 uppercase">
                        <span>Grip</span>
                        <span class="font-mono-num text-stone-200">{{ previewCarData.meta.stats.turnSpeed }}</span>
                      </div>
                      <div class="h-1.5 overflow-hidden rounded-xs bg-white/10">
                        <div
                          class="h-full bg-sky-400 transition-all duration-300"
                          :style="{ width: `${statPercent(previewCarData.meta.stats.turnSpeed, 4.2)}%` }"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- RIGHT: PLAY TAB (Driver Tag + Lobbies + Host) -->
          <section
            v-if="homeTab === 'play'"
            class="flex flex-col gap-4 lg:col-span-5"
          >
            <!-- Driver Name & Quick Garage Switch -->
            <div class="rounded-lg border border-white/10 bg-[#151821] p-4">
              <div class="mb-2 flex items-center justify-between">
                <label
                  for="driver-name-input"
                  class="text-[11px] font-bold tracking-widest text-stone-400 uppercase"
                >
                  Driver Tag
                </label>
                <button
                  type="button"
                  data-gp-item
                  class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#f5b700] hover:underline"
                  @click="homeTab = 'garage'"
                >
                  <span
                    v-if="isGamepadConnected"
                    class="gp-glyph gp-face gp-y"
                  >Y</span>
                  <span>Customize Kart &amp; Suit</span>
                </button>
              </div>
              <input
                id="driver-name-input"
                v-model="playerName"
                type="text"
                maxlength="24"
                placeholder="Your name"
                class="w-full rounded border border-white/15 bg-[#0e1015] px-3 py-2 text-sm font-semibold text-white placeholder-stone-500 focus:border-[#f5b700] focus:outline-none"
              >
            </div>

            <!-- Open Lobbies -->
            <div class="flex flex-1 flex-col rounded-lg border border-white/10 bg-[#151821] p-4">
              <div class="mb-3 flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <h2 class="font-display text-xl font-bold tracking-wider text-white uppercase">
                    Open Lobbies
                  </h2>
                  <span class="font-mono-num rounded bg-white/10 px-2 py-0.5 text-xs font-bold text-stone-300">
                    {{ sessions.length }}
                  </span>
                </div>
                <button
                  type="button"
                  data-gp-item
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/10 bg-white/4 px-2.5 py-1 text-xs font-semibold text-stone-300 transition hover:border-white/25 hover:text-white"
                  @click="refreshSessions"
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
                class="flex flex-1 flex-col items-center justify-center rounded border border-dashed border-white/10 bg-[#10131a] py-7 text-center"
              >
                <p class="font-display text-lg font-bold tracking-wide text-stone-300 uppercase">
                  No Active Lobbies
                </p>
                <p class="mt-0.5 text-xs text-stone-500">
                  Start a room below to race with friends.
                </p>
              </div>

              <div
                v-else
                class="max-h-56 space-y-2 overflow-y-auto pr-1"
              >
                <div
                  v-for="(session, idx) in sessions"
                  :key="session.id"
                  class="flex items-center justify-between gap-3 rounded border border-white/10 bg-[#10131a] px-3.5 py-2.5 transition hover:border-white/20"
                >
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="truncate text-sm font-bold text-white">{{ session.name }}</span>
                      <span
                        class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase"
                        :class="session.phase === 'racing'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-emerald-500/20 text-emerald-300'"
                      >
                        {{ session.phase === 'racing' ? 'In Race' : 'Lobby' }}
                      </span>
                    </div>
                    <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-400">
                      <span class="font-medium text-stone-300">{{ courseNameById(session.courseId) }}</span>
                      <span>&middot;</span>
                      <span>{{ session.players.length }} {{ session.players.length === 1 ? 'driver' : 'drivers' }}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-gp-item
                    :data-gp-default="idx === 0 ? 'true' : undefined"
                    :disabled="!isConnected"
                    class="font-display shrink-0 cursor-pointer rounded px-4 py-1.5 text-base font-extrabold tracking-wider uppercase transition disabled:cursor-not-allowed disabled:opacity-40"
                    :class="session.phase === 'racing'
                      ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
                      : 'bg-[#f5b700] text-zinc-950 hover:bg-[#ffc629]'"
                    @click="handleJoinSession(session.id)"
                  >
                    {{ session.phase === 'racing' ? 'Wait' : 'Join' }}
                  </button>
                </div>
              </div>
            </div>

            <!-- Host New Party -->
            <form
              class="rounded-lg border border-white/10 bg-[#151821] p-4"
              @submit.prevent="handleCreateSession"
            >
              <div class="mb-3 flex items-center justify-between">
                <h2 class="font-display text-xl font-bold tracking-wider text-white uppercase">
                  Host Party
                </h2>
                <span class="text-[11px] font-medium text-stone-500">
                  {{ availableCourses.length }} tracks
                </span>
              </div>

              <div class="space-y-3">
                <input
                  v-model="newSessionName"
                  type="text"
                  maxlength="32"
                  placeholder="Room name"
                  class="w-full rounded border border-white/15 bg-[#0e1015] px-3 py-2 text-sm font-medium text-white placeholder-stone-500 focus:border-[#f5b700] focus:outline-none"
                >

                <!-- Track Selector Pills (Controller-friendly!) -->
                <div class="grid grid-cols-2 gap-1.5">
                  <button
                    v-for="c in availableCourses"
                    :key="c.id"
                    type="button"
                    data-gp-item
                    class="flex cursor-pointer items-center justify-between rounded border px-2.5 py-2 text-left transition"
                    :class="selectedCourseId === c.id
                      ? 'border-[#f5b700] bg-[#f5b700]/12 text-white'
                      : 'border-white/10 bg-[#10131a] text-stone-400 hover:border-white/25 hover:text-stone-200'"
                    @click="selectedCourseId = c.id"
                  >
                    <span class="truncate text-xs font-bold">{{ c.name }}</span>
                    <span class="font-mono-num ml-1.5 shrink-0 text-[10px] text-stone-400">{{ c.laps }}L</span>
                  </button>
                </div>

                <button
                  type="submit"
                  data-gp-item
                  :data-gp-default="sessions.length === 0 ? 'true' : undefined"
                  :disabled="!isConnected"
                  class="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-[#f5b700] px-4 py-2.5 text-xl font-extrabold tracking-wider text-zinc-950 uppercase transition hover:bg-[#ffc629] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span
                    v-if="isGamepadConnected"
                    class="gp-glyph gp-bumper"
                  >START</span>
                  <span>Create Party Lobby</span>
                </button>
              </div>
            </form>
          </section>

          <!-- RIGHT: GARAGE TAB (Kart, Face, Racing Suit) -->
          <section
            v-else-if="homeTab === 'garage'"
            class="flex flex-col gap-4 lg:col-span-5"
          >
            <!-- Kart Picker -->
            <div class="rounded-lg border border-white/10 bg-[#151821] p-4">
              <div class="mb-2.5 text-[11px] font-bold tracking-widest text-stone-400 uppercase">
                Chassis
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="(car, idx) in availableCars"
                  :key="car.id"
                  type="button"
                  data-gp-item
                  :data-gp-default="idx === 0 ? 'true' : undefined"
                  class="flex cursor-pointer flex-col items-start rounded border px-3 py-2.5 text-left transition"
                  :class="selectedKartId === car.id
                    ? 'border-[#f5b700] bg-[#f5b700]/12 text-white'
                    : 'border-white/10 bg-[#10131a] text-stone-300 hover:border-white/25'"
                  @click="selectedKartId = car.id"
                >
                  <span class="font-display text-lg leading-tight font-bold tracking-wide uppercase">
                    {{ car.name }}
                  </span>
                  <span class="mt-0.5 text-[11px] text-stone-400 capitalize">
                    {{ car.archetype.replace('_', ' ') }}
                  </span>
                </button>
              </div>
            </div>

            <!-- Driver Face Picker -->
            <div class="rounded-lg border border-white/10 bg-[#151821] p-4">
              <div class="mb-2.5 flex items-center justify-between">
                <span class="text-[11px] font-bold tracking-widest text-stone-400 uppercase">
                  Driver
                </span>
                <span class="text-xs font-semibold text-stone-300">
                  {{ selectedFace.name }}
                </span>
              </div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="face in AVATAR_FACES"
                  :key="face.id"
                  type="button"
                  data-gp-item
                  class="flex cursor-pointer items-center gap-2.5 rounded border px-2.5 py-2 text-left transition"
                  :class="selectedAvatar.faceId === face.id
                    ? 'border-[#f5b700] bg-[#f5b700]/12 text-white'
                    : 'border-white/10 bg-[#10131a] text-stone-300 hover:border-white/25'"
                  @click="selectFace(face.id)"
                >
                  <img
                    :src="face.thumbnail || face.texture"
                    :alt="face.name"
                    class="size-9 shrink-0 rounded-full border border-white/20 object-cover"
                  >
                  <span class="truncate text-sm font-bold">{{ face.name }}</span>
                </button>
              </div>
            </div>

            <!-- Suit Color Swatches -->
            <div class="flex-1 rounded-lg border border-white/10 bg-[#151821] p-4">
              <div class="mb-3 flex items-center justify-between">
                <span class="text-[11px] font-bold tracking-widest text-stone-400 uppercase">
                  Racing Suit
                </span>
                <span class="text-xs font-bold text-[#f5b700]">
                  {{ selectedSuitCombo.name }}
                </span>
              </div>

              <div class="grid grid-cols-4 gap-2">
                <button
                  v-for="combo in SUIT_COLOR_COMBOS"
                  :key="combo.id"
                  type="button"
                  data-gp-item
                  class="flex cursor-pointer flex-col items-center gap-1.5 rounded border p-2 transition"
                  :class="selectedAvatar.suitComboId === combo.id
                    ? 'border-[#f5b700] bg-[#f5b700]/12 text-white'
                    : 'border-white/10 bg-[#10131a] text-stone-400 hover:border-white/25 hover:text-stone-200'"
                  :title="combo.name"
                  @click="selectSuitCombo(combo.id)"
                >
                  <span class="flex size-7 overflow-hidden rounded-full border border-white/25">
                    <span
                      class="h-full w-1/2"
                      :style="{ backgroundColor: combo.suit1 }"
                    />
                    <span
                      class="h-full w-1/2"
                      :style="{ backgroundColor: combo.suit2 }"
                    />
                  </span>
                  <span class="w-full truncate text-center text-[10px] font-semibold">
                    {{ combo.name.split(' ')[0] }}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- RECORDS TAB: Global Standings & Track Time Trials -->
        <section
          v-else
          class="flex-1 rounded-lg border border-white/10 bg-[#151821] p-5"
        >
          <div class="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div class="flex items-center gap-3">
              <h2 class="font-display text-2xl font-extrabold tracking-wider text-white uppercase italic">
                Global Standings
              </h2>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  data-gp-item
                  data-gp-default="true"
                  class="cursor-pointer rounded px-3 py-1 text-xs font-bold tracking-wider uppercase transition"
                  :class="leaderboardTab === 'overall'
                    ? 'bg-[#f5b700] text-zinc-950'
                    : 'bg-white/6 text-stone-300 hover:bg-white/12'"
                  @click="leaderboardTab = 'overall'"
                >
                  Championship
                </button>
                <button
                  type="button"
                  data-gp-item
                  class="cursor-pointer rounded px-3 py-1 text-xs font-bold tracking-wider uppercase transition"
                  :class="leaderboardTab === 'tracks'
                    ? 'bg-[#f5b700] text-zinc-950'
                    : 'bg-white/6 text-stone-300 hover:bg-white/12'"
                  @click="leaderboardTab = 'tracks'"
                >
                  Track Records
                </button>
              </div>
            </div>

            <button
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/10 bg-white/4 px-3 py-1.5 text-xs font-semibold text-stone-300 hover:border-white/25 hover:text-white"
              @click="refreshLeaderboard"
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

          <!-- Overall Points & Wins -->
          <div v-if="leaderboardTab === 'overall'">
            <div
              v-if="!leaderboard?.overall?.length"
              class="py-16 text-center"
            >
              <p class="font-display text-xl font-bold tracking-wide text-stone-300 uppercase">
                No Races Recorded Yet
              </p>
              <p class="mt-1 text-xs text-stone-500">
                Complete a race to post your first global rank.
              </p>
            </div>

            <div
              v-else
              class="overflow-x-auto"
            >
              <table class="w-full text-left text-sm">
                <thead class="border-b border-white/10 text-[11px] font-bold tracking-widest text-stone-400 uppercase">
                  <tr>
                    <th class="py-2.5 pr-4">
                      Pos
                    </th>
                    <th class="py-2.5 pr-4">
                      Driver
                    </th>
                    <th class="py-2.5 pr-4">
                      Pts
                    </th>
                    <th class="py-2.5 pr-4">
                      Wins
                    </th>
                    <th class="py-2.5 pr-4">
                      Podiums
                    </th>
                    <th class="py-2.5">
                      Races
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-white/6">
                  <tr
                    v-for="(row, idx) in leaderboard.overall"
                    :key="row.username"
                    class="transition hover:bg-white/4"
                  >
                    <td class="py-3 pr-4">
                      <span
                        class="font-display inline-flex min-w-9 items-center justify-center rounded px-2 py-0.5 text-base font-extrabold"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                    </td>
                    <td class="py-3 pr-4 font-bold text-white">
                      <div class="flex items-center gap-2.5">
                        <img
                          :src="getAvatarFace(row.faceId).texture"
                          :alt="row.faceId"
                          class="size-7 rounded-full border border-white/15 object-cover"
                        >
                        <span>{{ row.username }}</span>
                      </div>
                    </td>
                    <td class="font-mono-num py-3 pr-4 font-bold text-[#f5b700]">
                      {{ row.points }}
                    </td>
                    <td class="font-mono-num py-3 pr-4 text-stone-200">
                      {{ row.wins }}
                    </td>
                    <td class="font-mono-num py-3 pr-4 text-stone-300">
                      {{ row.podiums }}
                    </td>
                    <td class="font-mono-num py-3 text-stone-400">
                      {{ row.races }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Per-Track Times -->
          <div
            v-else
            class="space-y-5"
          >
            <div class="flex flex-wrap gap-2">
              <button
                v-for="c in availableCourses"
                :key="c.id"
                type="button"
                data-gp-item
                class="cursor-pointer rounded border px-3 py-1.5 text-xs font-bold transition"
                :class="leaderboardCourseFilter === c.id
                  ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                  : 'border-white/10 bg-[#10131a] text-stone-400 hover:border-white/25 hover:text-stone-200'"
                @click="leaderboardCourseFilter = c.id"
              >
                {{ c.name }}
              </button>
            </div>

            <div
              v-if="!activeTrackLeaderboard || (!activeTrackLeaderboard.bestTimes.length && !activeTrackLeaderboard.bestLaps.length)"
              class="py-12 text-center text-sm text-stone-500"
            >
              No time records on {{ courseNameById(leaderboardCourseFilter) }} yet.
            </div>

            <div
              v-else
              class="grid gap-6 md:grid-cols-2"
            >
              <div>
                <h3 class="mb-3 text-[11px] font-bold tracking-widest text-stone-400 uppercase">
                  Fastest Race Times
                </h3>
                <div class="space-y-1.5">
                  <div
                    v-for="(entry, idx) in activeTrackLeaderboard.bestTimes"
                    :key="`race-${entry.username}`"
                    class="flex items-center justify-between rounded border border-white/8 bg-[#10131a] px-3 py-2 text-sm"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="font-display inline-flex w-8 justify-center rounded py-0.5 text-xs font-extrabold"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                      <img
                        :src="getAvatarFace(entry.faceId).texture"
                        :alt="entry.faceId"
                        class="size-6 rounded-full object-cover"
                      >
                      <span class="font-semibold text-white">{{ entry.username }}</span>
                    </div>
                    <span class="font-mono-num font-bold text-[#f5b700]">
                      {{ formatRaceTime(entry.timeMs) }}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 class="mb-3 text-[11px] font-bold tracking-widest text-stone-400 uppercase">
                  Fastest Single Laps
                </h3>
                <div class="space-y-1.5">
                  <div
                    v-for="(entry, idx) in activeTrackLeaderboard.bestLaps"
                    :key="`lap-${entry.username}`"
                    class="flex items-center justify-between rounded border border-white/8 bg-[#10131a] px-3 py-2 text-sm"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="font-display inline-flex w-8 justify-center rounded py-0.5 text-xs font-extrabold"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                      <img
                        :src="getAvatarFace(entry.faceId).texture"
                        :alt="entry.faceId"
                        class="size-6 rounded-full object-cover"
                      >
                      <span class="font-semibold text-white">{{ entry.username }}</span>
                    </div>
                    <span class="font-mono-num font-bold text-emerald-400">
                      {{ formatRaceTime(entry.timeMs) }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <!-- Bottom Console Controls Bar -->
      <footer class="border-t border-white/8 bg-[#111319]/90 px-5 py-2 text-xs text-stone-400">
        <div class="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div
            v-if="isGamepadConnected"
            class="flex flex-wrap items-center gap-4"
          >
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-face gp-a">A</span> Select
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-face gp-b">B</span> Back
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-bumper">LB</span>
              <span class="gp-glyph gp-bumper">RB</span> Tabs
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-face gp-y">Y</span> Garage
            </span>
            <span
              v-if="homeTab === 'play'"
              class="inline-flex items-center gap-1.5"
            >
              <span class="gp-glyph gp-bumper">START</span> Host Party
            </span>
          </div>

          <div
            v-else
            class="flex items-center gap-3 text-stone-500"
          >
            <span>Drive: <strong class="text-stone-300">WASD / Arrows</strong></span>
            <span>&middot;</span>
            <span>Drift: <strong class="text-stone-300">Space</strong></span>
            <span>&middot;</span>
            <span>Item: <strong class="text-stone-300">E / Shift</strong></span>
            <span>&middot;</span>
            <span>Xbox Controller supported automatically</span>
          </div>

          <div class="font-mono-num text-[11px] text-stone-500">
            {{ activeInputMode === 'gamepad' ? 'XBOX INPUT ACTIVE' : 'KEYBOARD + MOUSE' }}
          </div>
        </div>
      </footer>
    </div>

    <!-- =================================================================== -->
    <!-- 2. PARTY LOBBY: Starting Grid, Host Track Select & Results          -->
    <!-- =================================================================== -->
    <div
      v-else-if="roomPhase === 'lobby'"
      class="flex min-h-screen flex-col"
    >
      <header class="border-b border-white/10 bg-[#12151c]/95 backdrop-blur">
        <div class="checkered-accent h-1 w-full opacity-90" />
        <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div class="flex items-center gap-3">
            <span class="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold tracking-widest text-emerald-300 uppercase">
              Lobby
            </span>
            <h1 class="font-display text-3xl font-extrabold tracking-wide text-white uppercase italic">
              {{ currentSessionName }}
            </h1>
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/15 bg-white/6 px-3.5 py-1.5 text-xs font-bold tracking-wider text-stone-200 uppercase transition hover:border-[#f5b700] hover:text-white"
              @click="showLobbyCustomizer = !showLobbyCustomizer"
            >
              <span
                v-if="isGamepadConnected"
                class="gp-glyph gp-face gp-y"
              >Y</span>
              <span>{{ showLobbyCustomizer ? 'Close Garage' : 'Garage' }}</span>
            </button>

            <button
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-red-500/35 bg-red-500/12 px-3.5 py-1.5 text-xs font-bold tracking-wider text-red-300 uppercase transition hover:bg-red-500/20"
              @click="leaveSession"
            >
              <span>Leave</span>
            </button>
          </div>
        </div>
      </header>

      <main class="mx-auto w-full max-w-6xl flex-1 space-y-5 px-5 py-5">
        <!-- Quick Garage Drawer inside Lobby -->
        <section
          v-if="showLobbyCustomizer"
          class="grid gap-5 rounded-lg border border-[#f5b700]/40 bg-[#151821] p-4 md:grid-cols-12"
        >
          <div class="h-56 overflow-hidden rounded border border-white/10 bg-[#111317] md:col-span-4">
            <ClientOnly>
              <TresCanvas shadows>
                <Suspense>
                  <KartPreview
                    :car="previewCarData"
                    :avatar="selectedAvatar"
                    :accent-color="selectedSuitCombo.suit1"
                  />
                </Suspense>
              </TresCanvas>
            </ClientOnly>
          </div>

          <div class="space-y-4 md:col-span-8">
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                  Driver Tag
                </label>
                <input
                  v-model="playerName"
                  type="text"
                  maxlength="24"
                  class="w-full rounded border border-white/15 bg-[#0e1015] px-3 py-2 text-sm font-semibold text-white focus:border-[#f5b700] focus:outline-none"
                >
              </div>

              <div>
                <label class="mb-1 block text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                  Kart
                </label>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="car in availableCars"
                    :key="car.id"
                    type="button"
                    data-gp-item
                    class="cursor-pointer rounded border px-2.5 py-1.5 text-xs font-bold transition"
                    :class="selectedKartId === car.id
                      ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                      : 'border-white/10 bg-[#10131a] text-stone-400 hover:text-white'"
                    @click="selectedKartId = car.id"
                  >
                    {{ car.name }}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div class="mb-1.5 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                Driver Face
              </div>
              <div class="flex flex-wrap gap-2">
                <button
                  v-for="face in AVATAR_FACES"
                  :key="face.id"
                  type="button"
                  data-gp-item
                  class="inline-flex cursor-pointer items-center gap-2 rounded border px-2.5 py-1.5 text-xs font-bold transition"
                  :class="selectedAvatar.faceId === face.id
                    ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                    : 'border-white/10 bg-[#10131a] text-stone-300 hover:border-white/25'"
                  @click="selectFace(face.id)"
                >
                  <img
                    :src="face.thumbnail || face.texture"
                    :alt="face.name"
                    class="size-6 rounded-full object-cover"
                  >
                  <span>{{ face.name }}</span>
                </button>
              </div>
            </div>

            <div>
              <div class="mb-1.5 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                Suit Colors &mdash; <span class="text-[#f5b700]">{{ selectedSuitCombo.name }}</span>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="combo in SUIT_COLOR_COMBOS"
                  :key="combo.id"
                  type="button"
                  data-gp-item
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition"
                  :class="selectedAvatar.suitComboId === combo.id
                    ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                    : 'border-white/10 bg-[#10131a] text-stone-400 hover:text-stone-200'"
                  @click="selectSuitCombo(combo.id)"
                >
                  <span class="flex size-3.5 overflow-hidden rounded-full border border-white/20">
                    <span
                      class="h-full w-1/2"
                      :style="{ backgroundColor: combo.suit1 }"
                    />
                    <span
                      class="h-full w-1/2"
                      :style="{ backgroundColor: combo.suit2 }"
                    />
                  </span>
                  <span>{{ combo.name }}</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Last Race Classification -->
        <section
          v-if="room?.lastResults"
          class="overflow-hidden rounded-lg border border-[#f5b700]/40 bg-[#151821]"
        >
          <div class="flex items-center justify-between border-b border-white/10 bg-[#1a1e29] px-4 py-3">
            <div class="flex items-center gap-2.5">
              <span class="checkered-bar inline-block h-4 w-4 rounded-xs" />
              <h2 class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic">
                Race Results &mdash; {{ room.lastResults.courseName }}
              </h2>
            </div>
            <span class="font-mono-num text-xs font-bold text-[#f5b700]">
              {{ room.lastResults.laps }} LAPS
            </span>
          </div>

          <div class="overflow-x-auto px-4 py-2">
            <table class="w-full text-left text-sm">
              <thead class="border-b border-white/10 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                <tr>
                  <th class="py-2 pr-3">
                    Pos
                  </th>
                  <th class="py-2 pr-3">
                    Driver
                  </th>
                  <th class="py-2 pr-3">
                    Kart
                  </th>
                  <th class="py-2 pr-3">
                    Time
                  </th>
                  <th class="py-2 pr-3">
                    Best Lap
                  </th>
                  <th class="py-2">
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-white/6">
                <tr
                  v-for="entry in room.lastResults.entries"
                  :key="entry.playerId"
                  :class="entry.playerId === myPeerId ? 'bg-[#f5b700]/10' : ''"
                >
                  <td class="py-2.5 pr-3">
                    <span
                      class="font-display inline-flex w-9 justify-center rounded py-0.5 text-sm font-extrabold"
                      :class="rankAccentClass(entry.position)"
                    >
                      {{ ordinal(entry.position) }}
                    </span>
                  </td>
                  <td class="py-2.5 pr-3 font-bold text-white">
                    <div class="flex items-center gap-2">
                      <img
                        :src="getAvatarFace(entry.avatar.faceId).texture"
                        :alt="entry.avatar.faceId"
                        class="size-7 rounded-full border-2 object-cover"
                        :style="{ borderColor: getSuitCombo(entry.avatar.suitComboId).suit1 }"
                      >
                      <span>{{ entry.name }}</span>
                    </div>
                  </td>
                  <td class="py-2.5 pr-3 text-stone-400">
                    {{ carNameById(entry.kartId) }}
                  </td>
                  <td class="font-mono-num py-2.5 pr-3 font-semibold text-white">
                    {{ entry.finished ? formatRaceTime(entry.timeMs) : 'DNF' }}
                  </td>
                  <td class="font-mono-num py-2.5 pr-3 text-stone-400">
                    {{ formatRaceTime(entry.bestLapMs) }}
                  </td>
                  <td class="font-mono-num py-2.5 font-bold text-[#f5b700]">
                    +{{ entry.points }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Starting Grid + Track Select -->
        <div class="grid gap-5 md:grid-cols-12">
          <!-- Roster -->
          <section class="rounded-lg border border-white/10 bg-[#151821] p-4 md:col-span-7">
            <div class="mb-3 flex items-center justify-between">
              <h2 class="font-display text-xl font-extrabold tracking-wider text-white uppercase">
                Starting Grid
              </h2>
              <span class="font-mono-num text-xs font-bold text-stone-400">
                {{ room?.players.length || 1 }} READY
              </span>
            </div>

            <div class="space-y-2">
              <div
                v-for="(p, idx) in (room?.players || [])"
                :key="p.id"
                class="flex items-center justify-between gap-3 rounded border px-3.5 py-2.5"
                :class="p.id === myPeerId
                  ? 'border-[#f5b700]/45 bg-[#f5b700]/8'
                  : 'border-white/8 bg-[#10131a]'"
              >
                <div class="flex items-center gap-3">
                  <span class="font-display w-6 text-center text-lg font-extrabold text-stone-500">
                    {{ idx + 1 }}
                  </span>
                  <img
                    :src="getAvatarFace(p.avatar?.faceId).texture"
                    :alt="p.avatar?.faceId"
                    class="size-10 rounded-full border-2 object-cover"
                    :style="{ borderColor: getSuitCombo(p.avatar?.suitComboId).suit1 }"
                  >
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="font-bold text-white">{{ p.name }}</span>
                      <span
                        v-if="p.id === room?.hostId"
                        class="rounded bg-[#f5b700] px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-zinc-950 uppercase"
                      >
                        Host
                      </span>
                      <span
                        v-if="p.id === myPeerId"
                        class="rounded bg-white/12 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-stone-200 uppercase"
                      >
                        You
                      </span>
                    </div>
                    <div class="mt-0.5 flex items-center gap-2 text-xs text-stone-400">
                      <span class="text-stone-300">{{ carNameById(p.kartId) }}</span>
                      <span>&middot;</span>
                      <span>{{ getAvatarFace(p.avatar?.faceId).name }}</span>
                      <span>&middot;</span>
                      <span class="inline-flex items-center gap-1">
                        <span class="inline-flex size-2.5 overflow-hidden rounded-full">
                          <span
                            class="h-full w-1/2"
                            :style="{ backgroundColor: getSuitCombo(p.avatar?.suitComboId).suit1 }"
                          />
                          <span
                            class="h-full w-1/2"
                            :style="{ backgroundColor: getSuitCombo(p.avatar?.suitComboId).suit2 }"
                          />
                        </span>
                        {{ getSuitCombo(p.avatar?.suitComboId).name }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- Track Select & Start -->
          <section class="flex flex-col rounded-lg border border-white/10 bg-[#151821] p-4 md:col-span-5">
            <div class="mb-3 flex items-center justify-between">
              <h2 class="font-display text-xl font-extrabold tracking-wider text-white uppercase">
                Track
              </h2>
              <span class="text-[11px] font-bold tracking-wider text-stone-400 uppercase">
                {{ isHost ? 'Host Picks' : 'Waiting for Host' }}
              </span>
            </div>

            <div class="flex-1 space-y-2">
              <button
                v-for="c in availableCourses"
                :key="c.id"
                type="button"
                data-gp-item
                :disabled="!isHost"
                class="flex w-full items-center justify-between rounded border px-3.5 py-3 text-left transition"
                :class="[
                  (room?.selectedCourseId || selectedCourseId) === c.id
                    ? 'border-[#f5b700] bg-[#f5b700]/14 text-white'
                    : 'border-white/10 bg-[#10131a] text-stone-300 hover:border-white/25',
                  !isHost ? 'cursor-default opacity-85' : 'cursor-pointer'
                ]"
                @click="handleHostSelectCourse(c.id)"
              >
                <div>
                  <div class="font-display text-lg leading-tight font-bold tracking-wide uppercase">
                    {{ c.name }}
                  </div>
                  <div class="font-mono-num text-[11px] text-stone-400">
                    {{ c.laps }} Laps
                  </div>
                </div>
                <UIcon
                  v-if="(room?.selectedCourseId || selectedCourseId) === c.id"
                  name="i-lucide-check-circle-2"
                  class="size-5 text-[#f5b700]"
                />
              </button>
            </div>

            <div class="mt-4">
              <button
                v-if="isHost"
                type="button"
                data-gp-item
                data-gp-default="true"
                class="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-[#f5b700] px-4 py-3 text-2xl font-extrabold tracking-wider text-zinc-950 uppercase transition hover:bg-[#ffc629]"
                @click="handleHostStartRace"
              >
                <span
                  v-if="isGamepadConnected"
                  class="gp-glyph gp-bumper"
                >START</span>
                <span>Start Race</span>
              </button>

              <div
                v-else
                class="rounded border border-dashed border-white/15 bg-[#10131a] px-4 py-3 text-center text-xs font-semibold tracking-wide text-stone-400 uppercase"
              >
                Waiting for host to launch race...
              </div>
            </div>
          </section>
        </div>

        <!-- Global Leaderboard inside Lobby -->
        <section class="rounded-lg border border-white/10 bg-[#151821] p-4">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-display text-xl font-extrabold tracking-wider text-white uppercase">
              Overall Best
            </h2>

            <div class="flex items-center gap-1.5">
              <span
                v-if="isGamepadConnected"
                class="gp-glyph gp-bumper"
              >LB/RB</span>
              <button
                type="button"
                data-gp-item
                class="cursor-pointer rounded px-2.5 py-1 text-xs font-bold uppercase transition"
                :class="leaderboardTab === 'overall' ? 'bg-[#f5b700] text-zinc-950' : 'bg-white/6 text-stone-300'"
                @click="leaderboardTab = 'overall'"
              >
                Overall
              </button>
              <button
                type="button"
                data-gp-item
                class="cursor-pointer rounded px-2.5 py-1 text-xs font-bold uppercase transition"
                :class="leaderboardTab === 'tracks' ? 'bg-[#f5b700] text-zinc-950' : 'bg-white/6 text-stone-300'"
                @click="leaderboardTab = 'tracks'"
              >
                {{ courseNameById(leaderboardCourseFilter) }}
              </button>
            </div>
          </div>

          <div v-if="leaderboardTab === 'overall'">
            <div
              v-if="!leaderboard?.overall?.length"
              class="py-5 text-center text-xs text-stone-500"
            >
              No global records yet.
            </div>
            <div
              v-else
              class="overflow-x-auto"
            >
              <table class="w-full text-left text-sm">
                <thead class="border-b border-white/10 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                  <tr>
                    <th class="py-2 pr-3">
                      Pos
                    </th>
                    <th class="py-2 pr-3">
                      Driver
                    </th>
                    <th class="py-2 pr-3">
                      Pts
                    </th>
                    <th class="py-2 pr-3">
                      Wins
                    </th>
                    <th class="py-2 pr-3">
                      Podiums
                    </th>
                    <th class="py-2">
                      Races
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-white/6">
                  <tr
                    v-for="(row, idx) in leaderboard.overall"
                    :key="row.username"
                  >
                    <td class="py-2 pr-3 font-bold text-stone-300">
                      {{ ordinal(idx + 1) }}
                    </td>
                    <td class="py-2 pr-3 font-semibold text-white">
                      <div class="flex items-center gap-2">
                        <img
                          :src="getAvatarFace(row.faceId).texture"
                          :alt="row.faceId"
                          class="size-6 rounded-full object-cover"
                        >
                        <span>{{ row.username }}</span>
                      </div>
                    </td>
                    <td class="font-mono-num py-2 pr-3 font-bold text-[#f5b700]">
                      {{ row.points }}
                    </td>
                    <td class="font-mono-num py-2 pr-3 text-stone-300">
                      {{ row.wins }}
                    </td>
                    <td class="font-mono-num py-2 pr-3 text-stone-400">
                      {{ row.podiums }}
                    </td>
                    <td class="font-mono-num py-2 text-stone-400">
                      {{ row.races }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div
            v-else
            class="grid gap-4 md:grid-cols-2"
          >
            <div>
              <h3 class="mb-2 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                Best Race Times
              </h3>
              <div
                v-if="!activeTrackLeaderboard?.bestTimes?.length"
                class="text-xs text-stone-500"
              >
                No race records yet.
              </div>
              <div
                v-else
                class="space-y-1.5"
              >
                <div
                  v-for="(entry, idx) in activeTrackLeaderboard.bestTimes"
                  :key="`lobby-race-${entry.username}`"
                  class="flex items-center justify-between rounded bg-[#10131a] px-3 py-1.5 text-sm"
                >
                  <span class="font-semibold text-white">{{ ordinal(idx + 1) }} &middot; {{ entry.username }}</span>
                  <span class="font-mono-num font-bold text-[#f5b700]">{{ formatRaceTime(entry.timeMs) }}</span>
                </div>
              </div>
            </div>

            <div>
              <h3 class="mb-2 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
                Best Lap Times
              </h3>
              <div
                v-if="!activeTrackLeaderboard?.bestLaps?.length"
                class="text-xs text-stone-500"
              >
                No lap records yet.
              </div>
              <div
                v-else
                class="space-y-1.5"
              >
                <div
                  v-for="(entry, idx) in activeTrackLeaderboard.bestLaps"
                  :key="`lobby-lap-${entry.username}`"
                  class="flex items-center justify-between rounded bg-[#10131a] px-3 py-1.5 text-sm"
                >
                  <span class="font-semibold text-white">{{ ordinal(idx + 1) }} &middot; {{ entry.username }}</span>
                  <span class="font-mono-num font-bold text-emerald-400">{{ formatRaceTime(entry.timeMs) }}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <!-- Lobby Console Hint Bar -->
      <footer
        v-if="isGamepadConnected"
        class="border-t border-white/8 bg-[#111319]/90 px-5 py-2 text-xs text-stone-400"
      >
        <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-4">
          <span class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-face gp-a">A</span> Select
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-face gp-y">Y</span> {{ showLobbyCustomizer ? 'Close Garage' : 'Garage' }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-bumper">LB</span>
            <span class="gp-glyph gp-bumper">RB</span> Standings Tab
          </span>
          <span
            v-if="isHost"
            class="inline-flex items-center gap-1.5"
          >
            <span class="gp-glyph gp-bumper">START</span> Start Race
          </span>
        </div>
      </footer>
    </div>

    <!-- =================================================================== -->
    <!-- 3. WAITING ROOM: Joined While Race Is Running                       -->
    <!-- =================================================================== -->
    <div
      v-else-if="roomPhase === 'racing' && myRoomPlayer?.status === 'waiting'"
      class="flex min-h-screen flex-col items-center justify-center px-5 py-10"
    >
      <div class="w-full max-w-4xl overflow-hidden rounded-lg border border-[#f5b700]/40 bg-[#151821]">
        <div class="checkered-accent h-1.5 w-full" />

        <div class="border-b border-white/10 px-6 py-5 text-center">
          <span class="inline-block rounded bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold tracking-widest text-amber-300 uppercase">
            Race In Progress
          </span>
          <h1 class="font-display mt-2 text-4xl font-extrabold tracking-wide text-white uppercase italic">
            Next Round Starting Soon
          </h1>
          <p class="mt-1 text-sm text-stone-400">
            {{ currentSessionName }} &middot; {{ room?.race?.courseName || courseNameById(currentCourseId) }}
          </p>
        </div>

        <div class="grid gap-6 p-6 md:grid-cols-2">
          <!-- Live Standings -->
          <div class="space-y-2.5">
            <h2 class="text-[11px] font-bold tracking-widest text-stone-400 uppercase">
              Live Order ({{ room?.race?.laps || 3 }} Laps)
            </h2>
            <div
              v-for="(racer, idx) in waitingRacersStandings"
              :key="racer.id"
              class="flex items-center justify-between rounded border border-white/8 bg-[#10131a] px-3 py-2 text-sm"
            >
              <div class="flex items-center gap-2.5">
                <span class="font-display w-7 text-base font-extrabold text-[#f5b700]">{{ ordinal(idx + 1) }}</span>
                <img
                  :src="getAvatarFace(racer.avatar.faceId).texture"
                  :alt="racer.avatar.faceId"
                  class="size-6 rounded-full object-cover"
                >
                <span class="font-semibold text-white">{{ racer.name }}</span>
              </div>
              <span class="font-mono-num text-xs font-bold text-stone-300">
                {{
                  racer.race?.finished
                    ? formatRaceTime(racer.race.finishTimeMs)
                    : `LAP ${racer.race?.lap || 1}/${room?.race?.laps || 3}`
                }}
              </span>
            </div>
          </div>

          <!-- Next-Round Kart Preview -->
          <div class="space-y-3">
            <h2 class="text-[11px] font-bold tracking-widest text-stone-400 uppercase">
              Your Setup
            </h2>
            <div class="h-48 overflow-hidden rounded border border-white/10 bg-[#111317]">
              <ClientOnly>
                <TresCanvas shadows>
                  <Suspense>
                    <KartPreview
                      :car="previewCarData"
                      :avatar="selectedAvatar"
                      :accent-color="selectedSuitCombo.suit1"
                    />
                  </Suspense>
                </TresCanvas>
              </ClientOnly>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="combo in SUIT_COLOR_COMBOS"
                :key="combo.id"
                type="button"
                data-gp-item
                class="size-6 cursor-pointer overflow-hidden rounded-full border-2 transition"
                :class="selectedAvatar.suitComboId === combo.id ? 'scale-110 border-[#f5b700]' : 'border-transparent opacity-80 hover:opacity-100'"
                :title="combo.name"
                @click="selectSuitCombo(combo.id)"
              >
                <span class="flex size-full">
                  <span
                    class="h-full w-1/2"
                    :style="{ backgroundColor: combo.suit1 }"
                  />
                  <span
                    class="h-full w-1/2"
                    :style="{ backgroundColor: combo.suit2 }"
                  />
                </span>
              </button>
            </div>
          </div>
        </div>

        <div class="flex justify-end border-t border-white/10 bg-[#111319] px-6 py-3">
          <button
            type="button"
            data-gp-item
            data-gp-default="true"
            class="cursor-pointer rounded border border-red-500/35 bg-red-500/12 px-4 py-1.5 text-xs font-bold tracking-wider text-red-300 uppercase hover:bg-red-500/20"
            @click="leaveSession"
          >
            Leave Party
          </button>
        </div>
      </div>
    </div>

    <!-- =================================================================== -->
    <!-- 4. ACTIVE 3D RACE SCENE + BROADCAST HUD                             -->
    <!-- =================================================================== -->
    <div
      v-else
      class="relative h-screen w-full overflow-hidden bg-[#0e1015]"
    >
      <!-- Track Loading Screen -->
      <div
        v-if="isPreparingRaceAssets || !loadedCourseData"
        class="flex h-full flex-col items-center justify-center gap-3 text-white"
      >
        <div class="checkered-accent h-2 w-48 rounded-xs" />
        <p class="font-display text-3xl font-extrabold tracking-wider uppercase italic">
          Loading {{ room?.race?.courseName || courseNameById(currentCourseId) }}
        </p>
        <p
          v-if="assetLoadProgress.total > 0"
          class="font-mono-num text-xs text-stone-400"
        >
          {{ assetLoadProgress.done }} / {{ assetLoadProgress.total }} assets
        </p>
      </div>

      <template v-else>
        <!-- Radial Speedlines, Boost Vignette, Impact Flash & Drift Gauge -->
        <RaceJuiceOverlay
          :speed-ratio="raceHud.speedRatio"
          :boost-active="raceHud.boostActive"
          :boost-intensity="raceHud.boostIntensity"
          :impact-flash="raceHud.impactFlash"
          :drift-dir="raceHud.driftDir"
          :drift-tier="raceHud.driftTier"
          :drift-charge="raceHud.driftCharge"
        />

        <!-- Top-Left: Session Strip -->
        <div class="fixed top-4 left-4 z-40 flex items-center gap-3 rounded border border-white/12 bg-[#0e1015]/85 px-3.5 py-2 backdrop-blur-sm">
          <div class="min-w-0">
            <div class="truncate text-[10px] font-bold tracking-widest text-[#f5b700] uppercase">
              {{ room?.race?.courseName || loadedCourseData.meta.name }}
            </div>
            <div class="truncate text-xs font-semibold text-stone-200">
              {{ currentSessionName }}
            </div>
          </div>

          <div class="flex items-center gap-1.5 border-l border-white/10 pl-3">
            <button
              type="button"
              class="cursor-pointer rounded bg-white/8 px-2 py-1 text-stone-200 hover:bg-white/16"
              :title="isAudioMuted ? 'Unmute race SFX' : 'Mute race SFX'"
              @click="toggleAudioMute"
            >
              <UIcon
                :name="isAudioMuted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
                class="size-3.5"
              />
            </button>
            <button
              v-if="isHost"
              type="button"
              class="cursor-pointer rounded bg-[#f5b700]/18 px-2.5 py-1 text-[11px] font-bold tracking-wider text-[#f5b700] uppercase hover:bg-[#f5b700]/30"
              title="End race and return party to lobby"
              @click="returnToLobby"
            >
              Lobby
            </button>
            <button
              type="button"
              class="cursor-pointer rounded bg-red-500/18 px-2 py-1 text-[11px] font-bold text-red-300 uppercase hover:bg-red-500/30"
              @click="leaveSession"
            >
              Exit
            </button>
          </div>
        </div>

        <!-- Race End Warning -->
        <div
          v-if="raceEndRemainingMs !== null && raceEndRemainingMs > 0"
          class="pointer-events-none fixed top-16 left-4 z-40 rounded border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-xs font-extrabold tracking-wider text-amber-300 uppercase backdrop-blur-sm"
        >
          Finishing in {{ Math.ceil(raceEndRemainingMs / 1000) }}s
        </div>

        <!-- Top-Right: Position / Lap / Clock Telemetry -->
        <div class="pointer-events-none fixed top-4 right-4 z-40 flex items-stretch overflow-hidden rounded border border-white/15 bg-[#0e1015]/88 backdrop-blur-sm">
          <div class="flex flex-col items-center justify-center bg-[#f5b700] px-4 py-2 text-zinc-950">
            <span class="font-display text-3xl leading-none font-black italic">
              {{ ordinal(raceHud.position || 1) }}
            </span>
            <span class="font-mono-num text-[10px] font-bold opacity-80">
              OF {{ raceHud.totalRacers || 1 }}
            </span>
          </div>

          <div class="flex items-center gap-5 px-4 py-2">
            <div>
              <span class="block text-[10px] font-bold tracking-widest text-stone-400 uppercase">Lap</span>
              <span class="font-display text-2xl leading-none font-extrabold text-white">
                {{ raceHud.lap }}<span class="text-stone-500">/{{ raceHud.totalLaps }}</span>
              </span>
            </div>

            <div class="h-7 w-px bg-white/12" />

            <div>
              <span class="block text-[10px] font-bold tracking-widest text-stone-400 uppercase">Time</span>
              <span class="font-mono-num text-lg leading-none font-bold text-white">
                {{ formatRaceTime(raceElapsedMs) }}
              </span>
            </div>
          </div>
        </div>

        <!-- Bottom-Left: Subtle Controls Reminder -->
        <div class="pointer-events-none fixed bottom-4 left-4 z-40 hidden rounded border border-white/10 bg-[#0e1015]/75 px-3 py-1.5 text-[11px] text-stone-300 backdrop-blur-sm sm:flex sm:items-center sm:gap-3">
          <template v-if="activeInputMode === 'gamepad' || isGamepadConnected">
            <span><strong class="text-white">RT / A</strong> Gas</span>
            <span><strong class="text-white">LT / B</strong> Brake</span>
            <span><strong class="text-sky-300">RB</strong> Drift</span>
            <span><strong class="text-[#f5b700]">LB / X</strong> Item</span>
          </template>
          <template v-else>
            <span><strong class="text-white">WASD</strong> Drive</span>
            <span><strong class="text-sky-300">Space</strong> Drift</span>
            <span><strong class="text-[#f5b700]">E / Shift</strong> Item</span>
          </template>
        </div>

        <!-- Bottom-Right: Speedometer + Held Item Slot -->
        <div class="pointer-events-none fixed right-4 bottom-4 z-40 flex items-end gap-3">
          <!-- Item Slot -->
          <div
            class="flex flex-col items-center rounded border px-3.5 py-2 backdrop-blur-sm transition"
            :class="raceHud.heldItem
              ? 'border-[#f5b700] bg-[#f5b700]/20 text-white'
              : 'border-white/12 bg-[#0e1015]/80 text-stone-400'"
          >
            <span class="text-[9px] font-bold tracking-widest uppercase">
              Item ({{ activeInputMode === 'gamepad' || isGamepadConnected ? 'LB / X' : 'E / Shift' }})
            </span>
            <span class="font-display mt-0.5 text-lg leading-tight font-extrabold uppercase">
              {{ raceHud.heldItem || 'Empty' }}
            </span>
          </div>

          <!-- Speedometer -->
          <div
            class="min-w-28 rounded border px-4 py-2 text-right backdrop-blur-sm transition-transform duration-100"
            :class="raceHud.boostActive
              ? 'scale-105 border-[#f5b700] bg-[#f5b700]/18'
              : 'border-white/15 bg-[#0e1015]/88'"
          >
            <div
              class="font-display text-4xl leading-none font-black italic transition-colors"
              :class="raceHud.boostActive ? 'text-[#f5b700]' : 'text-white'"
            >
              {{ raceHud.speedKmh }}
            </div>
            <div class="mt-0.5 text-[10px] font-bold tracking-widest text-stone-400 uppercase">
              KM/H
            </div>
            <div class="mt-1.5 h-1 w-full overflow-hidden rounded-xs bg-white/10">
              <div
                class="h-full transition-all duration-75"
                :class="raceHud.boostActive ? 'bg-[#f5b700]' : 'bg-emerald-400'"
                :style="{ width: `${Math.min(100, Math.round((raceHud.speedKmh / 120) * 100))}%` }"
              />
            </div>
          </div>
        </div>

        <!-- 3 - 2 - 1 - GO! Countdown Overlay -->
        <div
          v-if="countdownLabel"
          class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
        >
          <div
            class="font-display -skew-x-10 border-y-4 border-[#f5b700] bg-[#0e1015]/85 px-14 py-5 text-center font-black tracking-wider uppercase italic shadow-2xl backdrop-blur-sm"
            :class="countdownLabel.length <= 3 ? 'text-8xl text-[#f5b700]' : 'text-3xl text-white'"
          >
            <span class="inline-block skew-x-10">{{ countdownLabel }}</span>
          </div>
        </div>

        <!-- Status Banner (Checkpoints, Boosts, Finish) -->
        <div
          v-if="raceHud.statusBanner && !countdownLabel"
          class="pointer-events-none fixed top-24 left-1/2 z-40 -translate-x-1/2"
        >
          <div class="font-display -skew-x-10 rounded-xs border border-[#f5b700] bg-[#0e1015]/90 px-6 py-1.5 text-xl font-extrabold tracking-wider text-[#f5b700] uppercase italic shadow-xl">
            <span class="inline-block skew-x-10">{{ raceHud.statusBanner }}</span>
          </div>
        </div>

        <!-- 3D Track + Karts Canvas -->
        <ClientOnly>
          <TresCanvas
            :key="`race-${room?.race?.raceId || currentCourseId}`"
            shadows
            window-size
          >
            <Suspense>
              <CourseEditorCoursePlaytest
                :course="loadedCourseData"
                :local-player="localPlayer"
                :remote-players="remotePlayers"
                :local-car="previewCarData"
                :cars-by-id="carsById"
                :can-drive="canDriveNow"
                is-multiplayer-race
                @sync-transform="sendTransform"
                @hud-update="raceHud = $event"
                @lap-progress="handleLapProgress"
                @race-finish="handleRaceFinish"
                @face-sound="recordAndPlayFaceSound($event.faceId, $event.event)"
              />
            </Suspense>
          </TresCanvas>
        </ClientOnly>
      </template>
    </div>
  </div>
</template>
