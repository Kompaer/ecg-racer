<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { TresCanvas } from '@tresjs/core'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import KartPreview from '~/components/Kart/KartPreview.client.vue'
import LobbyChatPanel from '~/components/Lobby/LobbyChatPanel.client.vue'
import SpectatorRaceScene from '~/components/Race/SpectatorRaceScene.client.vue'
import type { SpectatorCameraMode, SpectatorTelemetry } from '~/components/Race/SpectatorRaceScene.client.vue'
import RaceMinimap from '~/components/Race/RaceMinimap.client.vue'
import RaceEventFeed from '~/components/Race/RaceEventFeed.client.vue'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useFaceSounds } from '~/composables/useFaceSounds'
import {
  AVATAR_FACES,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type { CarData } from '~/types/car'
import type { CourseData } from '~/types/course'
import { formatRaceTime, ordinal } from '~/types/race'
import type { LobbyChatMessage, RoomPlayerInfo, SpectatorReactionPayload } from '~/types/race'
import type { RaceFeedEvent, RaceSpeedClass, TrackHazardEntry, VrTeleportBeamEffect } from '~/types/items'
import { getKlausuraufsichtEvent } from '~/types/gameModes'
import type { KlausuraufsichtEventId, KlausuraufsichtPollState } from '~/types/gameModes'
import type { RemotePlayerEntry } from '~/composables/useMultiplayerSession'

const props = withDefaults(
  defineProps<{
    course: CourseData | null
    sessionName: string
    courseName: string
    totalLaps: number
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    raceElapsedMs: number
    standings: RoomPlayerInfo[]
    remotePlayers: RemotePlayerEntry[]
    carsById: Record<string, CarData>
    previewCarData: CarData
    selectedAvatar: AvatarSelection
    myPeerId: string | null
    chatMessages: LobbyChatMessage[]
    raceEvents: RaceFeedEvent[]
    hazards: TrackHazardEntry[]
    vrBeams: VrTeleportBeamEffect[]
    incomingReaction: SpectatorReactionPayload | null
    activePoll?: KlausuraufsichtPollState | null
    carNameById: (id?: string | null) => string
  }>(),
  {
    speedClass: '100cc',
    mirrored: false,
    activePoll: null
  }
)

const emit = defineEmits<{
  'select-face': [faceId: string, ev: MouseEvent]
  'select-suit': [comboId: string, ev: MouseEvent]
  'send-chat': [text: string]
  'send-reaction': [payload: { emoji: string, label: string, targetName?: string }]
  'vote-klausuraufsicht': [payload: { pollId: string, eventId: KlausuraufsichtEventId }]
  'leave': []
}>()

const { playAirhorn, playUiSelect, playUiTab } = useRaceAudio()
const { playFaceSound } = useFaceSounds()

const watchedPlayerId = ref<string | null>(null)
const cameraMode = ref<SpectatorCameraMode>('chase')
const autoDirector = ref(false)
const showGarageDrawer = ref(false)
const showChatDrawer = ref(false)
const telemetry = ref<SpectatorTelemetry>({
  watchedId: null,
  speedKmh: 0,
  minimapRacers: []
})

// Floating crowd emoji + face reaction bubbles!
interface FloatingReactionBubble {
  id: string
  emoji: string
  faceId: string
  senderName: string
  leftPct: number
}
const floatingBubbles = ref<FloatingReactionBubble[]>([])
let lastReactionSentAt = 0
let autoDirectorTimer: number | null = null

const CROWD_REACTIONS = [
  { emoji: '📣', label: 'AIRHORN!', airhorn: true },
  { emoji: '🔥', label: 'LET’S GO!', airhorn: false },
  { emoji: '😂', label: 'HAHAHA!', airhorn: false },
  { emoji: '😱', label: 'KNAPP!!', airhorn: false },
  { emoji: '🎉', label: 'GG!', airhorn: false }
] as const

const CAMERA_MODES: Array<{ id: SpectatorCameraMode, label: string, icon: string }> = [
  { id: 'chase', label: 'Chase TV', icon: 'i-lucide-video' },
  { id: 'heli', label: 'Heli Drone', icon: 'i-lucide-plane' },
  { id: 'facecam', label: 'Face Cam', icon: 'i-lucide-smile' }
]

const pollSecondsLeft = ref(0)
let pollClockTimer: number | null = null

watch(
  () => props.activePoll?.pollId,
  () => {
    if (pollClockTimer) {
      window.clearInterval(pollClockTimer)
      pollClockTimer = null
    }
    if (!props.activePoll) {
      pollSecondsLeft.value = 0
      return
    }
    const deadline = performance.now() + props.activePoll.remainingMs
    pollSecondsLeft.value = Math.max(0, Math.ceil(props.activePoll.remainingMs / 1000))
    pollClockTimer = window.setInterval(() => {
      pollSecondsLeft.value = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
    }, 250)
  },
  { immediate: true }
)

onUnmounted(() => {
  if (pollClockTimer) window.clearInterval(pollClockTimer)
})

const totalPollVotes = computed(() => {
  if (!props.activePoll) return 0
  return props.activePoll.options.reduce((sum, o) => sum + o.votes, 0)
})

const myPollVote = computed<KlausuraufsichtEventId | null>(() => {
  if (!props.activePoll || !props.myPeerId) return null
  return props.activePoll.votesByPeerId[props.myPeerId] ?? null
})

function castKlausuraufsichtVote(eventId: KlausuraufsichtEventId) {
  if (!props.activePoll) return
  playUiSelect()
  emit('vote-klausuraufsicht', {
    pollId: props.activePoll.pollId,
    eventId
  })
}

const watchedRacerInfo = computed<RoomPlayerInfo | null>(() => {
  if (props.standings.length === 0) return null
  return props.standings.find(s => s.id === watchedPlayerId.value) ?? props.standings[0] ?? null
})

const watchedRank = computed(() => {
  if (!watchedRacerInfo.value) return 1
  const idx = props.standings.findIndex(s => s.id === watchedRacerInfo.value!.id)
  return idx >= 0 ? idx + 1 : 1
})

watch(
  () => props.standings,
  (list) => {
    if (list.length === 0) return
    if (!watchedPlayerId.value || !list.some(r => r.id === watchedPlayerId.value)) {
      watchedPlayerId.value = list[0]!.id
    }
  },
  { immediate: true }
)

function spawnBubble(emoji: string, faceId: string, senderName: string) {
  const id = `bub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
  const leftPct = 14 + Math.random() * 72
  floatingBubbles.value = [...floatingBubbles.value.slice(-14), { id, emoji, faceId, senderName, leftPct }]
  window.setTimeout(() => {
    floatingBubbles.value = floatingBubbles.value.filter(b => b.id !== id)
  }, 2400)
}

watch(
  () => props.incomingReaction,
  (r) => {
    if (!r) return
    for (let i = 0; i < 3; i++) {
      window.setTimeout(() => spawnBubble(r.emoji, r.faceId, r.senderName), i * 110)
    }
    if (r.emoji === '📣') {
      playAirhorn()
    }
  }
)

function selectRacer(id: string) {
  autoDirector.value = false
  watchedPlayerId.value = id
  playUiSelect()
}

function cycleRacer(dir: -1 | 1) {
  const list = props.standings
  if (list.length === 0) return
  autoDirector.value = false
  const curIdx = list.findIndex(r => r.id === watchedRacerInfo.value?.id)
  const nextIdx = (curIdx + dir + list.length) % list.length
  watchedPlayerId.value = list[nextIdx]!.id
  playUiSelect()
}

function cycleCameraMode() {
  const idx = CAMERA_MODES.findIndex(m => m.id === cameraMode.value)
  cameraMode.value = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length]!.id
  playUiTab()
}

function triggerReaction(item: typeof CROWD_REACTIONS[number]) {
  const now = performance.now()
  if (now - lastReactionSentAt < 1100) return
  lastReactionSentAt = now

  if (item.airhorn) {
    playAirhorn()
  } else {
    playFaceSound(props.selectedAvatar.faceId, 'select')
  }

  emit('send-reaction', {
    emoji: item.emoji,
    label: item.label,
    targetName: watchedRacerInfo.value?.name
  })
}

function onKeyDown(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    cycleRacer(1)
  } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    cycleRacer(-1)
  } else if (e.key === 'c' || e.key === 'C') {
    cycleCameraMode()
  } else if (e.key === ' ') {
    e.preventDefault()
    triggerReaction(CROWD_REACTIONS[0])
  } else if (e.key >= '1' && e.key <= '9') {
    const idx = Number(e.key) - 1
    if (props.standings[idx]) {
      selectRacer(props.standings[idx]!.id)
    }
  }
}

watch(autoDirector, (enabled) => {
  if (autoDirectorTimer !== null) {
    window.clearInterval(autoDirectorTimer)
    autoDirectorTimer = null
  }
  if (enabled) {
    autoDirectorTimer = window.setInterval(() => {
      if (props.standings.length > 1) {
        const curIdx = props.standings.findIndex(r => r.id === watchedPlayerId.value)
        watchedPlayerId.value = props.standings[(curIdx + 1) % props.standings.length]!.id
        const modes: SpectatorCameraMode[] = ['chase', 'heli', 'chase', 'facecam']
        cameraMode.value = modes[Math.floor(Math.random() * modes.length)]!
      }
    }, 6500)
  }
})

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  if (autoDirectorTimer !== null) {
    window.clearInterval(autoDirectorTimer)
  }
})
</script>

<template>
  <div class="relative h-screen w-full overflow-hidden bg-[#0b0e1f] text-white select-none">
    <!-- LIVE 3D BROADCAST CANVAS -->
    <div
      v-if="course"
      class="h-full w-full"
      :class="mirrored ? '-scale-x-100' : ''"
    >
      <ClientOnly>
        <TresCanvas
          shadows
          window-size
        >
          <Suspense>
            <SpectatorRaceScene
              :course="course"
              :racers="remotePlayers"
              :cars-by-id="carsById"
              :watched-player-id="watchedRacerInfo?.id ?? null"
              :camera-mode="cameraMode"
              :hazards="hazards"
              :vr-beams="vrBeams"
              @telemetry="telemetry = $event"
            />
          </Suspense>
        </TresCanvas>
      </ClientOnly>
    </div>

    <div
      v-else
      class="flex h-full flex-col items-center justify-center gap-3"
    >
      <div class="party-rainbow-bar h-2 w-56" />
      <p class="font-display text-3xl font-black tracking-wider uppercase italic">
        Tuning in to {{ courseName }}...
      </p>
    </div>

    <!-- Floating Spectator Crowd Reaction Bubbles -->
    <div class="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      <div
        v-for="b in floatingBubbles"
        :key="b.id"
        class="crowd-bubble absolute bottom-20 flex items-center gap-1.5 rounded-full border-2 border-[#04060f] bg-[#0e1228]/92 px-2.5 py-1 shadow-[4px_4px_0_#04060f]"
        :style="{ left: `${b.leftPct}%` }"
      >
        <img
          :src="getAvatarFace(b.faceId).texture"
          :alt="b.senderName"
          class="size-7 rounded-full border border-[#ffd60a] object-cover"
        >
        <span class="text-2xl leading-none">{{ b.emoji }}</span>
      </div>
    </div>

    <!-- TOP-LEFT: LIVE TV BROADCAST BUG & CONTROLS -->
    <div class="fixed top-3 left-3 z-40 flex flex-wrap items-center gap-2 border-2 border-[#04060f] bg-[#0e1228]/95 px-3 py-1.5 shadow-[5px_5px_0_#04060f] sm:top-4 sm:left-4">
      <span class="inline-flex items-center gap-1.5 border border-[#04060f] bg-[#ff2e63] px-2 py-0.5 font-mono text-[10px] font-black tracking-widest text-white uppercase">
        <span class="size-2 animate-pulse rounded-full bg-white" />
        LIVE TV
      </span>

      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <span class="font-display text-base leading-none font-black tracking-wide text-[#ffd60a] uppercase italic">
            {{ courseName }}
          </span>
          <span class="border border-[#04060f] bg-[#00e5ff] px-1.5 py-0.2 font-mono text-[9px] font-black text-[#090b1a] uppercase">
            {{ speedClass }}
          </span>
          <span
            v-if="mirrored"
            class="border border-[#04060f] bg-[#ff2e63] px-1.5 py-0.2 font-mono text-[9px] font-black text-white uppercase"
          >
            MIRROR
          </span>
        </div>
        <div class="font-mono text-[10px] font-bold text-slate-300">
          {{ sessionName }} &bull; {{ formatRaceTime(raceElapsedMs) }} &bull; Next round starts after finish
        </div>
      </div>

      <div class="flex items-center gap-1.5 border-l-2 border-[#2b3663] pl-2.5">
        <ClientOnly>
          <AudioSettingsPopover compact />
          <GameSettingsPopover compact />
        </ClientOnly>

        <button
          type="button"
          class="cursor-pointer border-2 px-2.5 py-1 font-mono text-[10px] font-black uppercase transition"
          :class="
            showChatDrawer
              ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
              : 'border-[#2b3663] bg-[#161d3d] text-slate-200 hover:border-[#00e5ff]'
          "
          @click="showChatDrawer = !showChatDrawer; if (showChatDrawer) showGarageDrawer = false; playUiTab()"
        >
          Chat ({{ chatMessages.length }})
        </button>

        <button
          type="button"
          class="cursor-pointer border-2 px-2.5 py-1 font-mono text-[10px] font-black uppercase transition"
          :class="
            showGarageDrawer
              ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
              : 'border-[#2b3663] bg-[#161d3d] text-slate-200 hover:border-[#ffd60a]'
          "
          @click="showGarageDrawer = !showGarageDrawer; if (showGarageDrawer) showChatDrawer = false; playUiTab()"
        >
          My Kart
        </button>

        <button
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-1 font-mono text-[10px] font-black text-white uppercase hover:bg-[#ff4778]"
          @click="emit('leave')"
        >
          Leave
        </button>
      </div>
    </div>

    <!-- TOP-RIGHT: INTERACTIVE LIVE STANDINGS & DRIVER SWITCHER -->
    <div class="fixed top-3 right-3 z-40 w-60 border-2 border-[#04060f] bg-[#0e1228]/92 shadow-[5px_5px_0_#04060f] sm:top-4 sm:right-4 sm:w-68">
      <div class="flex items-center justify-between border-b-2 border-[#2b3663] px-3 py-1.5">
        <span class="font-mono text-[10px] font-black tracking-widest text-[#ffd60a] uppercase">
          Click Racer to Watch
        </span>
        <button
          type="button"
          class="cursor-pointer border px-1.5 py-0.5 font-mono text-[9px] font-black uppercase transition"
          :class="
            autoDirector
              ? 'border-[#04060f] bg-[#4ade80] text-[#090b1a]'
              : 'border-[#2b3663] bg-[#161d3d] text-slate-300 hover:border-[#00e5ff]'
          "
          title="Automatically switch between racers & TV camera angles"
          @click="autoDirector = !autoDirector; playUiSelect()"
        >
          Auto TV {{ autoDirector ? 'ON' : 'OFF' }}
        </button>
      </div>

      <div class="max-h-60 space-y-1 overflow-y-auto p-2">
        <button
          v-for="(racer, idx) in standings"
          :key="racer.id"
          type="button"
          class="flex w-full cursor-pointer items-center justify-between gap-2 border-2 px-2 py-1.5 text-left text-xs transition"
          :class="
            racer.id === watchedRacerInfo?.id
              ? 'border-[#ffd60a] bg-[#1e2956] text-white shadow-[2px_2px_0_#04060f]'
              : 'border-[#232d54] bg-[#0c1024]/90 text-slate-300 hover:border-[#00e5ff]'
          "
          @click="selectRacer(racer.id)"
        >
          <div class="flex min-w-0 items-center gap-2">
            <span
              class="font-display w-6 shrink-0 text-center text-sm font-black italic"
              :class="idx === 0 ? 'text-[#ffd60a]' : idx === 1 ? 'text-[#00e5ff]' : 'text-slate-300'"
            >
              {{ ordinal(idx + 1) }}
            </span>
            <img
              :src="getAvatarFace(racer.avatar.faceId).texture"
              :alt="racer.name"
              class="size-6 shrink-0 border border-[#04060f] object-cover"
            >
            <span class="truncate font-extrabold">{{ racer.name }}</span>
          </div>
          <span class="font-mono-num shrink-0 text-[10px] font-black text-[#00e5ff]">
            {{
              racer.race?.finished
                ? formatRaceTime(racer.race.finishTimeMs)
                : `L${racer.race?.lap || 1}/${totalLaps}`
            }}
          </span>
        </button>
      </div>
    </div>

    <!-- BOTTOM-LEFT: LIVE SPLINE MINIMAP + WATCHED DRIVER TV LOWER-THIRD -->
    <div class="fixed bottom-4 left-4 z-40 flex flex-col items-start gap-2.5">
      <RaceMinimap
        v-if="course"
        :course="course"
        :racers="telemetry.minimapRacers"
        :mirrored="mirrored"
      />

      <div
        v-if="watchedRacerInfo"
        class="flex items-stretch overflow-hidden border-2 border-[#04060f] bg-[#0e1228]/95 shadow-[5px_5px_0_#04060f]"
      >
        <div class="flex flex-col items-center justify-center border-r-2 border-[#04060f] bg-[#ffd60a] px-3 py-2 text-[#090b1a]">
          <span class="font-display text-2xl leading-none font-black italic">
            {{ ordinal(watchedRank) }}
          </span>
          <span class="font-mono text-[9px] font-black uppercase">
            L{{ watchedRacerInfo.race?.lap || 1 }}/{{ totalLaps }}
          </span>
        </div>

        <div class="flex items-center gap-3 px-3 py-2">
          <img
            :src="getAvatarFace(watchedRacerInfo.avatar.faceId).texture"
            :alt="watchedRacerInfo.name"
            class="size-11 shrink-0 border-2 object-cover shadow-[2px_2px_0_#04060f]"
            :style="{ borderColor: getSuitCombo(watchedRacerInfo.avatar.suitComboId).suit1 }"
          >
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="font-mono text-[9px] font-black tracking-widest text-[#00e5ff] uppercase">
                ONBOARD CAM
              </span>
              <span class="font-mono-num text-[10px] font-black text-[#ffd60a]">
                {{ telemetry.speedKmh }} KM/H
              </span>
            </div>
            <div class="max-w-36 truncate font-display text-2xl leading-none font-black text-white uppercase italic">
              {{ watchedRacerInfo.name }}
            </div>
            <div class="truncate text-[10px] font-bold text-slate-400">
              {{ carNameById(watchedRacerInfo.kartId) }}
            </div>
          </div>

          <div class="flex flex-col gap-1 border-l-2 border-[#2b3663] pl-2.5">
            <div class="flex items-center gap-1">
              <button
                type="button"
                title="Previous racer (Left Arrow)"
                class="flex size-7 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#161d3d] text-white hover:border-[#ffd60a]"
                @click="cycleRacer(-1)"
              >
                <UIcon
                  name="i-lucide-chevron-left"
                  class="size-4"
                />
              </button>
              <button
                type="button"
                title="Next racer (Right Arrow)"
                class="flex size-7 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#161d3d] text-white hover:border-[#ffd60a]"
                @click="cycleRacer(1)"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4"
                />
              </button>
            </div>
            <button
              type="button"
              title="Switch TV camera angle (C)"
              class="flex cursor-pointer items-center justify-center gap-1 border border-[#04060f] bg-[#00e5ff] px-2 py-0.5 font-mono text-[9px] font-black text-[#090b1a] uppercase hover:bg-[#5ceeff]"
              @click="cycleCameraMode"
            >
              <UIcon
                :name="CAMERA_MODES.find(m => m.id === cameraMode)?.icon || 'i-lucide-video'"
                class="size-3"
              />
              <span>{{ CAMERA_MODES.find(m => m.id === cameraMode)?.label }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- TOP-CENTER: LIVE KLAUSURAUFSICHT-EVENT SPECTATOR VOTING POLL! -->
    <div
      v-if="activePoll"
      class="fixed top-20 left-1/2 z-40 w-[min(92vw,30rem)] -translate-x-1/2 border-2 border-[#04060f] bg-[#0e1228]/95 p-3 shadow-[6px_6px_0_#ff2e63]"
    >
      <div class="mb-2 flex items-center justify-between gap-2 border-b-2 border-[#2b3663] pb-1.5">
        <div class="flex items-center gap-2">
          <span class="border border-[#04060f] bg-[#ff2e63] px-1.5 py-0.5 font-mono text-[9px] font-black text-white uppercase">
            KLAUSURAUFSICHT-EVENT
          </span>
          <span class="font-display text-base font-black tracking-wide text-[#ffd60a] uppercase italic">
            Abstimmen!
          </span>
        </div>
        <span class="font-mono-num border border-[#04060f] bg-[#ffd60a] px-2 py-0.5 text-[11px] font-black text-[#090b1a]">
          {{ pollSecondsLeft }}s
        </span>
      </div>

      <div class="grid gap-1.5 sm:grid-cols-3">
        <button
          v-for="opt in activePoll.options"
          :key="opt.eventId"
          type="button"
          class="relative flex cursor-pointer flex-col justify-between overflow-hidden border-2 p-2 text-left transition hover:-translate-y-0.5"
          :class="
            myPollVote === opt.eventId
              ? 'border-[#ffd60a] bg-[#1a2246] shadow-[3px_3px_0_#04060f]'
              : 'border-[#2b3663] bg-[#0c1024] hover:border-[#00e5ff]'
          "
          @click="castKlausuraufsichtVote(opt.eventId)"
        >
          <div>
            <div class="flex items-center justify-between gap-1">
              <UIcon
                :name="getKlausuraufsichtEvent(opt.eventId)?.icon || 'i-lucide-zap'"
                class="size-4 shrink-0"
                :style="{ color: getKlausuraufsichtEvent(opt.eventId)?.accent || '#ffd60a' }"
              />
              <span class="font-mono-num text-[10px] font-black text-[#00e5ff]">
                {{ opt.votes }} {{ opt.votes === 1 ? 'Vote' : 'Votes' }}
              </span>
            </div>
            <div class="font-display mt-1 text-sm leading-tight font-black text-white uppercase italic">
              {{ getKlausuraufsichtEvent(opt.eventId)?.name || opt.eventId }}
            </div>
            <p class="mt-0.5 text-[10px] leading-snug text-slate-300">
              {{ getKlausuraufsichtEvent(opt.eventId)?.description }}
            </p>
          </div>
          <div class="mt-2 h-1.5 w-full overflow-hidden bg-[#1a2244]">
            <div
              class="h-full transition-all duration-200"
              :style="{
                width: `${totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0}%`,
                backgroundColor: getKlausuraufsichtEvent(opt.eventId)?.accent || '#ffd60a'
              }"
            />
          </div>
        </button>
      </div>
    </div>

    <!-- BOTTOM-CENTER: LIVE RACE EVENT FEED + FUN SPECTATOR CROWD HYPE DOCK -->
    <div class="pointer-events-none fixed bottom-20 left-1/2 z-40 w-full max-w-xl -translate-x-1/2">
      <RaceEventFeed :events="raceEvents" />
    </div>

    <div class="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 border-2 border-[#04060f] bg-[#0e1228]/95 px-2.5 py-1.5 shadow-[5px_5px_0_#04060f]">
      <span class="hidden font-mono text-[9px] font-black tracking-widest text-[#ffd60a] uppercase sm:inline">
        Cheer:
      </span>
      <button
        v-for="item in CROWD_REACTIONS"
        :key="item.label"
        type="button"
        class="flex cursor-pointer items-center gap-1 border-2 border-[#2b3663] bg-[#161d3d] px-2.5 py-1 text-xs font-black text-white transition hover:-translate-y-0.5 hover:border-[#ffd60a] active:translate-y-0.5"
        :title="`Send ${item.label} to racers & crowd`"
        @click="triggerReaction(item)"
      >
        <span>{{ item.emoji }}</span>
        <span class="hidden font-mono text-[10px] uppercase md:inline">{{ item.label }}</span>
      </button>
    </div>

    <!-- OPTIONAL CHAT DRAWER (Bottom-Right) -->
    <div
      v-if="showChatDrawer"
      class="fixed right-4 bottom-20 z-50 w-80 max-w-[calc(100vw-2rem)]"
    >
      <LobbyChatPanel
        compact
        :messages="chatMessages"
        :my-peer-id="myPeerId"
        placeholder="Chat with the party..."
        @send="emit('send-chat', $event)"
      />
    </div>

    <!-- OPTIONAL NEXT-ROUND GARAGE DRAWER (Bottom-Right) -->
    <div
      v-if="showGarageDrawer"
      class="party-card-yellow fixed right-4 bottom-20 z-50 w-80 max-w-[calc(100vw-2rem)] p-3.5"
    >
      <div class="mb-2 flex items-center justify-between">
        <span class="font-display text-lg font-black text-[#ffd60a] uppercase italic">
          Next-Round Setup
        </span>
        <button
          type="button"
          class="cursor-pointer text-slate-400 hover:text-white"
          @click="showGarageDrawer = false"
        >
          <UIcon
            name="i-lucide-x"
            class="size-4"
          />
        </button>
      </div>
      <div class="mb-3 h-36 overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f]">
        <ClientOnly>
          <TresCanvas shadows>
            <Suspense>
              <KartPreview
                :car="previewCarData"
                :avatar="selectedAvatar"
                :accent-color="getSuitCombo(selectedAvatar.suitComboId).suit1"
                :secondary-color="getSuitCombo(selectedAvatar.suitComboId).suit2"
                preset="compact"
              />
            </Suspense>
          </TresCanvas>
        </ClientOnly>
      </div>
      <div class="mb-2.5 flex flex-wrap gap-1.5">
        <button
          v-for="face in AVATAR_FACES"
          :key="`wait-face-${face.id}`"
          type="button"
          class="roster-tile size-10 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
          :class="selectedAvatar.faceId === face.id ? 'border-[#ffd60a]' : 'border-[#2b3663] opacity-80'"
          @click="emit('select-face', face.id, $event)"
        >
          <img
            :src="face.thumbnail || face.texture"
            :alt="face.name"
            class="size-full object-cover"
          >
        </button>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="combo in SUIT_COLOR_COMBOS"
          :key="combo.id"
          type="button"
          class="suit-chip size-6 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
          :class="selectedAvatar.suitComboId === combo.id ? 'suit-chip-active' : 'opacity-80'"
          @click="emit('select-suit', combo.id, $event)"
        >
          <span
            class="block size-full"
            :style="{ background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)` }"
          />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.crowd-bubble {
  animation: crowdFloat 2.35s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

@keyframes crowdFloat {
  0% {
    opacity: 0;
    transform: translateY(20px) scale(0.6);
  }
  18% {
    opacity: 1;
    transform: translateY(-40px) scale(1.12);
  }
  100% {
    opacity: 0;
    transform: translateY(-380px) scale(0.95);
  }
}
</style>
