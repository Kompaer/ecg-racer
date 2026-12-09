<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { TresCanvas } from '@tresjs/core'
import LobbyArenaScene from './LobbyArenaScene.client.vue'
import type { LobbyKartProjection } from './LobbyArenaScene.client.vue'
import type { CarData } from '~/types/car'
import { getLastRoundBadge, lastRoundBadgeClass } from '~/types/race'
import type { LobbyChatMessage, LobbyTauntPayload, RaceResults, RoomPlayerInfo } from '~/types/race'
import type { GameModeId } from '~/types/gameModes'

const props = withDefaults(
  defineProps<{
    players: RoomPlayerInfo[]
    carsById: Record<string, CarData>
    myPeerId: string | null
    hostId: string | null
    winnerPlayerId?: string | null
    lastResults?: RaceResults | null
    incomingTaunt?: LobbyTauntPayload | null
    gameMode?: GameModeId
    bigHead?: boolean
    chatMessages: LobbyChatMessage[]
    highlightedPlayerId?: string | null
    partyPulseAt?: number
    /** Fill parent container cleanly as a fullscreen background stage. */
    fullscreen?: boolean
    /** Gently blur & dim the 3D scene while Setup Round or Garage overlay is open. */
    blurred?: boolean
    /** Optional future custom 3D GLB room URL for Gebäude LE Lobby. */
    modelUrl?: string | null
  }>(),
  {
    winnerPlayerId: null,
    lastResults: null,
    incomingTaunt: null,
    gameMode: 'grand_prix',
    bigHead: false,
    highlightedPlayerId: null,
    partyPulseAt: 0,
    fullscreen: false,
    blurred: false,
    modelUrl: null
  }
)

const cameraMode = ref<'wide' | 'orbit'>('wide')
const projections = ref<Record<string, LobbyKartProjection>>({})

interface ActiveBubble {
  id: string
  text: string
  expiresAt: number
}

const activeBubbles = ref<Record<string, ActiveBubble>>({})
const activeHonks = ref<Record<string, { id: string, expiresAt: number }>>({})
const chatTriggerByPlayerId = ref<Record<string, number>>({})
const seenMessageIds = new Set<string>()
let bubblePruneTimer: number | null = null

const isMmsMode = computed(() => props.gameMode === 'mms_klausur')

function handleProjections(next: Record<string, LobbyKartProjection>) {
  projections.value = next
}

// Broadcasted lobby honks/taunts -> make that player's 3D kart hop & pop a comic HONK! burst for everyone!
watch(
  () => props.incomingTaunt,
  (taunt) => {
    if (!taunt?.senderId) return
    const nowPerf = performance.now()
    chatTriggerByPlayerId.value = {
      ...chatTriggerByPlayerId.value,
      [taunt.senderId]: nowPerf
    }
    activeHonks.value = {
      ...activeHonks.value,
      [taunt.senderId]: {
        id: taunt.id,
        expiresAt: nowPerf + 1750
      }
    }
  }
)

// Track newly arriving lobby chat messages -> pop comic speech bubbles right above that player's 3D kart!
watch(
  () => props.chatMessages,
  (list) => {
    const nowEpoch = Date.now()
    const nowPerf = performance.now()
    let updatedBubbles: Record<string, ActiveBubble> | null = null
    let updatedTriggers: Record<string, number> | null = null

    for (const msg of list) {
      if (seenMessageIds.has(msg.id)) continue
      seenMessageIds.add(msg.id)
      if (msg.system || !msg.senderId || !msg.text.trim()) continue
      // Only pop bubbles for fresh messages (within last 10s) so old history doesn't spam on join
      if (nowEpoch - msg.timestamp > 10_000) continue

      if (!updatedBubbles) updatedBubbles = { ...activeBubbles.value }
      if (!updatedTriggers) updatedTriggers = { ...chatTriggerByPlayerId.value }

      updatedBubbles[msg.senderId] = {
        id: msg.id,
        text: msg.text.slice(0, 96),
        expiresAt: nowPerf + 6800
      }
      updatedTriggers[msg.senderId] = nowPerf
    }

    if (updatedBubbles) activeBubbles.value = updatedBubbles
    if (updatedTriggers) chatTriggerByPlayerId.value = updatedTriggers
  },
  { immediate: true, deep: true }
)

onMounted(() => {
  bubblePruneTimer = window.setInterval(() => {
    const now = performance.now()
    let changed = false
    const next: Record<string, ActiveBubble> = {}
    for (const [k, v] of Object.entries(activeBubbles.value)) {
      if (v.expiresAt > now) {
        next[k] = v
      } else {
        changed = true
      }
    }
    if (changed) {
      activeBubbles.value = next
    }
    let honksChanged = false
    const nextHonks: Record<string, { id: string, expiresAt: number }> = {}
    for (const [k, v] of Object.entries(activeHonks.value)) {
      if (v.expiresAt > now) {
        nextHonks[k] = v
      } else {
        honksChanged = true
      }
    }
    if (honksChanged) {
      activeHonks.value = nextHonks
    }
  }, 300)
})

onUnmounted(() => {
  if (bubblePruneTimer !== null) {
    window.clearInterval(bubblePruneTimer)
    bubblePruneTimer = null
  }
})
</script>

<template>
  <div
    class="relative w-full overflow-hidden bg-[#0b0e1f]"
    :class="[
      fullscreen ? 'h-full' : 'h-68 border-b-2 border-[#04060f] sm:h-80',
      isMmsMode && !fullscreen ? 'ring-1 ring-inset ring-[#ff2e63]/40' : ''
    ]"
  >
    <!-- Live 3D LE Building Lobby Canvas + Projected Nametags (blurs smoothly behind Setup overlay!) -->
    <div
      class="absolute inset-0 transition-all duration-300"
      :class="blurred ? 'scale-[1.018] blur-[5px] brightness-[0.68]' : ''"
    >
      <ClientOnly>
        <TresCanvas
          shadows
          :clear-color="isMmsMode ? '#140915' : '#0b1024'"
        >
          <Suspense>
            <LobbyArenaScene
              :players="players"
              :cars-by-id="carsById"
              :winner-player-id="winnerPlayerId"
              :game-mode="gameMode"
              :big-head="bigHead"
              :highlighted-player-id="highlightedPlayerId"
              :chat-trigger-by-player-id="chatTriggerByPlayerId"
              :party-pulse-at="partyPulseAt"
              :camera-mode="cameraMode"
              :right-sidebar-clearance="fullscreen"
              :model-url="modelUrl"
              :on-projections="handleProjections"
            />
          </Suspense>
        </TresCanvas>
      </ClientOnly>

      <!-- Projected Crisp 2D Nametags + Comic Chat Speech Bubbles above each 3D Kart -->
      <div class="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        <template
          v-for="p in players"
          :key="`tag-${p.id}`"
        >
          <div
            v-if="projections[p.id]?.visible"
            class="absolute flex flex-col items-center"
            :style="{
              left: `${projections[p.id]!.xPct}%`,
              top: `${projections[p.id]!.yPct}%`,
              zIndex: activeBubbles[p.id] ? 60 : projections[p.id]!.zIndex,
              transform: 'translate(-50%, -100%)'
            }"
          >
            <!-- Animated Comic Speech Bubble on Chat (with last-round rank badge!) -->
            <div
              v-if="activeBubbles[p.id]"
              class="chat-bubble-pop relative mb-1.5 max-w-[200px] border-2 border-[#04060f] bg-white px-2.5 py-1 text-center text-[11px] leading-snug font-extrabold break-words text-[#090b1a] shadow-[3px_3px_0_#04060f]"
            >
              <div
                v-if="getLastRoundBadge(lastResults, p.id, p.name)"
                class="mb-0.5 flex items-center justify-center gap-1"
              >
                <span
                  class="border px-1 py-0.2 font-mono text-[8px] leading-none font-black uppercase"
                  :class="lastRoundBadgeClass(getLastRoundBadge(lastResults, p.id, p.name)!)"
                >
                  {{ getLastRoundBadge(lastResults, p.id, p.name)!.shortLabel }}
                </span>
              </div>
              <div>{{ activeBubbles[p.id]!.text }}</div>
              <span class="absolute -bottom-1.5 left-1/2 size-2.5 -translate-x-1/2 rotate-45 border-r-2 border-b-2 border-[#04060f] bg-white" />
            </div>

            <!-- Live Broadcasted HONK! Burst Pill -->
            <div
              v-else-if="activeHonks[p.id]"
              :key="activeHonks[p.id]!.id"
              class="chat-bubble-pop relative mb-1.5 flex items-center gap-1 border-2 border-[#04060f] bg-[#ff2e63] px-2 py-0.5 font-display text-xs leading-none font-black tracking-wider text-white uppercase italic shadow-[3px_3px_0_#ffd60a]"
            >
              <span>📣 HONK!</span>
              <span class="absolute -bottom-1.5 left-1/2 size-2 -translate-x-1/2 rotate-45 border-r-2 border-b-2 border-[#04060f] bg-[#ff2e63]" />
            </div>

            <!-- Crisp Floating Nametag Pill + Last-Round Placement -->
            <div
              class="flex items-center gap-1 border-2 border-[#04060f] px-2 py-0.5 font-mono text-[10px] leading-none font-black whitespace-nowrap shadow-[2px_2px_0_#04060f]"
              :class="
                p.id === myPeerId
                  ? 'bg-[#00e5ff] text-[#090b1a]'
                  : p.isBot
                    ? 'bg-[#2a194d]/95 text-[#e9d5ff]'
                    : 'bg-[#0e1228]/92 text-white'
              "
            >
              <span
                v-if="getLastRoundBadge(lastResults, p.id, p.name)"
                class="border px-1 py-0.2 font-mono text-[8px] leading-none font-black uppercase"
                :class="lastRoundBadgeClass(getLastRoundBadge(lastResults, p.id, p.name)!)"
              >
                {{ getLastRoundBadge(lastResults, p.id, p.name)!.shortLabel }}
              </span>
              <UIcon
                v-else-if="winnerPlayerId === p.id"
                name="i-lucide-crown"
                class="size-3 shrink-0 text-[#ffd60a]"
              />
              <span class="max-w-26 truncate">{{ p.name }}</span>
              <span
                v-if="p.isBot"
                class="bg-[#a855f7] px-1 py-0.2 text-[8px] font-black text-white uppercase"
              >
                BOT
              </span>
              <span
                v-else-if="p.id === hostId"
                class="bg-[#ffd60a] px-1 py-0.2 text-[8px] font-black text-[#090b1a] uppercase"
              >
                HOST
              </span>
            </div>
          </div>
        </template>
      </div>
    </div>

    <!-- Top-Left Live Room Status Badge -->
    <div class="pointer-events-none absolute top-3 left-3 z-30 flex items-center gap-1.5">
      <span
        class="inline-flex items-center gap-1.5 border-2 border-[#04060f] px-2.5 py-0.5 font-mono text-[10px] font-black tracking-wider uppercase shadow-[2px_2px_0_#04060f]"
        :class="isMmsMode ? 'bg-[#ff2e63] text-white' : 'bg-[#ffd60a] text-[#090b1a]'"
      >
        <span class="size-1.5 animate-pulse rounded-full bg-current" />
        <span>GEBÄUDE LE FOYER</span>
      </span>
      <span
        v-if="winnerPlayerId"
        class="hidden items-center gap-1 border-2 border-[#04060f] bg-[#0e1228]/90 px-2 py-0.5 font-mono text-[9px] font-black text-[#ffd60a] uppercase shadow-[2px_2px_0_#04060f] sm:inline-flex"
      >
        <UIcon
          name="i-lucide-crown"
          class="size-3"
        />
        <span>{{ players.find(p => p.id === winnerPlayerId)?.name }}</span>
      </span>
    </div>

    <!-- Camera Toggle Pill (shifted left of right-hand sidebar in fullscreen mode!) -->
    <div
      class="absolute top-3 z-30 flex items-center gap-1.5"
      :class="fullscreen ? 'right-3 lg:right-[372px]' : 'right-2.5'"
    >
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1 border-2 border-[#04060f] bg-[#0e1228]/90 px-2.5 py-1 font-mono text-[9px] font-black tracking-wider text-slate-200 uppercase shadow-[2px_2px_0_#04060f] transition hover:border-[#00e5ff] hover:text-[#00e5ff]"
        @click="cameraMode = cameraMode === 'wide' ? 'orbit' : 'wide'"
      >
        <UIcon
          :name="cameraMode === 'wide' ? 'i-lucide-video' : 'i-lucide-orbit'"
          class="size-3"
        />
        <span>{{ cameraMode === 'wide' ? 'Wide Cam' : 'Orbit Cam' }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.chat-bubble-pop {
  animation: lobby-bubble-in 260ms cubic-bezier(0.2, 1.3, 0.35, 1) forwards;
}

@keyframes lobby-bubble-in {
  0% {
    opacity: 0;
    transform: translateY(6px) scale(0.72);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
</style>
