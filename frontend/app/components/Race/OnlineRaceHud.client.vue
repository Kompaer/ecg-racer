<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import RaceJuiceOverlay from '~/components/Race/RaceJuiceOverlay.client.vue'
import RaceItemEffectsOverlay from '~/components/Race/RaceItemEffectsOverlay.client.vue'
import RaceEventFeed from '~/components/Race/RaceEventFeed.client.vue'
import RaceMinimap from '~/components/Race/RaceMinimap.client.vue'
import TouchControlsOverlay from '~/components/Race/TouchControlsOverlay.client.vue'
import type { PlaytestHudState } from '~/components/CourseEditor/CoursePlaytest.client.vue'
import { useUserSettings } from '~/composables/useUserSettings'
import { animatePop, animateSlam } from '~/utils/uiMotion'
import { formatMmsHoldTime, formatRaceTime, ordinal } from '~/types/race'
import { getItemDefinition } from '~/types/items'
import type { RaceFeedEvent, RaceSpeedClass } from '~/types/items'
import type { GameModeId, MmsKlausurState } from '~/types/gameModes'
import type { GhostRecording } from '~/types/ghost'
import type { CourseData } from '~/types/course'

const props = withDefaults(
  defineProps<{
    course?: CourseData | null
    courseName: string
    sessionName: string
    raceHud: PlaytestHudState
    raceElapsedMs: number
    raceEndRemainingMs: number | null
    countdownLabel: string | null
    isHost: boolean
    isGamepadConnected: boolean
    activeInputMode: 'keyboard' | 'gamepad'
    showTouchControls: boolean
    isTouchHudVisible: boolean
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    gameMode?: GameModeId
    mmsState?: MmsKlausurState | null
    mmsHolderName?: string | null
    myPlayerId?: string | null
    raceEvents?: RaceFeedEvent[]
    activeGhost?: GhostRecording | null
  }>(),
  {
    course: null,
    speedClass: '100cc',
    mirrored: false,
    gameMode: 'grand_prix',
    mmsState: null,
    mmsHolderName: null,
    myPlayerId: null,
    raceEvents: () => [],
    activeGhost: null
  }
)

const emit = defineEmits<{
  'toggle-touch': []
  'return-lobby': []
  'leave': []
}>()

const countdownElRef = ref<HTMLElement | null>(null)
const statusBannerElRef = ref<HTMLElement | null>(null)
const positionBadgeRef = ref<HTMLElement | null>(null)

const heldItemDef = computed(() => getItemDefinition(props.raceHud.heldItemId))
const { showMinimap, showEventFeed, reducedFlash, speedUnitLabel, formatSpeedValue } = useUserSettings()

const myMmsHoldMs = computed(() => {
  if (!props.mmsState || !props.myPlayerId) return 0
  return props.mmsState.holdTimeByPlayerId?.[props.myPlayerId] ?? 0
})

const myMmsRank = computed(() => {
  if (!props.mmsState || !props.myPlayerId) return 1
  const entries = Object.entries(props.mmsState.holdTimeByPlayerId || {})
  if (entries.length === 0) return 1
  entries.sort((a, b) => a[1] - b[1])
  const idx = entries.findIndex(([id]) => id === props.myPlayerId)
  return idx >= 0 ? idx + 1 : 1
})

const mmsTotalPlayers = computed(() => {
  const count = Object.keys(props.mmsState?.holdTimeByPlayerId || {}).length
  return Math.max(1, count || props.raceHud.totalRacers || 1)
})

watch(
  () => props.countdownLabel,
  (val, prev) => {
    if (!val || val === prev) return
    void nextTick(() => animateSlam(countdownElRef.value, -10, 340))
  }
)

watch(
  () => props.raceHud.statusBanner,
  (val, prev) => {
    if (!val || val === prev) return
    void nextTick(() => animateSlam(statusBannerElRef.value, -10, 300))
  }
)

watch(
  () => props.raceHud.position,
  (val, prev) => {
    if (!val || val === prev) return
    void nextTick(() => animatePop(positionBadgeRef.value, 1.24, 320))
  }
)
</script>

<template>
  <!-- Radial Speedlines, Boost Vignette, Impact Flash & Drift Gauge -->
  <RaceJuiceOverlay
    :speed-ratio="raceHud.speedRatio"
    :boost-active="raceHud.boostActive"
    :boost-intensity="raceHud.boostIntensity"
    :impact-flash="reducedFlash ? (raceHud.impactFlash ?? 0) * 0.25 : raceHud.impactFlash"
    :drift-dir="raceHud.driftDir"
    :drift-tier="raceHud.driftTier"
    :drift-charge="raceHud.driftCharge"
    :touch-active="isTouchHudVisible"
  />

  <!-- Campus Chaos Item Screen Effects (Overhead-Projektor, Klausuren-Stapel, Rammbock, VR Flash) -->
  <div class="pointer-events-none fixed inset-0 z-30">
    <RaceItemEffectsOverlay :effects="raceHud.itemEffects" />
  </div>

  <!-- Lower-Center Live Commentary & Overtake Event Feed -->
  <RaceEventFeed
    v-if="showEventFeed"
    :events="raceEvents"
  />

  <!-- Auto-Activated Mobile Multi-Touch Controls Overlay -->
  <TouchControlsOverlay
    v-if="isTouchHudVisible"
    :held-item="raceHud.heldItem"
    :drift-tier="raceHud.driftTier"
    :boost-active="raceHud.boostActive"
  />

  <!-- Top-Left: Session Strip -->
  <div class="fixed top-3 left-3 z-40 flex items-center gap-2 border-2 border-[#2b3663] bg-[#0e1228]/95 px-3 py-1.5 shadow-[4px_4px_0_#04060f] sm:top-4 sm:left-4 sm:gap-3 sm:px-3.5 sm:py-2">
    <div class="min-w-0">
      <div class="flex items-center gap-1.5">
        <span class="max-w-32 truncate font-mono text-[10px] font-black tracking-widest text-[#ffd60a] uppercase sm:max-w-none">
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
      <div class="hidden truncate text-xs font-bold text-white sm:block">
        {{ sessionName }}
      </div>
    </div>

    <div class="flex items-center gap-1.5 border-l-2 border-[#2b3663] pl-2.5 sm:pl-3">
      <button
        type="button"
        class="cursor-pointer border-2 px-2 py-1 transition"
        :class="
          showTouchControls
            ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
            : 'border-[#2b3663] bg-[#161d3d] text-slate-200 hover:border-[#00e5ff]'
        "
        :title="showTouchControls ? 'Hide touch controls' : 'Show touch controls'"
        @click="emit('toggle-touch')"
      >
        <UIcon
          name="i-lucide-smartphone"
          class="size-3.5"
        />
      </button>
      <ClientOnly>
        <AudioSettingsPopover compact />
        <GameSettingsPopover compact />
      </ClientOnly>
      <button
        v-if="isHost"
        type="button"
        class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2.5 py-1 text-[11px] font-black tracking-wider text-[#090b1a] uppercase hover:bg-[#ffe347]"
        title="End race and return party to lobby"
        @click="emit('return-lobby')"
      >
        Lobby
      </button>
      <button
        type="button"
        class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-2 py-1 text-[11px] font-black text-white uppercase hover:bg-[#ff4778]"
        @click="emit('leave')"
      >
        Exit
      </button>
    </div>
  </div>

  <!-- Active Solo Ghost Racer Target Pill (Grand Prix only) -->
  <div
    v-if="activeGhost && gameMode !== 'mms_klausur'"
    class="pointer-events-none fixed top-16 left-4 z-40 flex items-center gap-2 border-2 border-[#00e5ff] bg-[#0e1228]/92 px-3 py-1 font-mono text-[11px] font-black text-[#00e5ff] shadow-[4px_4px_0_#04060f]"
  >
    <UIcon
      name="i-lucide-ghost"
      class="size-3.5 shrink-0"
    />
    <span>GHOST: {{ activeGhost.playerName }}</span>
    <span class="text-[#ffd60a]">{{ formatRaceTime(activeGhost.timeMs) }}</span>
  </div>

  <!-- Race End Warning -->
  <div
    v-if="raceEndRemainingMs !== null && raceEndRemainingMs > 0"
    class="pointer-events-none fixed left-4 z-40 border-2 border-[#04060f] bg-[#ff2e63] px-3 py-1 font-mono text-xs font-black tracking-wider text-white uppercase shadow-[4px_4px_0_#04060f]"
    :class="activeGhost ? 'top-25' : 'top-16'"
  >
    Finishing in {{ Math.ceil(raceEndRemainingMs / 1000) }}s
  </div>

  <!-- MMS-Klausur (Campus Tag) Live Match Banner -->
  <div
    v-if="gameMode === 'mms_klausur' && mmsState"
    class="pointer-events-none fixed top-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 border-2 border-[#04060f] px-4 py-1.5 shadow-[5px_5px_0_#04060f]"
    :class="
      mmsState.holderId === myPlayerId
        ? 'animate-pulse bg-[#ff2e63] text-white'
        : 'bg-[#0e1228]/95 text-white'
    "
  >
    <UIcon
      name="i-lucide-flame"
      class="size-5 shrink-0 text-[#ffd60a]"
    />
    <div class="leading-tight">
      <div class="font-mono text-[9px] font-black tracking-widest uppercase">
        {{ mmsState.holderId === myPlayerId ? 'DU HAST DIE MMS-KLAUSUR! RAMME JEMANDEN!' : 'MMS-KLAUSUR TRÄGER:' }}
      </div>
      <div class="font-display text-lg font-black tracking-wide uppercase italic">
        {{ mmsState.holderId === myPlayerId ? `FUSE: ${Math.ceil(mmsState.fuseRemainingMs / 1000)}s` : `${mmsHolderName || 'Rival'} (${Math.ceil(mmsState.fuseRemainingMs / 1000)}s)` }}
      </div>
    </div>
    <div class="border-l-2 border-white/20 pl-3 text-right">
      <div class="font-mono text-[8px] font-black uppercase opacity-80">
        ZEIT
      </div>
      <div class="font-mono-num text-base font-black text-[#ffd60a]">
        {{ Math.ceil(mmsState.remainingMs / 1000) }}s
      </div>
    </div>
  </div>

  <!-- Top-Right: MMS-Klausur Hold Telemetry OR Standard Race Position / Lap / Clock -->
  <div
    v-if="gameMode === 'mms_klausur'"
    class="pointer-events-none fixed top-4 right-4 z-40 flex items-stretch overflow-hidden border-2 border-[#04060f] bg-[#0e1228] shadow-[5px_5px_0_#04060f]"
  >
    <div
      class="flex flex-col items-center justify-center border-r-2 border-[#04060f] px-3.5 py-2"
      :class="
        mmsState?.holderId === myPlayerId
          ? 'bg-[#ff2e63] text-white'
          : 'bg-[#4ade80] text-[#090b1a]'
      "
    >
      <span class="font-display text-2xl leading-none font-black italic">
        {{ ordinal(myMmsRank) }}
      </span>
      <span class="font-mono-num text-[9px] font-black uppercase opacity-85">
        OF {{ mmsTotalPlayers }}
      </span>
    </div>

    <div class="flex items-center px-3.5 py-2">
      <div>
        <span class="block font-mono text-[9px] font-extrabold tracking-widest text-[#ff2e63] uppercase">
          {{ mmsState?.holderId === myPlayerId ? 'DU BIST ES!' : 'GEHALTEN' }}
        </span>
        <span class="font-mono-num text-xl leading-none font-black text-white">
          {{ formatMmsHoldTime(myMmsHoldMs) }}
        </span>
      </div>
    </div>
  </div>

  <div
    v-else
    class="pointer-events-none fixed top-4 right-4 z-40 flex items-stretch overflow-hidden border-2 border-[#04060f] bg-[#0e1228] shadow-[5px_5px_0_#04060f]"
  >
    <div
      ref="positionBadgeRef"
      class="flex flex-col items-center justify-center border-r-2 border-[#04060f] bg-[#ffd60a] px-4 py-2 text-[#090b1a]"
    >
      <span class="font-display text-3xl leading-none font-black italic">
        {{ ordinal(raceHud.position || 1) }}
      </span>
      <span class="font-mono-num text-[10px] font-black opacity-85">
        OF {{ raceHud.totalRacers || 1 }}
      </span>
    </div>

    <div class="flex items-center gap-5 px-4 py-2">
      <div>
        <span class="block font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">Lap</span>
        <span class="font-display text-2xl leading-none font-black text-white">
          {{ raceHud.lap }}<span class="text-slate-500">/{{ raceHud.totalLaps }}</span>
        </span>
      </div>

      <div class="h-7 w-0.5 bg-[#2b3663]" />

      <div>
        <span class="block font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">Time</span>
        <span class="font-mono-num text-lg leading-none font-black text-white">
          {{ formatRaceTime(raceElapsedMs) }}
        </span>
      </div>
    </div>
  </div>

  <!-- Live Spline Track Minimap (Bottom-Left above controls bar, or Top-Left below strip on touch) -->
  <div
    v-if="course && showMinimap"
    class="pointer-events-none fixed left-3 z-40 sm:left-4"
    :class="isTouchHudVisible ? 'top-20' : 'bottom-14'"
  >
    <RaceMinimap
      :course="course"
      :racers="raceHud.minimapRacers || []"
      :mirrored="mirrored"
      :compact="isTouchHudVisible"
    />
  </div>

  <!-- Bottom-Left: Controls Reminder -->
  <div
    v-if="!isTouchHudVisible"
    class="pointer-events-none fixed bottom-4 left-4 z-40 hidden border-2 border-[#2b3663] bg-[#0e1228]/90 px-3 py-1.5 text-[11px] text-slate-300 shadow-[4px_4px_0_#04060f] lg:flex lg:items-center lg:gap-3"
  >
    <template v-if="activeInputMode === 'gamepad' || isGamepadConnected">
      <span><strong class="text-[#ffd60a]">RT / A</strong> Gas</span>
      <span><strong class="text-white">LT / B</strong> Brake</span>
      <span><strong class="text-[#00e5ff]">RB</strong> Drift</span>
      <span><strong class="text-[#ff2e63]">LB / X</strong> Item</span>
      <span><strong class="text-[#4ade80]">View / ↓</strong> Unstuck</span>
    </template>
    <template v-else>
      <span><strong class="text-[#ffd60a]">WASD</strong> Drive</span>
      <span><strong class="text-[#00e5ff]">Space</strong> Drift</span>
      <span><strong class="text-[#ff2e63]">E / Shift</strong> Item</span>
      <span><strong class="text-[#4ade80]">R</strong> Unstuck</span>
    </template>
  </div>

  <!-- Speedometer + Held Item Slot -->
  <div
    class="pointer-events-none fixed z-40 flex items-end gap-3"
    :class="isTouchHudVisible ? 'top-20 right-3 sm:top-22 sm:right-4' : 'right-4 bottom-4'"
  >
    <div
      v-if="!isTouchHudVisible"
      class="flex flex-col items-center border-2 px-3.5 py-2 shadow-[4px_4px_0_#04060f] transition"
      :style="
        heldItemDef
          ? { backgroundColor: heldItemDef.bgColor, color: heldItemDef.textColor, borderColor: '#04060f' }
          : undefined
      "
      :class="!heldItemDef ? 'border-[#2b3663] bg-[#0e1228]/92 text-slate-400' : ''"
    >
      <span class="font-mono text-[9px] font-black tracking-widest uppercase">
        Item ({{ activeInputMode === 'gamepad' || isGamepadConnected ? 'LB / X' : 'E / Shift' }})
      </span>
      <span class="font-display mt-0.5 flex items-center gap-1.5 text-lg leading-tight font-black uppercase italic">
        <UIcon
          v-if="heldItemDef"
          :name="heldItemDef.icon"
          class="size-4 shrink-0"
        />
        <span>{{ heldItemDef?.name || raceHud.heldItem || 'Empty' }}</span>
      </span>
    </div>

    <div
      class="border-2 px-3.5 py-1.5 text-right shadow-[4px_4px_0_#04060f] transition-transform duration-100 sm:min-w-28 sm:px-4 sm:py-2"
      :class="
        raceHud.boostActive
          ? 'scale-105 border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
          : 'border-[#2b3663] bg-[#0e1228]/95 text-white'
      "
    >
      <div class="font-display text-3xl leading-none font-black italic transition-colors sm:text-4xl">
        {{ formatSpeedValue(raceHud.speedKmh) }}
      </div>
      <div
        class="mt-0.5 font-mono text-[10px] font-black tracking-widest uppercase"
        :class="raceHud.boostActive ? 'text-[#090b1a]' : 'text-[#00e5ff]'"
      >
        {{ speedUnitLabel }}
      </div>
      <div class="mt-1 h-1.5 w-full overflow-hidden border border-[#04060f] bg-[#1a2244] sm:mt-1.5">
        <div
          class="h-full transition-all duration-75"
          :class="raceHud.boostActive ? 'bg-[#ff2e63]' : 'bg-[#00e5ff]'"
          :style="{ width: `${Math.min(100, Math.round((raceHud.speedKmh / 140) * 100))}%` }"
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
      ref="countdownElRef"
      class="font-display -skew-x-10 border-4 border-[#04060f] bg-[#ffd60a] px-14 py-5 text-center font-black tracking-wider text-[#090b1a] uppercase italic shadow-[10px_10px_0_#ff2e63]"
      :class="countdownLabel.length <= 3 ? 'text-8xl' : 'text-3xl'"
    >
      <span class="inline-block skew-x-10">{{ countdownLabel }}</span>
    </div>
  </div>

  <!-- Status Banner -->
  <div
    v-if="raceHud.statusBanner && !countdownLabel"
    class="pointer-events-none fixed top-24 left-1/2 z-40 -translate-x-1/2"
  >
    <div
      ref="statusBannerElRef"
      class="font-display -skew-x-10 border-2 border-[#04060f] bg-[#00e5ff] px-6 py-1.5 text-xl font-black tracking-wider text-[#090b1a] uppercase italic shadow-[5px_5px_0_#04060f]"
    >
      <span class="inline-block skew-x-10">{{ raceHud.statusBanner }}</span>
    </div>
  </div>
</template>
