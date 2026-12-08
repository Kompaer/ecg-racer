<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { TresCanvas } from '@tresjs/core'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import KartPreview from '~/components/Kart/KartPreview.client.vue'
import LeaderboardPanel from '~/components/Menu/LeaderboardPanel.client.vue'
import LobbyChatPanel from '~/components/Lobby/LobbyChatPanel.client.vue'
import { LOCAL_CONTROL_BINDINGS, getControlBindingInfo } from '~/composables/useCarControls'
import type { ControlBinding } from '~/composables/useCarControls'
import { animateStaggerIn, animateTabSweep } from '~/utils/uiMotion'
import {
  AVATAR_FACES,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type { CarData } from '~/types/car'
import { formatMmsHoldTime, formatRaceTime, ordinal } from '~/types/race'
import type { LeaderboardResponse, LobbyChatMessage, RaceResults, RoomPlayerInfo, RoomSnapshot } from '~/types/race'
import { RACE_SPEED_CLASSES } from '~/types/items'
import type { RaceSpeedClass } from '~/types/items'
import { CHAOS_RULES, GAME_MODES } from '~/types/gameModes'
import type { ChaosRuleId, GameModeId } from '~/types/gameModes'
import { isCourseCompatibleWithMode } from '~/types/course'
import type { GhostSummary } from '~/types/ghost'

interface CourseSummary {
  id: string
  name: string
  laps: number
  supportedModes?: GameModeId[]
}

interface CarSummary {
  id: string
  name: string
}

const props = defineProps<{
  sessionName: string
  room: RoomSnapshot | null
  myPeerId: string | null
  isHost: boolean
  isGamepadConnected: boolean
  showCustomizer: boolean
  playerName: string
  selectedKartId: string
  selectedAvatar: AvatarSelection
  previewCarData: CarData
  selectedCourseId: string
  speedClass: RaceSpeedClass
  mirrored: boolean
  gameMode: GameModeId
  chaosRules: ChaosRuleId[]
  botCount: number
  ghostEnabled: boolean
  ghostSummaries: GhostSummary[]
  selectedGhostId: string | null
  availableCourses: CourseSummary[]
  availableCars: CarSummary[]
  leaderboard: LeaderboardResponse | null
  leaderboardTab: 'overall' | 'tracks'
  leaderboardCourseFilter: string
  chatMessages: LobbyChatMessage[]
  localBindings: Record<string, Exclude<ControlBinding, 'all'>>
  splitLayout2P: 'horizontal' | 'vertical'
  courseNameById: (id?: string | null) => string
  carNameById: (id?: string | null) => string
}>()

const emit = defineEmits<{
  'update:showCustomizer': [open: boolean]
  'update:playerName': [name: string]
  'update:leaderboardTab': [tab: 'overall' | 'tracks']
  'update:leaderboardCourseFilter': [courseId: string]
  'update:splitLayout2P': [layout: 'horizontal' | 'vertical']
  'select-face': [faceId: string, ev: MouseEvent]
  'select-suit': [comboId: string, ev: MouseEvent]
  'select-kart': [kartId: string, ev: MouseEvent]
  'select-course': [courseId: string, ev: MouseEvent]
  'select-speed-class': [speedClass: RaceSpeedClass]
  'toggle-mirrored': []
  'select-game-mode': [mode: GameModeId]
  'toggle-chaos-rule': [rule: ChaosRuleId]
  'update:botCount': [count: number]
  'toggle-ghost': []
  'select-ghost': [ghostId: string]
  'add-local-guest': []
  'remove-local-guest': [playerId: string]
  'update-local-guest': [payload: { playerId: string, playerName?: string, kartId?: string, avatar?: AvatarSelection }]
  'set-local-binding': [payload: { playerId: string, binding: Exclude<ControlBinding, 'all'> }]
  'send-chat': [text: string]
  'roll-name': [ev: MouseEvent]
  'taunt': [ev: MouseEvent]
  'start-race': []
  'leave': []
  'replay-podium': [results: RaceResults]
  'refresh-leaderboard': []
}>()

const lobbyMainRef = ref<HTMLElement | null>(null)
const lobbyDrawerRef = ref<HTMLElement | null>(null)
const editingLobbyName = ref(false)
const editingGuestId = ref<string | null>(null)

const localOwnedPlayers = computed<RoomPlayerInfo[]>(() => {
  if (!props.room || !props.myPeerId) return []
  return props.room.players.filter(p => !p.isBot && (p.ownerPeerId || p.id) === props.myPeerId)
})

const compatibleCourses = computed(() =>
  props.availableCourses.filter(c => isCourseCompatibleWithMode(c, props.gameMode))
)

function isLocalOwned(p: RoomPlayerInfo): boolean {
  if (!props.myPeerId || p.isBot) return false
  return p.id === props.myPeerId || p.ownerPeerId === props.myPeerId
}

function getLocalSlotNumber(playerId: string): number {
  const idx = localOwnedPlayers.value.findIndex(p => p.id === playerId)
  return idx >= 0 ? idx + 1 : 1
}

function getPlayerBinding(playerId: string): Exclude<ControlBinding, 'all'> {
  return props.localBindings[playerId] ?? 'kb_wasd'
}

watch(
  () => props.showCustomizer,
  (open) => {
    if (open) {
      void nextTick(() => animateTabSweep(lobbyDrawerRef.value, 1, 300))
    }
  }
)

watch(
  () => props.room?.id,
  () => {
    void nextTick(() => {
      animateStaggerIn(lobbyMainRef.value, '[data-anim-item]', {
        staggerMs: 45,
        distanceX: 0,
        distanceY: 16
      })
    })
  },
  { immediate: true }
)

function rankAccentClass(rank: number): string {
  if (rank === 1) return 'bg-[#ffd60a] text-[#090b1a] border border-[#04060f]'
  if (rank === 2) return 'bg-[#00e5ff] text-[#090b1a] border border-[#04060f]'
  if (rank === 3) return 'bg-[#ff2e63] text-white border border-[#04060f]'
  return 'bg-[#1a2244] text-slate-200 border border-[#2b3663]'
}
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <header class="border-b-2 border-[#2b3663] bg-[#0e1228]">
      <div class="party-rainbow-bar h-1.5 w-full" />
      <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3">
        <div class="flex items-center gap-3">
          <span class="-skew-x-10 border-2 border-[#04060f] bg-[#00e5ff] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-widest text-[#090b1a] uppercase shadow-[3px_3px_0_#04060f]">
            <span class="inline-block skew-x-10">Party Lobby</span>
          </span>
          <h1 class="font-display text-3xl font-black tracking-wide text-white uppercase italic drop-shadow-[3px_3px_0_#04060f]">
            {{ sessionName }}
          </h1>
        </div>

        <div class="flex items-center gap-2">
          <ClientOnly>
            <AudioSettingsPopover />
            <GameSettingsPopover />
          </ClientOnly>
          <button
            type="button"
            data-gp-item
            class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-3.5 py-1.5 text-xs font-black tracking-wider text-white uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778]"
            @click="emit('update:showCustomizer', !showCustomizer)"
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
            <span>{{ showCustomizer ? 'Close Garage' : 'Garage' }}</span>
          </button>

          <button
            type="button"
            data-gp-item
            class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-xs font-black tracking-wider text-slate-200 uppercase hover:border-[#ff2e63] hover:text-[#ff2e63]"
            @click="emit('leave')"
          >
            <span>Leave</span>
          </button>
        </div>
      </div>
    </header>

    <main
      ref="lobbyMainRef"
      class="mx-auto w-full max-w-6xl flex-1 space-y-5 px-5 py-5"
    >
      <!-- Quick Garage Drawer -->
      <section
        v-if="showCustomizer"
        ref="lobbyDrawerRef"
        class="party-card-magenta grid gap-5 p-4 md:grid-cols-12"
      >
        <div class="h-56 overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f] md:col-span-4">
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

        <div class="space-y-4 md:col-span-8">
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="flex items-stretch gap-1.5">
              <input
                :value="playerName"
                type="text"
                maxlength="24"
                placeholder="Driver Name"
                class="font-display min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-2 text-lg font-black tracking-wide text-white uppercase focus:border-[#ffd60a] focus:outline-none"
                @input="emit('update:playerName', ($event.target as HTMLInputElement).value)"
              >
              <button
                type="button"
                title="Roll random funny name"
                class="btn-party-chip flex size-11 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                @click="emit('roll-name', $event)"
              >
                <UIcon
                  name="i-lucide-dices"
                  class="size-4"
                />
              </button>
            </div>

            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="car in availableCars"
                :key="car.id"
                type="button"
                data-gp-item
                class="cursor-pointer border-2 px-3 py-2 text-xs font-extrabold transition"
                :class="
                  selectedKartId === car.id
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white hover:text-white'
                "
                @click="emit('select-kart', car.id, $event)"
              >
                {{ car.name }}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <button
              v-for="face in AVATAR_FACES"
              :key="face.id"
              type="button"
              data-gp-item
              :aria-label="face.name"
              class="roster-tile size-14 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
              :class="
                selectedAvatar.faceId === face.id
                  ? 'roster-tile-active border-[#ffd60a]'
                  : 'border-[#2b3663] opacity-85 hover:opacity-100'
              "
              @click="emit('select-face', face.id, $event)"
            >
              <img
                :src="face.thumbnail || face.texture"
                :alt="face.name"
                class="size-full object-cover"
              >
            </button>
          </div>

          <div class="flex flex-wrap gap-2.5">
            <button
              v-for="combo in SUIT_COLOR_COMBOS"
              :key="combo.id"
              type="button"
              data-gp-item
              :aria-label="combo.name"
              class="suit-chip size-8 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
              :class="selectedAvatar.suitComboId === combo.id ? 'suit-chip-active' : 'opacity-85 hover:opacity-100'"
              @click="emit('select-suit', combo.id, $event)"
            >
              <span
                class="block size-full"
                :style="{ background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)` }"
              />
            </button>
          </div>
        </div>
      </section>

      <!-- Last Race Results -->
      <section
        v-if="room?.lastResults"
        data-anim-item
        class="party-card-yellow overflow-hidden"
      >
        <div class="flex items-center justify-between border-b-2 border-[#04060f] bg-[#ffd60a] px-4 py-2.5 text-[#090b1a]">
          <div class="flex items-center gap-2.5">
            <span class="checkered-bar inline-block h-4 w-4 border border-[#04060f]" />
            <h2 class="font-display text-xl font-black tracking-wider uppercase italic">
              {{ room.lastResults.gameMode === 'mms_klausur' ? 'MMS-Klausur Auswertung' : 'Race Results' }} &mdash; {{ room.lastResults.courseName }}
            </h2>
          </div>
          <div class="flex items-center gap-2.5">
            <button
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-1 font-mono text-[11px] font-black tracking-wider text-white uppercase shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
              title="Replay victory podium animation"
              @click="emit('replay-podium', room.lastResults)"
            >
              <UIcon
                name="i-lucide-trophy"
                class="size-3.5"
              />
              <span>Podium</span>
            </button>
            <span class="font-mono-num text-xs font-black">
              {{ room.lastResults.gameMode === 'mms_klausur' ? 'MMS-TAG MINIGAME' : `${room.lastResults.laps} LAPS` }}
            </span>
          </div>
        </div>

        <div class="overflow-x-auto px-4 py-2">
          <table class="w-full text-left text-sm">
            <thead class="border-b-2 border-[#2b3663] font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
              <tr>
                <th class="py-2 pr-3">Pos</th>
                <th class="py-2 pr-3">Driver</th>
                <th class="py-2 pr-3">Kart</th>
                <th class="py-2 pr-3">{{ room.lastResults.gameMode === 'mms_klausur' ? 'Gehalten' : 'Time' }}</th>
                <th class="py-2 pr-3">{{ room.lastResults.gameMode === 'mms_klausur' ? 'Status' : 'Best Lap' }}</th>
                <th class="py-2">{{ room.lastResults.gameMode === 'mms_klausur' ? 'Note' : 'Pts' }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#232d54]">
              <tr
                v-for="entry in room.lastResults.entries"
                :key="entry.playerId"
                :class="entry.playerId === myPeerId ? 'bg-[#ffd60a]/12' : ''"
              >
                <td class="py-2.5 pr-3">
                  <span
                    class="font-display inline-flex w-9 justify-center py-0.5 text-sm font-black"
                    :class="rankAccentClass(entry.position)"
                  >
                    {{ ordinal(entry.position) }}
                  </span>
                </td>
                <td class="py-2.5 pr-3 font-extrabold text-white">
                  <div class="flex items-center gap-2">
                    <img
                      :src="getAvatarFace(entry.avatar.faceId).texture"
                      :alt="entry.avatar.faceId"
                      class="size-7 border-2 object-cover"
                      :style="{ borderColor: getSuitCombo(entry.avatar.suitComboId).suit1 }"
                    >
                    <span>{{ entry.name }}</span>
                  </div>
                </td>
                <td class="py-2.5 pr-3 text-slate-300">
                  {{ carNameById(entry.kartId) }}
                </td>
                <template v-if="room.lastResults.gameMode === 'mms_klausur'">
                  <td class="font-mono-num py-2.5 pr-3 font-bold text-white">
                    {{ formatMmsHoldTime(entry.mmsHoldMs ?? entry.timeMs) }}
                  </td>
                  <td class="py-2.5 pr-3 font-mono text-[11px] font-black uppercase">
                    <span :class="entry.grade === '5,0' ? 'text-[#ff2e63]' : 'text-[#4ade80]'">
                      {{ entry.grade === '5,0' ? 'DRITTVERSUCH!' : 'BESTANDEN' }}
                    </span>
                  </td>
                  <td class="font-mono-num py-2.5 font-black">
                    <span
                      class="border border-[#04060f] px-2 py-0.5 text-xs"
                      :class="
                        entry.grade === '5,0'
                          ? 'bg-[#ff2e63] text-white'
                          : entry.grade === '1,0' || entry.grade === '1,3'
                            ? 'bg-[#ffd60a] text-[#090b1a]'
                            : 'bg-[#00e5ff] text-[#090b1a]'
                      "
                    >
                      {{ entry.grade || '4,0' }}
                    </span>
                  </td>
                </template>
                <template v-else>
                  <td class="font-mono-num py-2.5 pr-3 font-bold text-white">
                    {{ entry.finished ? formatRaceTime(entry.timeMs) : 'DNF' }}
                  </td>
                  <td class="font-mono-num py-2.5 pr-3 text-slate-400">
                    {{ formatRaceTime(entry.bestLapMs) }}
                  </td>
                  <td class="font-mono-num py-2.5 font-black text-[#ffd60a]">
                    +{{ entry.points }}
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Starting Grid + Track Picker -->
      <div class="grid gap-5 md:grid-cols-12">
        <section
          data-anim-item
          class="party-card-cyan p-4 md:col-span-7"
        >
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <h2 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
                Starting Grid
              </h2>
              <span class="font-mono-num border border-[#04060f] bg-[#00e5ff] px-2 py-0.5 text-xs font-black text-[#090b1a]">
                {{ room?.players.length || 1 }} READY
              </span>
            </div>

            <button
              v-if="localOwnedPlayers.length < 4"
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#4ade80] px-2.5 py-1 font-mono text-[10px] font-black tracking-wider text-[#090b1a] uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#86efac]"
              title="Add another local player on this computer (Splitscreen Online!)"
              @click="emit('add-local-guest')"
            >
              <UIcon
                name="i-lucide-user-plus"
                class="size-3.5"
              />
              <span>+ Local P{{ localOwnedPlayers.length + 1 }}</span>
            </button>
          </div>

          <div class="space-y-2.5">
            <div
              v-for="(p, idx) in room?.players || []"
              :key="p.id"
              class="border-2 transition duration-150"
              :class="
                isLocalOwned(p)
                  ? 'border-[#ffd60a] bg-[#1a2246] shadow-[4px_4px_0_#04060f]'
                  : 'border-[#232d54] bg-[#0c1024]'
              "
            >
              <div class="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div class="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    class="font-display w-7 text-center text-xl font-black italic"
                    :class="isLocalOwned(p) ? 'text-[#ffd60a]' : 'text-slate-500'"
                  >
                    #{{ idx + 1 }}
                  </span>
                  <img
                    :src="getAvatarFace(p.avatar?.faceId).texture"
                    :alt="p.avatar?.faceId"
                    class="size-12 shrink-0 border-2 object-cover shadow-[2px_2px_0_#04060f]"
                    :style="{ borderColor: getSuitCombo(p.avatar?.suitComboId).suit1 }"
                  >
                  <div class="min-w-0 flex-1">
                    <div
                      v-if="p.id === myPeerId && editingLobbyName"
                      class="flex items-center gap-1.5"
                    >
                      <input
                        :value="playerName"
                        type="text"
                        maxlength="24"
                        placeholder="Your name..."
                        class="font-display w-full max-w-[200px] border-2 border-[#00e5ff] bg-[#090c1c] px-2 py-0.5 text-lg font-black text-white uppercase focus:outline-none"
                        @input="emit('update:playerName', ($event.target as HTMLInputElement).value)"
                        @keydown.enter.prevent="editingLobbyName = false"
                        @blur="editingLobbyName = false"
                      >
                      <button
                        type="button"
                        class="btn-party-chip flex size-8 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                        @mousedown.prevent="emit('roll-name', $event)"
                      >
                        <UIcon
                          name="i-lucide-dices"
                          class="size-4"
                        />
                      </button>
                      <button
                        type="button"
                        class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2 py-1 text-[10px] font-black text-[#090b1a] uppercase"
                        @mousedown.prevent="editingLobbyName = false"
                      >
                        Done
                      </button>
                    </div>

                    <div
                      v-else
                      class="flex flex-wrap items-center gap-1.5"
                    >
                      <span class="truncate font-extrabold text-white">{{ p.name }}</span>
                      <span
                        v-if="p.isBot"
                        class="border border-[#04060f] bg-[#a855f7] px-1.5 py-0.5 font-mono text-[10px] font-black tracking-wider text-white uppercase"
                      >
                        AI Bot
                      </span>
                      <span
                        v-if="p.id === room?.hostId"
                        class="border border-[#04060f] bg-[#ffd60a] px-1.5 py-0.5 text-[10px] font-black tracking-wider text-[#090b1a] uppercase"
                      >
                        Host
                      </span>
                      <span
                        v-if="p.id === myPeerId"
                        class="border border-[#04060f] bg-[#00e5ff] px-1.5 py-0.5 text-[10px] font-black tracking-wider text-[#090b1a] uppercase"
                      >
                        {{ localOwnedPlayers.length > 1 ? 'P1' : 'You' }}
                      </span>
                      <span
                        v-else-if="isLocalOwned(p)"
                        class="border border-[#04060f] bg-[#4ade80] px-1.5 py-0.5 text-[10px] font-black tracking-wider text-[#090b1a] uppercase"
                      >
                        Local P{{ getLocalSlotNumber(p.id) }}
                      </span>
                      <span
                        v-if="isLocalOwned(p) && localOwnedPlayers.length > 1"
                        class="border border-[#2b3663] bg-[#0b0e1f] px-1.5 py-0.5 font-mono text-[9px] font-black text-[#00e5ff] uppercase"
                      >
                        {{ getControlBindingInfo(getPlayerBinding(p.id)).shortLabel }}
                      </span>
                    </div>

                    <div class="mt-0.5 flex items-center gap-2 text-xs text-slate-300">
                      <span class="font-semibold">{{ carNameById(p.kartId) }}</span>
                      <span
                        class="inline-block size-3.5 rounded-full border-2 border-[#04060f]"
                        :style="{
                          background: `linear-gradient(135deg, ${getSuitCombo(p.avatar?.suitComboId).suit1} 50%, ${getSuitCombo(p.avatar?.suitComboId).suit2} 50%)`
                        }"
                      />
                    </div>
                  </div>
                </div>

                <div
                  v-if="p.id === myPeerId"
                  class="flex shrink-0 items-center gap-1.5"
                >
                  <button
                    v-if="localOwnedPlayers.length > 1"
                    type="button"
                    title="Change P1 controls"
                    class="btn-party-chip flex size-8 cursor-pointer items-center justify-center text-[#00e5ff]"
                    @click="editingGuestId = editingGuestId === p.id ? null : p.id"
                  >
                    <UIcon
                      name="i-lucide-gamepad-2"
                      class="size-3.5"
                    />
                  </button>
                  <button
                    type="button"
                    title="Change your driver name"
                    class="btn-party-chip flex size-8 cursor-pointer items-center justify-center text-slate-200 hover:text-[#ffd60a]"
                    @click="editingLobbyName = !editingLobbyName"
                  >
                    <UIcon
                      name="i-lucide-pencil"
                      class="size-3.5"
                    />
                  </button>
                  <button
                    type="button"
                    title="Play voice taunt"
                    class="flex size-8 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
                    @click="emit('taunt', $event)"
                  >
                    <UIcon
                      name="i-lucide-megaphone"
                      class="size-3.5"
                    />
                  </button>
                </div>

                <!-- Controls for Local Splitscreen Guests (P2-P4) -->
                <div
                  v-else-if="isLocalOwned(p)"
                  class="flex shrink-0 items-center gap-1.5"
                >
                  <button
                    type="button"
                    title="Customize local player"
                    class="btn-party-chip flex size-8 cursor-pointer items-center justify-center text-[#ffd60a]"
                    @click="editingGuestId = editingGuestId === p.id ? null : p.id"
                  >
                    <UIcon
                      name="i-lucide-sliders-horizontal"
                      class="size-3.5"
                    />
                  </button>
                  <button
                    type="button"
                    title="Remove local player"
                    class="flex size-8 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f] hover:bg-[#ff4778]"
                    @click="emit('remove-local-guest', p.id)"
                  >
                    <UIcon
                      name="i-lucide-x"
                      class="size-3.5"
                    />
                  </button>
                </div>
              </div>

              <!-- Inline Local Splitscreen Player Config Drawer -->
              <div
                v-if="isLocalOwned(p) && editingGuestId === p.id"
                class="space-y-2.5 border-t-2 border-[#2b3663] bg-[#0c1024] px-3.5 py-3"
              >
                <div
                  v-if="p.id !== myPeerId"
                  class="flex items-center gap-2"
                >
                  <span class="font-mono text-[10px] font-black text-slate-400 uppercase">Name</span>
                  <input
                    :value="p.name"
                    type="text"
                    maxlength="20"
                    class="font-display min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-2.5 py-1 text-base font-black text-white uppercase focus:border-[#ffd60a] focus:outline-none"
                    @input="emit('update-local-guest', { playerId: p.id, playerName: ($event.target as HTMLInputElement).value })"
                  >
                </div>

                <div>
                  <div class="mb-1 flex items-center justify-between font-mono text-[9px] font-black text-slate-400 uppercase">
                    <span>Input Device</span>
                    <span class="text-[#00e5ff]">
                      {{ getControlBindingInfo(getPlayerBinding(p.id)).driveHint }} &bull; Item: {{ getControlBindingInfo(getPlayerBinding(p.id)).itemHint }}
                    </span>
                  </div>
                  <div class="grid grid-cols-3 gap-1 sm:grid-cols-6">
                    <button
                      v-for="opt in LOCAL_CONTROL_BINDINGS"
                      :key="`${p.id}-bind-${opt.id}`"
                      type="button"
                      class="cursor-pointer border px-1.5 py-1 font-mono text-[9px] font-black uppercase transition"
                      :class="
                        getPlayerBinding(p.id) === opt.id
                          ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                          : 'border-[#2b3663] bg-[#131832] text-slate-300 hover:border-[#00e5ff]'
                      "
                      @click="emit('set-local-binding', { playerId: p.id, binding: opt.id })"
                    >
                      {{ opt.shortLabel }}
                    </button>
                  </div>
                </div>

                <template v-if="p.id !== myPeerId">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <button
                      v-for="face in AVATAR_FACES"
                      :key="`${p.id}-f-${face.id}`"
                      type="button"
                      class="size-9 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
                      :class="p.avatar?.faceId === face.id ? 'border-[#ffd60a]' : 'border-[#2b3663] opacity-75 hover:opacity-100'"
                      @click="emit('update-local-guest', { playerId: p.id, avatar: { ...(p.avatar || { faceId: face.id, suitComboId: 'classic-red' }), faceId: face.id } })"
                    >
                      <img
                        :src="face.thumbnail || face.texture"
                        :alt="face.name"
                        class="size-full object-cover"
                      >
                    </button>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap gap-1.5">
                      <button
                        v-for="combo in SUIT_COLOR_COMBOS.slice(0, 8)"
                        :key="`${p.id}-s-${combo.id}`"
                        type="button"
                        class="size-6 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                        :class="p.avatar?.suitComboId === combo.id ? 'ring-2 ring-[#ffd60a]' : 'opacity-80'"
                        @click="emit('update-local-guest', { playerId: p.id, avatar: { ...(p.avatar || { faceId: 'david', suitComboId: combo.id }), suitComboId: combo.id } })"
                      >
                        <span
                          class="block size-full"
                          :style="{ background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)` }"
                        />
                      </button>
                    </div>
                    <div class="flex flex-wrap gap-1">
                      <button
                        v-for="car in availableCars"
                        :key="`${p.id}-c-${car.id}`"
                        type="button"
                        class="cursor-pointer border px-2 py-0.5 text-[10px] font-black uppercase"
                        :class="p.kartId === car.id ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]' : 'border-[#2b3663] bg-[#131832] text-slate-300'"
                        @click="emit('update-local-guest', { playerId: p.id, kartId: car.id })"
                      >
                        {{ car.name }}
                      </button>
                    </div>
                  </div>
                </template>
              </div>
            </div>
          </div>

          <!-- Splitscreen Online Banner (when 2+ players are active on this computer) -->
          <div
            v-if="localOwnedPlayers.length > 1"
            class="mt-3 flex flex-wrap items-center justify-between gap-2 border-2 border-[#4ade80]/70 bg-[#0c1a1e] px-3 py-2 text-xs"
          >
            <span class="font-mono text-[10px] font-black text-[#4ade80] uppercase">
              Splitscreen Online Active &bull; {{ localOwnedPlayers.length }} Players on This PC
            </span>
            <div
              v-if="localOwnedPlayers.length === 2"
              class="flex items-center gap-1"
            >
              <button
                type="button"
                class="cursor-pointer border px-2 py-0.5 font-mono text-[9px] font-black uppercase"
                :class="splitLayout2P === 'horizontal' ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]' : 'border-[#2b3663] text-slate-300'"
                @click="emit('update:splitLayout2P', 'horizontal')"
              >
                Top/Bottom
              </button>
              <button
                type="button"
                class="cursor-pointer border px-2 py-0.5 font-mono text-[9px] font-black uppercase"
                :class="splitLayout2P === 'vertical' ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]' : 'border-[#2b3663] text-slate-300'"
                @click="emit('update:splitLayout2P', 'vertical')"
              >
                Side-by-Side
              </button>
            </div>
          </div>
        </section>

        <section
          data-anim-item
          class="party-card-yellow flex flex-col p-4 md:col-span-5"
        >
          <!-- STEP 1: Modular Game Mode Picker FIRST (filters compatible tracks below!) -->
          <div class="mb-3">
            <div class="mb-1.5 flex items-center justify-between">
              <h2 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
                1. Game Mode
              </h2>
              <span class="font-mono text-[10px] font-extrabold tracking-wider text-[#ffd60a] uppercase">
                {{ isHost ? 'Host Picks' : 'Waiting for Host' }}
              </span>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                v-for="mode in GAME_MODES"
                :key="mode.id"
                type="button"
                data-gp-item
                :disabled="!isHost"
                :title="mode.description"
                class="flex items-center gap-2 border-2 px-2.5 py-2 text-left transition"
                :class="[
                  gameMode === mode.id
                    ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white',
                  !isHost ? 'cursor-default opacity-85' : 'cursor-pointer'
                ]"
                @click="emit('select-game-mode', mode.id)"
              >
                <UIcon
                  :name="mode.icon"
                  class="size-4 shrink-0"
                />
                <div class="min-w-0 leading-tight">
                  <div class="font-display truncate text-base font-black uppercase italic">
                    {{ mode.name }}
                  </div>
                  <div class="truncate font-mono text-[8px] font-bold uppercase opacity-80">
                    {{ mode.shortName }}
                  </div>
                </div>
              </button>
            </div>
            <p class="mt-1.5 font-mono text-[10px] text-slate-400">
              {{ GAME_MODES.find(m => m.id === gameMode)?.subtitle }}
            </p>
          </div>

          <!-- STEP 2: Track Picker (filtered to tracks compatible with selected Game Mode!) -->
          <div class="border-t-2 border-[#232d54] pt-3">
            <div class="mb-2 flex items-center justify-between">
              <h3 class="font-display text-xl font-black tracking-wider text-white uppercase italic">
                2. Track
              </h3>
              <span class="font-mono-num text-[10px] font-extrabold tracking-wider text-[#00e5ff] uppercase">
                {{ compatibleCourses.length }} Compatible
              </span>
            </div>

            <div
              v-if="compatibleCourses.length === 0"
              class="party-subcard border-dashed px-3 py-4 text-center font-mono text-[11px] text-slate-400"
            >
              No tracks are enabled for this mode yet — enable it in the Track Editor!
            </div>

            <div
              v-else
              class="flex-1 space-y-2"
            >
              <button
                v-for="c in compatibleCourses"
                :key="c.id"
                type="button"
                data-gp-item
                :disabled="!isHost"
                class="flex w-full items-center justify-between border-2 px-3.5 py-2.5 text-left transition duration-150"
                :class="[
                  (room?.selectedCourseId || selectedCourseId) === c.id
                    ? 'border-[#04060f] bg-[#00539b] text-white shadow-[4px_4px_0_#ffd60a]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff]',
                  !isHost ? 'cursor-default opacity-85' : 'cursor-pointer hover:-translate-y-0.5'
                ]"
                @click="emit('select-course', c.id, $event)"
              >
                <div>
                  <div class="font-display text-xl leading-tight font-black tracking-wide uppercase italic">
                    {{ c.name }}
                  </div>
                  <div class="font-mono-num text-[11px] font-bold text-[#ffd60a]">
                    {{ gameMode === 'mms_klausur' ? '90s Campus Tag' : `${c.laps} Laps` }}
                  </div>
                </div>
                <UIcon
                  v-if="(room?.selectedCourseId || selectedCourseId) === c.id"
                  name="i-lucide-check-circle-2"
                  class="size-6 text-[#ffd60a]"
                />
              </button>
            </div>
          </div>

          <!-- Engine Class (50cc / 100cc / 200cc) + Mirrored Toggle -->
          <div class="mt-4 border-t-2 border-[#232d54] pt-3">
            <div class="mb-2 flex items-center justify-between">
              <span class="font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
                Engine Class &amp; Mirror
              </span>
              <span class="font-mono text-[10px] font-bold text-slate-400">
                {{ mirrored ? 'Mirrored Track' : 'Normal Track' }}
              </span>
            </div>
            <div class="grid grid-cols-4 gap-1.5">
              <button
                v-for="cls in RACE_SPEED_CLASSES"
                :key="cls.id"
                type="button"
                data-gp-item
                :disabled="!isHost"
                class="flex flex-col items-center justify-center border-2 px-2 py-1.5 transition"
                :class="[
                  speedClass === cls.id
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white',
                  !isHost ? 'cursor-default opacity-85' : 'cursor-pointer'
                ]"
                @click="emit('select-speed-class', cls.id)"
              >
                <span class="font-display text-base leading-none font-black uppercase italic">
                  {{ cls.label }}
                </span>
                <span class="mt-0.5 font-mono text-[8px] font-extrabold uppercase opacity-80">
                  {{ cls.subtitle }}
                </span>
              </button>

              <button
                type="button"
                data-gp-item
                :disabled="!isHost"
                class="flex flex-col items-center justify-center border-2 px-2 py-1.5 transition"
                :class="[
                  mirrored
                    ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#ff2e63]',
                  !isHost ? 'cursor-default opacity-85' : 'cursor-pointer'
                ]"
                @click="emit('toggle-mirrored')"
              >
                <span class="font-display text-base leading-none font-black uppercase italic">
                  MIRROR
                </span>
                <span class="mt-0.5 font-mono text-[8px] font-extrabold uppercase opacity-85">
                  {{ mirrored ? 'ON' : 'OFF' }}
                </span>
              </button>
            </div>
          </div>

          <!-- AI Bot Racers Stepper + Modular Chaos Rules -->
          <div class="mt-3 border-t-2 border-[#232d54] pt-3">
            <div class="mb-2 flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <UIcon
                  name="i-lucide-bot"
                  class="size-4 text-[#a855f7]"
                />
                <span class="font-mono text-[10px] font-extrabold tracking-widest text-[#a855f7] uppercase">
                  Campus AI Bots
                </span>
              </div>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  :disabled="!isHost || botCount <= 0"
                  class="flex size-6 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#0c1024] font-mono text-xs font-black text-white hover:border-[#ffd60a] disabled:cursor-not-allowed disabled:opacity-40"
                  @click="emit('update:botCount', Math.max(0, botCount - 1))"
                >
                  -
                </button>
                <span class="font-mono-num min-w-14 border border-[#04060f] bg-[#161d3d] px-2 py-0.5 text-center text-[10px] font-black text-white uppercase">
                  {{ botCount }} {{ botCount === 1 ? 'Bot' : 'Bots' }}
                </span>
                <button
                  type="button"
                  :disabled="!isHost || botCount >= 5"
                  class="flex size-6 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#0c1024] font-mono text-xs font-black text-white hover:border-[#ffd60a] disabled:cursor-not-allowed disabled:opacity-40"
                  @click="emit('update:botCount', Math.min(5, botCount + 1))"
                >
                  +
                </button>
              </div>
            </div>

            <div class="mb-1.5 flex items-center justify-between">
              <span class="font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
                Chaos Rules
              </span>
              <span class="font-mono text-[9px] text-slate-400">
                {{ chaosRules.length === 0 ? 'Standard Rules' : `${chaosRules.length} active` }}
              </span>
            </div>
            <div class="grid grid-cols-2 gap-1 sm:grid-cols-3">
              <button
                v-for="rule in CHAOS_RULES"
                :key="rule.id"
                type="button"
                data-gp-item
                :disabled="!isHost"
                :title="rule.description"
                class="flex items-center gap-1.5 border px-2 py-1 text-left font-mono text-[9px] font-black uppercase transition"
                :class="[
                  chaosRules.includes(rule.id)
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff]',
                  !isHost ? 'cursor-default opacity-85' : 'cursor-pointer'
                ]"
                @click="emit('toggle-chaos-rule', rule.id)"
              >
                <UIcon
                  :name="rule.icon"
                  class="size-3 shrink-0"
                />
                <span class="truncate">{{ rule.shortName }}</span>
              </button>
            </div>
          </div>

          <!-- Solo Ghost Racer Selector (shown when playing solo Grand Prix) -->
          <div
            v-if="(room?.players.length || 1) === 1 && gameMode === 'grand_prix'"
            class="mt-3 border-t-2 border-[#232d54] pt-3"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <UIcon
                  name="i-lucide-ghost"
                  class="size-4 text-[#00e5ff]"
                />
                <span class="font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
                  Solo Ghost Racer
                </span>
              </div>
              <button
                type="button"
                class="cursor-pointer border-2 px-2.5 py-0.5 font-mono text-[10px] font-black uppercase transition"
                :class="
                  ghostEnabled
                    ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-400'
                "
                @click="emit('toggle-ghost')"
              >
                {{ ghostEnabled ? 'Ghost ON' : 'Ghost OFF' }}
              </button>
            </div>

            <div
              v-if="ghostEnabled && ghostSummaries.length > 0"
              class="mt-2 space-y-1"
            >
              <button
                v-for="(g, gIdx) in ghostSummaries.slice(0, 3)"
                :key="g.id"
                type="button"
                class="flex w-full cursor-pointer items-center justify-between border px-2.5 py-1.5 text-left text-xs transition"
                :class="
                  (selectedGhostId || ghostSummaries[0]?.id) === g.id
                    ? 'border-[#00e5ff] bg-[#162145] text-white'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-slate-400'
                "
                @click="emit('select-ghost', g.id)"
              >
                <span class="flex items-center gap-2 truncate font-bold">
                  <span class="font-mono text-[10px] font-black text-[#ffd60a]">#{{ gIdx + 1 }}</span>
                  <img
                    :src="getAvatarFace(g.avatar.faceId).texture"
                    :alt="g.playerName"
                    class="size-5 border border-[#04060f] object-cover"
                  >
                  <span class="truncate">{{ g.playerName }}</span>
                </span>
                <span class="font-mono-num shrink-0 font-black text-[#00e5ff]">
                  {{ formatRaceTime(g.timeMs) }}
                </span>
              </button>
            </div>
            <p
              v-else-if="ghostEnabled"
              class="mt-1.5 font-mono text-[10px] text-slate-400"
            >
              No ghost saved yet for {{ speedClass }}{{ mirrored ? ' Mirror' : '' }} — finish a run to set the #1 Ghost!
            </p>
          </div>

          <div class="mt-4">
              <button
                v-if="isHost"
                type="button"
                data-gp-item
                data-gp-default="true"
                :disabled="compatibleCourses.length === 0"
                class="btn-arcade-cta font-display flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-3 text-3xl font-black tracking-wider uppercase italic disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('start-race')"
              >
                <span
                  v-if="isGamepadConnected"
                  class="gp-glyph gp-bumper"
                >START</span>
                <span>{{ gameMode === 'mms_klausur' ? 'Start MMS-Klausur!' : 'Start Race!' }}</span>
              </button>

            <div
              v-else
              class="party-subcard border-dashed px-4 py-3 text-center font-mono text-xs font-extrabold tracking-wide text-[#00e5ff] uppercase"
            >
              Waiting for host to launch race...
            </div>
          </div>
        </section>
      </div>

      <!-- Party Chat + Compact Global Standings -->
      <div class="grid gap-5 md:grid-cols-12">
        <div
          data-anim-item
          class="md:col-span-5"
        >
          <LobbyChatPanel
            :messages="chatMessages"
            :my-peer-id="myPeerId"
            @send="emit('send-chat', $event)"
          />
        </div>

        <div class="md:col-span-7">
          <LeaderboardPanel
            compact
            :leaderboard="leaderboard"
            :leaderboard-tab="leaderboardTab"
            :course-filter="leaderboardCourseFilter"
            :available-courses="availableCourses"
            :course-name-by-id="courseNameById"
            :is-gamepad-connected="isGamepadConnected"
            @update:leaderboard-tab="emit('update:leaderboardTab', $event)"
            @update:course-filter="emit('update:leaderboardCourseFilter', $event)"
            @refresh="emit('refresh-leaderboard')"
          />
        </div>
      </div>
    </main>

    <footer
      v-if="isGamepadConnected"
      class="border-t-2 border-[#2b3663] bg-[#0e1228] px-5 py-2 text-xs text-slate-300"
    >
      <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-4">
        <span class="inline-flex items-center gap-1.5">
          <span class="gp-glyph gp-face gp-a">A</span> Select
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="gp-glyph gp-face gp-y">Y</span>
          {{ showCustomizer ? 'Close Garage' : 'Garage' }}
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
</template>
