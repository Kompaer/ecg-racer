<script setup lang="ts">
import { computed } from 'vue'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import RaceItemEffectsOverlay from '~/components/Race/RaceItemEffectsOverlay.client.vue'
import RaceEventFeed from '~/components/Race/RaceEventFeed.client.vue'
import RaceMinimap from '~/components/Race/RaceMinimap.client.vue'
import type { MinimapRacerMarker } from '~/components/Race/RaceMinimap.client.vue'
import type {
  LocalPlayerConfig,
  LocalPlayerHudState
} from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import { getControlBindingInfo } from '~/composables/useCarControls'
import { useUserSettings } from '~/composables/useUserSettings'
import { getAvatarFace } from '~/types/avatar'
import { formatMmsHoldTime, formatRaceTime, ordinal } from '~/types/race'
import { getItemDefinition } from '~/types/items'
import type { RaceFeedEvent, RaceSpeedClass } from '~/types/items'
import type { GameModeId, MmsKlausurState } from '~/types/gameModes'
import type { CourseData } from '~/types/course'
import type { RemotePlayerEntry } from '~/composables/useMultiplayerSession'
import type { AiBotSnapshotEntry } from '~/components/Race/AiBotKarts.client.vue'

const props = withDefaults(
  defineProps<{
    course?: CourseData | null
    players: LocalPlayerConfig[]
    huds: LocalPlayerHudState[]
    courseName: string
    totalLaps: number
    splitLayout2P: 'horizontal' | 'vertical'
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    gameMode?: GameModeId
    mmsState?: MmsKlausurState | null
    mmsHolderName?: string | null
    bots?: AiBotSnapshotEntry[]
    countdownLabel: string | null
    finishCountdownMs: number | null
    raceElapsedMs: number
    raceEvents?: RaceFeedEvent[]
    isOnlineMode?: boolean
    isHost?: boolean
    remotePlayers?: RemotePlayerEntry[]
  }>(),
  {
    course: null,
    speedClass: '100cc',
    mirrored: false,
    gameMode: 'grand_prix',
    mmsState: null,
    mmsHolderName: null,
    bots: () => [],
    raceEvents: () => [],
    isOnlineMode: false,
    isHost: false,
    remotePlayers: () => []
  }
)

const emit = defineEmits<{
  restart: []
  returnLobby: []
  exit: []
}>()

const { showMinimap, showEventFeed, reducedFlash, speedUnitLabel, formatSpeedValue } = useUserSettings()

const hudByPlayerId = computed(() => {
  const map = new Map<string, LocalPlayerHudState>()
  for (const h of props.huds) {
    map.set(h.playerId, h)
  }
  return map
})

const liveStandings = computed(() => {
  if (props.gameMode === 'mms_klausur' && props.mmsState) {
    const holds = props.mmsState.holdTimeByPlayerId || {}
    return [...props.players].sort((a, b) => (holds[a.id] ?? 0) - (holds[b.id] ?? 0))
  }
  return [...props.players].sort((a, b) => {
    const ha = hudByPlayerId.value.get(a.id)
    const hb = hudByPlayerId.value.get(b.id)
    return (ha?.position ?? 9) - (hb?.position ?? 9)
  })
})

function getPlayerMmsHoldMs(playerId: string): number {
  return props.mmsState?.holdTimeByPlayerId?.[playerId] ?? 0
}

const minimapRacers = computed<MinimapRacerMarker[]>(() => {
  const markers: MinimapRacerMarker[] = props.players.map((p) => {
    const h = hudByPlayerId.value.get(p.id)
    return {
      id: p.id,
      name: p.name,
      faceId: p.avatar.faceId,
      color: p.badgeColor,
      x: h?.posX ?? 0,
      z: h?.posZ ?? 0
    }
  })

  if (props.isOnlineMode && props.remotePlayers.length > 0) {
    for (const peer of props.remotePlayers) {
      if (peer.status !== 'racing') continue
      markers.push({
        id: peer.id,
        name: peer.name,
        faceId: peer.avatar.faceId,
        color: '#94a3b8',
        x: peer.state.x,
        z: peer.state.z
      })
    }
  }

  if (props.bots.length > 0) {
    for (const bot of props.bots) {
      markers.push({
        id: bot.id,
        name: bot.name,
        faceId: bot.avatar.faceId,
        color: '#a855f7',
        x: bot.x,
        z: bot.z
      })
    }
  }

  return markers
})

const gridClass = computed(() => {
  if (props.players.length === 2) {
    return props.splitLayout2P === 'vertical'
      ? 'grid-cols-2 grid-rows-1'
      : 'grid-cols-1 grid-rows-2'
  }
  return 'grid-cols-2 grid-rows-2'
})

function driftColor(tier?: number): string {
  if (tier === 3) return '#ff2e63'
  if (tier === 2) return '#ffd60a'
  if (tier === 1) return '#00e5ff'
  return '#94a3b8'
}

function posBadgeClass(pos: number): string {
  if (pos === 1) return 'bg-[#ffd60a] text-[#090b1a]'
  if (pos === 2) return 'bg-[#00e5ff] text-[#090b1a]'
  if (pos === 3) return 'bg-[#ff2e63] text-white'
  return 'bg-[#1a2244] text-white'
}
</script>

<template>
  <div class="flex h-screen w-full flex-col overflow-hidden bg-[#0b0e1f]">
    <!-- Dedicated Slim Top Broadcast Control Bar (never overlaps splitscreen player HUDs!) -->
    <header class="relative z-50 flex h-11 shrink-0 items-center justify-between gap-2 border-b-2 border-[#04060f] bg-[#0e1228] px-3 shadow-[0_3px_0_#04060f]">
      <!-- Left: Track + Speed Class + Mode Badges -->
      <div class="flex min-w-0 items-center gap-2">
        <span class="checkered-bar hidden h-5 w-2.5 shrink-0 -skew-x-12 border border-[#04060f] sm:inline-block" />
        <span class="truncate font-display text-base leading-none font-black tracking-wide text-white uppercase italic sm:text-lg">
          {{ courseName }}
        </span>
        <span class="shrink-0 border border-[#04060f] bg-[#00e5ff] px-1.5 py-0.5 font-mono text-[10px] font-black text-[#090b1a] uppercase">
          {{ speedClass }}
        </span>
        <span
          v-if="mirrored"
          class="shrink-0 border border-[#04060f] bg-[#ff2e63] px-1.5 py-0.5 font-mono text-[10px] font-black text-white uppercase"
        >
          MIRROR
        </span>
        <span
          v-if="isOnlineMode"
          class="hidden shrink-0 border border-[#04060f] bg-[#4ade80] px-1.5 py-0.5 font-mono text-[10px] font-black text-[#090b1a] uppercase md:inline-block"
        >
          ONLINE {{ players.length }}P
        </span>
      </div>

      <!-- Center: Live Race Clock OR MMS-Klausur Live Tag Status -->
      <div class="flex shrink-0 items-center gap-2">
        <template v-if="gameMode === 'mms_klausur' && mmsState">
          <div class="flex items-center gap-2 border-2 border-[#04060f] bg-[#ff2e63] px-3 py-0.5 font-mono text-xs font-black text-white uppercase shadow-[2px_2px_0_#04060f]">
            <UIcon
              name="i-lucide-flame"
              class="size-3.5 text-[#ffd60a]"
            />
            <span>MMS: {{ mmsHolderName || 'TAG' }} ({{ Math.ceil(mmsState.fuseRemainingMs / 1000) }}s)</span>
          </div>
          <div class="border-2 border-[#04060f] bg-[#161d3d] px-2.5 py-0.5 font-mono-num text-sm font-black text-[#ffd60a] shadow-[2px_2px_0_#04060f]">
            {{ Math.ceil(mmsState.remainingMs / 1000) }}s
          </div>
        </template>
        <template v-else>
          <div class="border-2 border-[#04060f] bg-[#161d3d] px-3 py-0.5 font-mono-num text-sm font-black text-[#ffd60a] shadow-[2px_2px_0_#04060f]">
            {{ formatRaceTime(raceElapsedMs) }}
          </div>
          <div
            v-if="finishCountdownMs !== null && finishCountdownMs > 0"
            class="border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-wider text-white uppercase shadow-[2px_2px_0_#04060f]"
          >
            Ends {{ Math.ceil(finishCountdownMs / 1000) }}s!
          </div>
        </template>
      </div>

      <!-- Right: Audio + Match Actions -->
      <div class="flex shrink-0 items-center gap-1.5">
        <ClientOnly>
          <AudioSettingsPopover compact />
          <GameSettingsPopover compact />
        </ClientOnly>
        <button
          v-if="!isOnlineMode"
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#00e5ff] px-2.5 py-1 font-mono text-[10px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] hover:bg-[#5ceeff]"
          @click="emit('restart')"
        >
          Restart
        </button>
        <button
          v-else-if="isHost"
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2.5 py-1 font-mono text-[10px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] hover:bg-[#ffe14d]"
          @click="emit('returnLobby')"
        >
          Lobby
        </button>
        <button
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-1 font-mono text-[10px] font-black text-white uppercase shadow-[2px_2px_0_#04060f] hover:bg-[#ff4778]"
          @click="emit('exit')"
        >
          {{ isOnlineMode ? 'Leave' : 'Exit' }}
        </button>
      </div>
    </header>

    <!-- Exact 1:1 Splitscreen Stage (WebGL Canvas + Matching Quadrant HUD Overlay) -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <!-- 3D Splitscreen Canvas Slot -->
      <slot />

      <!-- Matching Splitscreen Grid Overlay (exact 1:1 alignment with WebGL scissor rects) -->
      <div class="pointer-events-none absolute inset-0 z-40">
        <div
          class="grid h-full w-full"
          :class="gridClass"
        >
      <div
        v-for="p in players"
        :key="`hud-${p.id}`"
        class="relative overflow-hidden border-2 border-[#04060f]"
      >
        <!-- Per-quadrant Campus Chaos item overlays (Overhead-Projektor, Klausuren-Stapel, Rammbock, VR Flash) -->
        <RaceItemEffectsOverlay
          compact
          :effects="hudByPlayerId.get(p.id)?.itemEffects"
        />

        <!-- Subtle per-quadrant boost glow & impact flash edge -->
        <div
          v-if="(hudByPlayerId.get(p.id)?.boostIntensity ?? 0) > 0.05"
          class="pointer-events-none absolute inset-0"
          :style="{
            opacity: Math.min(0.6, (hudByPlayerId.get(p.id)?.boostIntensity ?? 0) * 0.5),
            boxShadow: 'inset 0 0 42px 8px rgba(255, 214, 10, 0.75)'
          }"
        />
        <div
          v-if="(hudByPlayerId.get(p.id)?.impactFlash ?? 0) > 0.05"
          class="pointer-events-none absolute inset-0"
          :style="{
            opacity: Math.min(0.65, (hudByPlayerId.get(p.id)?.impactFlash ?? 0) * (reducedFlash ? 0.2 : 0.65)),
            boxShadow: 'inset 0 0 46px 10px rgba(255, 46, 99, 0.85)'
          }"
        />

        <!-- Top-Left: Player Tag + Face + Control Badge -->
        <div class="absolute top-2.5 left-2.5 z-40 flex items-center gap-2 border-2 border-[#04060f] bg-[#0e1228]/92 px-2 py-1 shadow-[3px_3px_0_#04060f]">
          <span
            class="px-1.5 py-0.5 font-display text-sm leading-none font-black text-[#090b1a] italic"
            :style="{ backgroundColor: p.badgeColor }"
          >
            P{{ p.slotIndex + 1 }}
          </span>
          <img
            :src="getAvatarFace(p.avatar.faceId).texture"
            :alt="p.name"
            class="size-6 border border-[#04060f] object-cover"
          >
          <div class="leading-none">
            <div class="max-w-28 truncate font-display text-base font-black tracking-wide text-white uppercase italic">
              {{ p.name }}
            </div>
            <div class="font-mono text-[9px] font-bold text-[#00e5ff] uppercase">
              {{ getControlBindingInfo(p.binding).shortLabel }}
            </div>
          </div>
        </div>

        <!-- Top-Right: MMS-Klausur Tag Status OR Position & Lap Telemetry -->
        <div
          v-if="gameMode === 'mms_klausur'"
          class="absolute top-2.5 right-2.5 z-40 flex items-stretch overflow-hidden border-2 border-[#04060f] bg-[#0e1228]/92 shadow-[3px_3px_0_#04060f]"
        >
          <div
            class="flex items-center justify-center border-r-2 border-[#04060f] px-2 py-1 font-display text-sm leading-none font-black uppercase italic"
            :class="
              mmsState?.holderId === p.id
                ? 'animate-pulse bg-[#ff2e63] text-white'
                : 'bg-[#4ade80] text-[#090b1a]'
            "
          >
            {{ mmsState?.holderId === p.id ? 'IT!' : 'SAFE' }}
          </div>
          <div class="flex items-center px-2.5 py-1">
            <div>
              <span class="block font-mono text-[8px] font-extrabold tracking-widest text-[#ff2e63] uppercase">Gehalten</span>
              <span class="font-mono-num text-sm leading-none font-black text-white">
                {{ formatMmsHoldTime(getPlayerMmsHoldMs(p.id)) }}
              </span>
            </div>
          </div>
        </div>

        <div
          v-else
          class="absolute top-2.5 right-2.5 z-40 flex items-stretch overflow-hidden border-2 border-[#04060f] bg-[#0e1228]/92 shadow-[3px_3px_0_#04060f]"
        >
          <div
            class="flex flex-col items-center justify-center border-r-2 border-[#04060f] px-2.5 py-1"
            :class="posBadgeClass(hudByPlayerId.get(p.id)?.position ?? 1)"
          >
            <span class="font-display text-xl leading-none font-black italic">
              {{ ordinal(hudByPlayerId.get(p.id)?.position ?? 1) }}
            </span>
          </div>
          <div class="flex items-center px-2.5 py-1">
            <div>
              <span class="block font-mono text-[8px] font-extrabold tracking-widest text-[#00e5ff] uppercase">Lap</span>
              <span class="font-display text-lg leading-none font-black text-white">
                {{ hudByPlayerId.get(p.id)?.lap ?? 1 }}<span class="text-slate-500">/{{ totalLaps }}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- Center-Top Status Banner (BOOST PAD!, FINAL LAP!, FINISH!) -->
        <div
          v-if="hudByPlayerId.get(p.id)?.statusBanner && !countdownLabel"
          class="absolute top-14 left-1/2 z-40 -translate-x-1/2"
        >
          <div
            class="font-display -skew-x-10 border-2 border-[#04060f] px-4 py-0.5 text-base font-black tracking-wider uppercase italic shadow-[4px_4px_0_#04060f] sm:text-lg"
            :class="
              hudByPlayerId.get(p.id)?.finished
                ? 'bg-[#ffd60a] text-[#090b1a]'
                : 'bg-[#00e5ff] text-[#090b1a]'
            "
          >
            <span class="inline-block skew-x-10">{{ hudByPlayerId.get(p.id)?.statusBanner }}</span>
          </div>
        </div>

        <!-- Bottom-Center: Compact Drift Charge Meter -->
        <div
          v-if="(hudByPlayerId.get(p.id)?.driftDir ?? 0) !== 0"
          class="absolute bottom-3 left-1/2 z-40 -translate-x-1/2 border-2 border-[#04060f] bg-[#0e1228]/92 px-2.5 py-1 shadow-[3px_3px_0_#04060f]"
        >
          <div class="h-1.5 w-28 overflow-hidden bg-[#1b2244]">
            <div
              class="h-full transition-all duration-75"
              :style="{
                width: `${Math.min(100, Math.round((hudByPlayerId.get(p.id)?.driftCharge ?? 0) * 100))}%`,
                backgroundColor: driftColor(hudByPlayerId.get(p.id)?.driftTier)
              }"
            />
          </div>
        </div>

        <!-- Bottom-Right: Held Item + Speedometer -->
        <div class="absolute right-2.5 bottom-2.5 z-40 flex items-end gap-1.5">
          <div
            v-if="hudByPlayerId.get(p.id)?.heldItemId"
            class="border-2 border-[#04060f] px-2 py-1 text-center shadow-[3px_3px_0_#04060f]"
            :style="{
              backgroundColor: getItemDefinition(hudByPlayerId.get(p.id)?.heldItemId)?.bgColor || '#ff2e63',
              color: getItemDefinition(hudByPlayerId.get(p.id)?.heldItemId)?.textColor || '#ffffff'
            }"
          >
            <div class="font-mono text-[8px] font-black uppercase">
              {{ getControlBindingInfo(p.binding).itemHint }}
            </div>
            <div class="font-display flex items-center justify-center gap-1 text-xs leading-tight font-black uppercase italic">
              <UIcon
                v-if="getItemDefinition(hudByPlayerId.get(p.id)?.heldItemId)?.icon"
                :name="getItemDefinition(hudByPlayerId.get(p.id)?.heldItemId)!.icon"
                class="size-3"
              />
              <span>{{ getItemDefinition(hudByPlayerId.get(p.id)?.heldItemId)?.shortName || 'ITEM' }}</span>
            </div>
          </div>

          <div
            class="border-2 px-2.5 py-1 text-right shadow-[3px_3px_0_#04060f]"
            :class="
              hudByPlayerId.get(p.id)?.boostActive
                ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                : 'border-[#2b3663] bg-[#0e1228]/92 text-white'
            "
          >
            <div class="font-display text-2xl leading-none font-black italic">
              {{ formatSpeedValue(hudByPlayerId.get(p.id)?.speedKmh ?? 0) }}
            </div>
            <div
              class="font-mono text-[8px] font-black tracking-widest uppercase"
              :class="hudByPlayerId.get(p.id)?.boostActive ? 'text-[#090b1a]' : 'text-[#00e5ff]'"
            >
              {{ speedUnitLabel }}
            </div>
          </div>
        </div>
      </div>

      <!-- 3-PLAYER BONUS QUADRANT: Live Race Monitor & Standings -->
      <div
        v-if="players.length === 3"
        class="relative flex flex-col justify-between border-2 border-[#04060f] bg-[#0b0e1f] p-4"
      >
        <div class="flex items-center justify-between border-b-2 border-[#2b3663] pb-2">
          <div>
            <div class="font-mono text-[10px] font-black tracking-widest text-[#00e5ff] uppercase">
              {{ courseName }} &bull; {{ speedClass }}{{ mirrored ? ' MIRROR' : '' }}
            </div>
            <div class="font-display text-2xl leading-none font-black text-white uppercase italic">
              Live Standings
            </div>
          </div>
          <div class="border-2 border-[#04060f] bg-[#ffd60a] px-3 py-1 font-mono-num text-base font-black text-[#090b1a] shadow-[3px_3px_0_#04060f]">
            {{ gameMode === 'mms_klausur' && mmsState ? `${Math.ceil(mmsState.remainingMs / 1000)}s` : formatRaceTime(raceElapsedMs) }}
          </div>
        </div>

        <div class="my-auto grid grid-cols-12 items-center gap-3 py-2">
          <div class="col-span-7 space-y-2">
            <div
              v-for="(p, standIdx) in liveStandings"
              :key="`monitor-${p.id}`"
              class="flex items-center justify-between border-2 border-[#232d54] bg-[#131832] px-2.5 py-1.5"
            >
              <div class="flex min-w-0 items-center gap-2">
                <span
                  class="font-display inline-flex w-7 shrink-0 justify-center border border-[#04060f] py-0.5 text-xs font-black"
                  :class="posBadgeClass(gameMode === 'mms_klausur' ? standIdx + 1 : (hudByPlayerId.get(p.id)?.position ?? 1))"
                >
                  {{ ordinal(gameMode === 'mms_klausur' ? standIdx + 1 : (hudByPlayerId.get(p.id)?.position ?? 1)) }}
                </span>
                <img
                  :src="getAvatarFace(p.avatar.faceId).texture"
                  :alt="p.name"
                  class="size-6 shrink-0 border-2 object-cover"
                  :style="{ borderColor: p.badgeColor }"
                >
                <span class="truncate font-display text-base font-black text-white uppercase italic">{{ p.name }}</span>
              </div>
              <span
                class="font-mono-num shrink-0 text-[11px] font-black"
                :class="gameMode === 'mms_klausur' && mmsState?.holderId === p.id ? 'text-[#ff2e63]' : 'text-[#00e5ff]'"
              >
                <template v-if="gameMode === 'mms_klausur'">
                  {{ formatMmsHoldTime(getPlayerMmsHoldMs(p.id)) }}
                </template>
                <template v-else>
                  {{
                    hudByPlayerId.get(p.id)?.finished
                      ? formatRaceTime(hudByPlayerId.get(p.id)?.finishTimeMs ?? null)
                      : `L${hudByPlayerId.get(p.id)?.lap ?? 1}/${totalLaps}`
                  }}
                </template>
              </span>
            </div>
          </div>

          <div
            v-if="course && showMinimap"
            class="col-span-5 flex items-center justify-center"
          >
            <RaceMinimap
              :course="course"
              :racers="minimapRacers"
              :mirrored="mirrored"
              compact
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#2b3663] pt-2 font-mono text-[10px] font-bold text-slate-400">
          <span>3-PLAYER SPLITSCREEN</span>
          <span class="text-[#ffd60a]">SUPER MARIUS KART</span>
        </div>
      </div>
    </div>

    <!-- Floating Spline Minimap on Split Seam for 2P & 4P -->
        <div
          v-if="course && showMinimap && players.length !== 3"
          class="pointer-events-none absolute z-40"
          :class="
            players.length === 2 && splitLayout2P === 'horizontal'
              ? 'top-1/2 left-3 -translate-y-1/2'
              : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
          "
        >
          <RaceMinimap
            :course="course"
            :racers="minimapRacers"
            :mirrored="mirrored"
            compact
          />
        </div>

        <!-- Lower-Center Live Commentary & Overtake Event Feed (for players & couch viewers!) -->
        <RaceEventFeed
          v-if="showEventFeed"
          :events="raceEvents"
        />

        <!-- Shared 3 - 2 - 1 - GO! Countdown Slam -->
        <div
          v-if="countdownLabel"
          class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center"
        >
          <div class="font-display -skew-x-10 border-4 border-[#04060f] bg-[#ffd60a] px-14 py-5 text-center text-8xl font-black tracking-wider text-[#090b1a] uppercase italic shadow-[10px_10px_0_#ff2e63]">
            <span class="inline-block skew-x-10">{{ countdownLabel }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
