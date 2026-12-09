<script setup lang="ts">
import { ref, computed, watch, nextTick, onUnmounted } from 'vue'
import { TresCanvas } from '@tresjs/core'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import AchievementsButton from '~/components/Achievements/AchievementsButton.client.vue'
import KartPreview from '~/components/Kart/KartPreview.client.vue'
import LeaderboardPanel from '~/components/Menu/LeaderboardPanel.client.vue'
import LobbyChatPanel from '~/components/Lobby/LobbyChatPanel.client.vue'
import LobbyArena3D from '~/components/Lobby/LobbyArena3D.client.vue'
import { LOCAL_CONTROL_BINDINGS, getControlBindingInfo } from '~/composables/useCarControls'
import type { ControlBinding } from '~/composables/useCarControls'
import { animateTabSweep } from '~/utils/uiMotion'
import {
  AVATAR_FACES,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type { CarData } from '~/types/car'
import { formatMmsHoldTime, formatRaceTime, getLastRoundBadge, lastRoundBadgeClass, ordinal } from '~/types/race'
import type { LeaderboardResponse, LobbyChatMessage, LobbyTauntPayload, RaceResults, RoomPlayerInfo, RoomSnapshot } from '~/types/race'
import { RACE_SPEED_CLASSES, formatLobbyPopupMessage } from '~/types/items'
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
  carsById: Record<string, CarData>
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
  incomingTaunt?: LobbyTauntPayload | null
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
  'remove-bot': [botId: string]
  'set-lobby-setup': [open: boolean]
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

const lobbyDrawerRef = ref<HTMLElement | null>(null)
const editingLobbyName = ref(false)
const editingGuestId = ref<string | null>(null)
const showChaosRules = ref(false)
const highlightedPlayerId = ref<string | null>(null)
const partyPulseAt = ref(0)

// Fun animated host-activity popups (all texts editable in `app/data/raceText.json -> lobbyPopups`!)
interface LobbyPopupToast {
  id: string
  badge: string
  text: string
  icon: string
  accent: 'yellow' | 'cyan' | 'magenta' | 'violet' | 'green'
}

const lobbyPopups = ref<LobbyPopupToast[]>([])
const popupTimers: number[] = []

function pushLobbyPopup(toast: Omit<LobbyPopupToast, 'id'>) {
  const id = `lpop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
  lobbyPopups.value = [...lobbyPopups.value.slice(-1), { ...toast, id }]
  partyPulseAt.value = performance.now()
  const t = window.setTimeout(() => {
    lobbyPopups.value = lobbyPopups.value.filter(p => p.id !== id)
  }, 4200)
  popupTimers.push(t)
}

onUnmounted(() => {
  for (const t of popupTimers) window.clearTimeout(t)
  popupTimers.length = 0
})

const isMmsMode = computed(() => props.gameMode === 'mms_klausur')
const activeModeDef = computed(() => GAME_MODES.find(m => m.id === props.gameMode) ?? GAME_MODES[0]!)
const isSetupOpen = computed(() => Boolean(props.room?.setupOpen))
const isBackgroundBlurred = computed(() => isSetupOpen.value || props.showCustomizer)

const hostPlayer = computed<RoomPlayerInfo | null>(() => {
  if (!props.room) return null
  return props.room.players.find(p => p.id === props.room?.hostId) ?? null
})
const hostName = computed(() => hostPlayer.value?.name || 'Host')

const myPlayerInfo = computed<RoomPlayerInfo | null>(() => {
  if (!props.room || !props.myPeerId) return null
  return props.room.players.find(p => p.id === props.myPeerId) ?? null
})
const amIWatcher = computed(() => myPlayerInfo.value?.status === 'waiting')

const activeSquadPlayers = computed<RoomPlayerInfo[]>(() =>
  (props.room?.players ?? []).filter(p => p.status !== 'waiting')
)
const watcherPlayers = computed<RoomPlayerInfo[]>(() =>
  (props.room?.players ?? []).filter(p => p.status === 'waiting')
)

const localOwnedPlayers = computed<RoomPlayerInfo[]>(() => {
  if (!props.room || !props.myPeerId) return []
  return props.room.players.filter(p => !p.isBot && (p.ownerPeerId || p.id) === props.myPeerId)
})

const compatibleCourses = computed(() =>
  props.availableCourses.filter(c => isCourseCompatibleWithMode(c, props.gameMode))
)

/** Reigning winner in the lobby (last match winner if present, otherwise #1 leaderboard player in room). */
const reigningWinnerId = computed<string | null>(() => {
  const players = props.room?.players ?? []
  const lastWinnerId = props.room?.lastResults?.entries?.[0]?.playerId
  if (lastWinnerId && players.some(p => p.id === lastWinnerId)) {
    return lastWinnerId
  }
  const topOverall = props.leaderboard?.overall?.[0]
  if (topOverall && topOverall.wins > 0) {
    const match = players.find(p => p.name.toLowerCase() === topOverall.username.toLowerCase())
    if (match) return match.id
  }
  return null
})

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

function pingPlayerInArena(playerId: string) {
  highlightedPlayerId.value = null
  void nextTick(() => {
    highlightedPlayerId.value = playerId
  })
}

function handleSelfTaunt(ev: MouseEvent) {
  if (props.myPeerId) pingPlayerInArena(props.myPeerId)
  emit('taunt', ev)
}

// Watch host changes -> trigger fun editable popups (for everyone, especially exciting for non-hosts!)
watch(
  () => props.room?.setupOpen,
  (open, prev) => {
    if (prev === undefined || open === prev) return
    const text = formatLobbyPopupMessage(open ? 'setupStarted' : 'setupCancelled', {
      host: hostName.value
    })
    if (text) {
      pushLobbyPopup({
        badge: open ? 'SETUP ROUND' : 'LOBBY OPEN',
        text,
        icon: open ? 'i-lucide-sliders-horizontal' : 'i-lucide-door-open',
        accent: open ? 'yellow' : 'cyan'
      })
    }
  }
)

const MODE_POPUP_KEY: Record<GameModeId, 'modeGrandPrix' | 'modeMmsKlausur' | 'modeWorkday' | 'modeSecurity' | 'modeHiwi' | 'modeEcts' | 'modeSumo'> = {
  grand_prix: 'modeGrandPrix',
  mms_klausur: 'modeMmsKlausur',
  workday_begins: 'modeWorkday',
  achtung_security: 'modeSecurity',
  hiwi_delivery: 'modeHiwi',
  ects_jagd: 'modeEcts',
  le_sumo: 'modeSumo'
}

watch(
  () => props.gameMode,
  (mode, prev) => {
    if (!prev || mode === prev) return
    const def = GAME_MODES.find(m => m.id === mode) ?? GAME_MODES[0]!
    const text = formatLobbyPopupMessage(MODE_POPUP_KEY[mode], { host: hostName.value })
    if (text) {
      pushLobbyPopup({
        badge: `${def.shortName}!`,
        text,
        icon: def.icon,
        accent: mode === 'mms_klausur' ? 'magenta' : mode === 'le_sumo' ? 'green' : mode === 'grand_prix' || mode === 'ects_jagd' ? 'yellow' : 'cyan'
      })
    }
  }
)

watch(
  () => props.room?.selectedCourseId,
  (courseId, prev) => {
    if (!prev || !courseId || courseId === prev) return
    const text = formatLobbyPopupMessage('trackChanged', {
      host: hostName.value,
      track: props.courseNameById(courseId)
    })
    if (text) {
      pushLobbyPopup({
        badge: 'TRACK',
        text,
        icon: 'i-lucide-map-pin',
        accent: 'cyan'
      })
    }
  }
)

watch(
  () => props.speedClass,
  (cls, prev) => {
    if (!prev || cls === prev) return
    const key = cls === '200cc' ? 'speed200cc' : cls === '50cc' ? 'speed50cc' : 'speed100cc'
    const text = formatLobbyPopupMessage(key, { host: hostName.value, speed: cls })
    if (text) {
      pushLobbyPopup({
        badge: cls.toUpperCase(),
        text,
        icon: 'i-lucide-gauge',
        accent: cls === '200cc' ? 'magenta' : cls === '50cc' ? 'green' : 'yellow'
      })
    }
  }
)

watch(
  () => props.mirrored,
  (mir, prev) => {
    if (prev === undefined || mir === prev) return
    const text = formatLobbyPopupMessage(mir ? 'mirrorOn' : 'mirrorOff', {
      host: hostName.value
    })
    if (text) {
      pushLobbyPopup({
        badge: mir ? 'MIRROR ON' : 'MIRROR OFF',
        text,
        icon: 'i-lucide-flip-horizontal-2',
        accent: mir ? 'magenta' : 'cyan'
      })
    }
  }
)

watch(
  () => [...props.chaosRules],
  (next, prev) => {
    if (!prev) return
    const prevSet = new Set(prev)
    const nextSet = new Set(next)
    const added = next.find(r => !prevSet.has(r))
    const removed = prev.find(r => !nextSet.has(r))
    if (added) {
      const ruleDef = CHAOS_RULES.find(r => r.id === added)
      const text = formatLobbyPopupMessage('chaosAdded', {
        host: hostName.value,
        rule: ruleDef?.name || added
      })
      if (text) {
        pushLobbyPopup({
          badge: 'CHAOS RULE',
          text,
          icon: ruleDef?.icon || 'i-lucide-sparkles',
          accent: 'violet'
        })
      }
    } else if (removed) {
      const ruleDef = CHAOS_RULES.find(r => r.id === removed)
      const text = formatLobbyPopupMessage('chaosRemoved', {
        host: hostName.value,
        rule: ruleDef?.name || removed
      })
      if (text) {
        pushLobbyPopup({
          badge: 'CHAOS OFF',
          text,
          icon: 'i-lucide-sparkles',
          accent: 'cyan'
        })
      }
    }
  }
)

watch(
  () => props.showCustomizer,
  (open) => {
    if (open) {
      void nextTick(() => animateTabSweep(lobbyDrawerRef.value, 1, 300))
    }
  }
)

function rankAccentClass(rank: number): string {
  if (rank === 1) return 'bg-[#ffd60a] text-[#090b1a] border border-[#04060f]'
  if (rank === 2) return 'bg-[#00e5ff] text-[#090b1a] border border-[#04060f]'
  if (rank === 3) return 'bg-[#ff2e63] text-white border border-[#04060f]'
  return 'bg-[#1a2244] text-slate-200 border border-[#2b3663]'
}

function popupAccentClass(accent: LobbyPopupToast['accent']): string {
  if (accent === 'magenta') return 'border-[#ff2e63] bg-[#240a1a]/95 text-white'
  if (accent === 'yellow') return 'border-[#ffd60a] bg-[#1a1608]/95 text-white'
  if (accent === 'violet') return 'border-[#a855f7] bg-[#1c0f2e]/95 text-white'
  if (accent === 'green') return 'border-[#4ade80] bg-[#0a1f14]/95 text-white'
  return 'border-[#00e5ff] bg-[#0c162b]/95 text-white'
}

function popupBadgeClass(accent: LobbyPopupToast['accent']): string {
  if (accent === 'magenta') return 'bg-[#ff2e63] text-white'
  if (accent === 'yellow') return 'bg-[#ffd60a] text-[#090b1a]'
  if (accent === 'violet') return 'bg-[#a855f7] text-white'
  if (accent === 'green') return 'bg-[#4ade80] text-[#090b1a]'
  return 'bg-[#00e5ff] text-[#090b1a]'
}
</script>

<template>
  <div class="relative flex h-screen w-full flex-col overflow-hidden bg-[#0b0e1f]">
    <!-- TOP HEADER BAR -->
    <header
      class="relative z-50 shrink-0 border-b-2 bg-[#0e1228]/96 backdrop-blur-sm transition-colors duration-300"
      :class="isMmsMode ? 'border-[#ff2e63]/85' : 'border-[#2b3663]'"
    >
      <div
        class="h-1.5 w-full transition-all duration-300"
        :class="isMmsMode ? 'mms-hazard-bar' : 'party-rainbow-bar'"
      />
      <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
        <div class="flex flex-wrap items-center gap-2.5">
          <span
            class="-skew-x-10 border-2 border-[#04060f] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-widest uppercase shadow-[3px_3px_0_#04060f] transition-colors"
            :class="isMmsMode ? 'bg-[#ff2e63] text-white' : 'bg-[#00e5ff] text-[#090b1a]'"
          >
            <span class="inline-flex skew-x-10 items-center gap-1">
              <UIcon
                :name="activeModeDef.icon"
                class="size-3"
              />
              {{ activeModeDef.shortName }}
            </span>
          </span>
          <h1 class="font-display text-2xl leading-none font-black tracking-wide text-white uppercase italic drop-shadow-[3px_3px_0_#04060f] sm:text-3xl">
            {{ sessionName }}
          </h1>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- Last Match Results Popover (keeps full-screen 3D Lobby unobstructed!) -->
          <ClientOnly>
            <UPopover
              v-if="room?.lastResults"
              :content="{ align: 'end', sideOffset: 8 }"
              :ui="{
                content: 'z-[80] w-[min(94vw,560px)] border-2 border-[#ffd60a] bg-[#0e1228] p-0 shadow-[6px_6px_0_#04060f]'
              }"
            >
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#161d3d] px-2.5 py-1.5 font-mono text-[11px] font-black tracking-wider text-[#ffd60a] uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:border-[#ffd60a]"
                title="View Last Round Results & Replay Podium"
              >
                <UIcon
                  name="i-lucide-flag"
                  class="size-3.5"
                />
                <span class="hidden sm:inline">Last Round</span>
              </button>

              <template #content>
                <div class="overflow-hidden">
                  <div class="flex items-center justify-between border-b-2 border-[#04060f] bg-[#ffd60a] px-3.5 py-2 text-[#090b1a]">
                    <div class="flex items-center gap-2">
                      <span class="checkered-bar inline-block h-3.5 w-3.5 border border-[#04060f]" />
                      <h3 class="font-display text-lg font-black tracking-wider uppercase italic">
                        {{ room.lastResults.gameMode === 'mms_klausur' ? 'MMS-Klausur' : 'Results' }} &mdash; {{ room.lastResults.courseName }}
                      </h3>
                    </div>
                    <button
                      type="button"
                      class="inline-flex cursor-pointer items-center gap-1 border-2 border-[#04060f] bg-[#ff2e63] px-2 py-0.5 font-mono text-[10px] font-black text-white uppercase shadow-[2px_2px_0_#04060f]"
                      @click="emit('replay-podium', room.lastResults)"
                    >
                      <UIcon
                        name="i-lucide-trophy"
                        class="size-3"
                      />
                      <span>Podium</span>
                    </button>
                  </div>
                  <div class="max-h-72 overflow-y-auto px-3 py-2">
                    <table class="w-full text-left text-xs">
                      <thead class="border-b border-[#2b3663] font-mono text-[9px] font-extrabold text-[#00e5ff] uppercase">
                        <tr>
                          <th class="py-1.5 pr-2">Pos</th>
                          <th class="py-1.5 pr-2">Driver</th>
                          <th class="py-1.5 pr-2">{{ room.lastResults.gameMode === 'mms_klausur' ? 'Gehalten' : 'Time' }}</th>
                          <th class="py-1.5">{{ room.lastResults.gameMode === 'mms_klausur' ? 'Note' : 'Pts' }}</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-[#232d54]">
                        <tr
                          v-for="entry in room.lastResults.entries"
                          :key="entry.playerId"
                          :class="entry.playerId === myPeerId ? 'bg-[#ffd60a]/12' : ''"
                        >
                          <td class="py-1.5 pr-2">
                            <span
                              class="font-display inline-flex w-7 justify-center py-0.2 text-xs font-black"
                              :class="rankAccentClass(entry.position)"
                            >
                              {{ ordinal(entry.position) }}
                            </span>
                          </td>
                          <td class="py-1.5 pr-2 font-bold text-white">
                            <div class="flex items-center gap-1.5">
                              <img
                                :src="getAvatarFace(entry.avatar.faceId).texture"
                                :alt="entry.name"
                                class="size-5 border object-cover"
                                :style="{ borderColor: getSuitCombo(entry.avatar.suitComboId).suit1 }"
                              >
                              <span class="truncate">{{ entry.name }}</span>
                            </div>
                          </td>
                          <td class="font-mono-num py-1.5 pr-2 font-bold text-slate-200">
                            {{
                              entry.scoreLabel
                                ? entry.scoreLabel
                                : room.lastResults.gameMode === 'mms_klausur'
                                  ? formatMmsHoldTime(entry.mmsHoldMs ?? entry.timeMs)
                                  : entry.finished
                                    ? formatRaceTime(entry.timeMs)
                                    : 'DNF'
                            }}
                          </td>
                          <td class="font-mono-num py-1.5 font-black text-[#ffd60a]">
                            {{
                              room.lastResults.gameMode === 'mms_klausur'
                                ? (entry.grade || '4,0')
                                : `+${entry.points}`
                            }}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </template>
            </UPopover>

            <!-- Overall Best / Records Popover -->
            <UPopover
              :content="{ align: 'end', sideOffset: 8 }"
              :ui="{
                content: 'z-[80] w-[min(92vw,540px)] border-2 border-[#ffd60a] bg-[#0e1228] p-2 shadow-[6px_6px_0_#04060f]'
              }"
            >
              <button
                type="button"
                data-gp-item
                class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ffd60a] px-3 py-1.5 text-xs font-black tracking-wider text-[#090b1a] uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ffe347]"
                title="View Overall Best & Track Records"
              >
                <UIcon
                  name="i-lucide-trophy"
                  class="size-3.5"
                />
                <span>Records</span>
              </button>

              <template #content>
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
              </template>
            </UPopover>

            <AchievementsButton />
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

    <!-- FULLSCREEN 3D LOBBY STAGE + FLOATING SPATIAL OVERLAYS -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <!-- 1. FULLSCREEN 3D LE BUILDING LOBBY BACKGROUND (blurs smoothly when Setup Round / Garage opens!) -->
      <div class="absolute inset-0 z-0">
        <LobbyArena3D
          fullscreen
          :blurred="isBackgroundBlurred"
          :players="activeSquadPlayers"
          :cars-by-id="carsById"
          :my-peer-id="myPeerId"
          :host-id="room?.hostId ?? null"
          :winner-player-id="reigningWinnerId"
          :last-results="room?.lastResults ?? null"
          :incoming-taunt="incomingTaunt ?? null"
          :game-mode="gameMode"
          :big-head="chaosRules.includes('big_head')"
          :chat-messages="chatMessages"
          :highlighted-player-id="highlightedPlayerId"
          :party-pulse-at="partyPulseAt"
        />
      </div>

      <!-- 2. LIVE EDITABLE HOST-CHANGE POPUP TOASTS (Top Center) -->
      <div class="pointer-events-none absolute top-3 left-1/2 z-40 flex w-[min(92vw,480px)] -translate-x-1/2 flex-col items-center gap-2 lg:left-[calc(50%-180px)]">
        <TransitionGroup name="lobby-toast">
          <div
            v-for="toast in lobbyPopups"
            :key="toast.id"
            class="flex items-center gap-2.5 border-2 px-3.5 py-2 shadow-[5px_5px_0_#04060f]"
            :class="popupAccentClass(toast.accent)"
          >
            <span
              class="inline-flex shrink-0 items-center gap-1 border border-[#04060f] px-2 py-0.5 font-mono text-[9px] font-black tracking-wider uppercase"
              :class="popupBadgeClass(toast.accent)"
            >
              <UIcon
                :name="toast.icon"
                class="size-3"
              />
              {{ toast.badge }}
            </span>
            <span class="text-xs leading-snug font-extrabold">
              {{ toast.text }}
            </span>
          </div>
        </TransitionGroup>
      </div>

      <!-- 3. CENTER OVERLAY: GARAGE DRAWER OR SETUP ROUND SCREEN (Host) OR HOST-COOKING CARD (Non-Host) -->
      <div
        v-if="showCustomizer || isSetupOpen"
        class="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-3 lg:pr-[376px] lg:pl-[376px]"
      >
        <!-- 3A. FLOATING GARAGE OVERLAY -->
        <section
          v-if="showCustomizer"
          ref="lobbyDrawerRef"
          class="party-card-magenta pointer-events-auto grid max-h-[calc(100%-16px)] w-full max-w-2xl gap-4 overflow-y-auto p-4 md:grid-cols-12"
        >
          <div class="flex items-center justify-between md:col-span-12">
            <h2 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
              Driver Garage
            </h2>
            <button
              type="button"
              class="flex size-8 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f]"
              @click="emit('update:showCustomizer', false)"
            >
              <UIcon
                name="i-lucide-x"
                class="size-4"
              />
            </button>
          </div>

          <div class="h-52 overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f] md:col-span-5">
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

          <div class="space-y-3.5 md:col-span-7">
            <div class="flex items-stretch gap-1.5">
              <input
                :value="playerName"
                type="text"
                maxlength="24"
                placeholder="Driver Name"
                class="font-display min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-1.5 text-lg font-black tracking-wide text-white uppercase focus:border-[#ffd60a] focus:outline-none"
                @input="emit('update:playerName', ($event.target as HTMLInputElement).value)"
              >
              <button
                type="button"
                title="Roll random funny name"
                class="btn-party-chip flex size-10 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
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
                class="cursor-pointer border-2 px-3 py-1.5 text-xs font-extrabold transition"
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

            <div class="flex flex-wrap items-center gap-2">
              <button
                v-for="face in AVATAR_FACES"
                :key="face.id"
                type="button"
                data-gp-item
                :aria-label="face.name"
                class="roster-tile size-12 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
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

            <div class="flex flex-wrap gap-2">
              <button
                v-for="combo in SUIT_COLOR_COMBOS"
                :key="combo.id"
                type="button"
                data-gp-item
                :aria-label="combo.name"
                class="suit-chip size-7 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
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

        <!-- 3B. HOST SETUP ROUND MODAL (Exact Mockup Center Card!) -->
        <section
          v-else-if="isSetupOpen && isHost"
          class="setup-card-pop pointer-events-auto flex max-h-[calc(100%-16px)] w-full max-w-lg flex-col overflow-y-auto p-4 transition-colors duration-300"
          :class="isMmsMode ? 'party-card-magenta' : 'party-card-yellow'"
        >
          <!-- Setup Top Header + Unlock Lobby Button -->
          <div class="mb-3 flex items-center justify-between gap-2 border-b-2 border-[#232d54] pb-2.5">
            <div class="flex items-center gap-2">
              <span
                class="border border-[#04060f] px-2 py-0.5 font-mono text-[9px] font-black tracking-wider uppercase"
                :class="isMmsMode ? 'bg-[#ff2e63] text-white' : 'bg-[#ffd60a] text-[#090b1a]'"
              >
                SQUAD LOCKED
              </span>
              <span class="font-mono text-[10px] font-bold text-slate-400">
                Late joiners enter as Watchers
              </span>
            </div>
            <button
              type="button"
              class="btn-party-chip inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 font-mono text-[10px] font-black text-slate-200 uppercase hover:border-[#00e5ff] hover:text-[#00e5ff]"
              @click="emit('set-lobby-setup', false)"
            >
              <UIcon
                name="i-lucide-arrow-left"
                class="size-3"
              />
              <span>Back</span>
            </button>
          </div>

          <!-- 1. EPIC GAME MODE SWITCHER -->
          <div class="mb-3.5">
            <div class="mb-2 flex items-center justify-between">
              <h2 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
                1. Game Mode
              </h2>
              <span
                class="font-mono text-[10px] font-extrabold tracking-wider uppercase"
                :class="isMmsMode ? 'text-[#ff2e63]' : 'text-[#ffd60a]'"
              >
                Host Picks
              </span>
            </div>

            <div class="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
              <button
                v-for="mode in GAME_MODES"
                :key="mode.id"
                type="button"
                data-gp-item
                :title="mode.description"
                class="group relative flex cursor-pointer flex-col justify-between overflow-hidden border-2 p-2.5 text-left transition duration-200"
                :class="
                  gameMode === mode.id
                    ? mode.id === 'mms_klausur'
                      ? 'mode-card-active-mms -translate-y-0.5 border-[#04060f] text-white shadow-[4px_4px_0_#ffd60a]'
                      : 'mode-card-active-gp -translate-y-0.5 border-[#04060f] text-[#090b1a] shadow-[4px_4px_0_#00e5ff]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:-translate-y-0.5 hover:border-white hover:text-white'
                "
                @click="emit('select-game-mode', mode.id)"
              >
                <div class="flex items-start justify-between gap-2">
                  <div
                    class="flex size-7 shrink-0 -skew-x-10 items-center justify-center border-2 border-[#04060f] shadow-[2px_2px_0_#04060f] transition-transform duration-200 group-hover:scale-110"
                    :class="
                      gameMode === mode.id
                        ? mode.id === 'mms_klausur'
                          ? 'bg-[#ffd60a] text-[#090b1a]'
                          : 'bg-[#090b1a] text-[#ffd60a]'
                        : 'bg-[#161d3d] text-slate-200'
                    "
                  >
                    <UIcon
                      :name="mode.icon"
                      class="size-3.5 skew-x-10"
                    />
                  </div>
                  <span
                    class="border border-[#04060f] px-1.5 py-0.5 font-mono text-[8px] font-black tracking-wider uppercase"
                    :class="gameMode === mode.id ? 'bg-[#090b1a]/85 text-[#ffd60a]' : 'bg-[#161d3d] text-slate-400'"
                  >
                    {{ mode.usesLaps ? 'LAP RACE' : mode.isArenaMinigame ? 'MINIGAME' : '90s TAG' }}
                  </span>
                </div>

                <div class="mt-1.5 leading-tight">
                  <div class="font-display text-lg font-black tracking-wide uppercase italic">
                    {{ mode.name }}
                  </div>
                  <div
                    class="mt-0.5 line-clamp-1 font-mono text-[9px] font-bold"
                    :class="gameMode === mode.id ? 'opacity-90' : 'text-slate-400'"
                  >
                    {{ mode.subtitle }}
                  </div>
                </div>
              </button>
            </div>

            <div
              class="mt-2 border-l-4 bg-[#0b0e1f]/90 px-3 py-1.5 text-[11px] leading-snug font-semibold text-slate-200"
              :style="{ borderColor: activeModeDef.accent }"
            >
              {{ activeModeDef.description }}
            </div>
          </div>

          <!-- 2. COMPATIBLE TRACKS -->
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
              class="party-subcard border-dashed px-3 py-3 text-center font-mono text-[11px] text-slate-400"
            >
              No tracks are enabled for this mode yet — enable it in the Track Editor!
            </div>

            <div
              v-else
              class="space-y-2"
            >
              <button
                v-for="c in compatibleCourses"
                :key="c.id"
                type="button"
                data-gp-item
                class="flex w-full cursor-pointer items-center justify-between border-2 px-3.5 py-2 text-left transition duration-150 hover:-translate-y-0.5"
                :class="
                  (room?.selectedCourseId || selectedCourseId) === c.id
                    ? 'border-[#04060f] bg-[#00539b] text-white shadow-[4px_4px_0_#ffd60a]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff]'
                "
                @click="emit('select-course', c.id, $event)"
              >
                <div>
                  <div class="font-display text-xl leading-tight font-black tracking-wide uppercase italic">
                    {{ c.name }}
                  </div>
                  <div class="font-mono-num text-[11px] font-bold text-[#ffd60a]">
                    {{ isMmsMode ? '90s Campus Tag' : `${c.laps} Laps` }}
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

          <!-- 3. ENGINE CLASS & MIRROR -->
          <div class="mt-3.5 border-t-2 border-[#232d54] pt-3">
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
                class="flex cursor-pointer flex-col items-center justify-center border-2 px-2 py-1.5 transition"
                :class="
                  speedClass === cls.id
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white'
                "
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
                class="flex cursor-pointer flex-col items-center justify-center border-2 px-2 py-1.5 transition"
                :class="
                  mirrored
                    ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#ff2e63]'
                "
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

          <!-- 4. COLLAPSIBLE CHAOS RULES -->
          <div class="mt-3 border-t-2 border-[#232d54] pt-3">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center justify-between border-2 border-[#232d54] bg-[#0c1024] px-3 py-2 text-left transition hover:border-[#00e5ff]"
              @click="showChaosRules = !showChaosRules"
            >
              <div class="flex items-center gap-2">
                <UIcon
                  name="i-lucide-sparkles"
                  class="size-4 text-[#ffd60a]"
                />
                <span class="font-mono text-[11px] font-black tracking-widest text-white uppercase">
                  Chaos Rules
                </span>
                <span
                  class="border border-[#04060f] px-1.5 py-0.2 font-mono text-[9px] font-black uppercase"
                  :class="chaosRules.length > 0 ? 'bg-[#ffd60a] text-[#090b1a]' : 'bg-[#1a2244] text-slate-400'"
                >
                  {{ chaosRules.length === 0 ? 'Standard' : `${chaosRules.length} Active` }}
                </span>
              </div>
              <UIcon
                name="i-lucide-chevron-down"
                class="size-4 text-slate-400 transition-transform duration-200"
                :class="showChaosRules ? 'rotate-180 text-[#ffd60a]' : ''"
              />
            </button>

            <div
              v-if="!showChaosRules && chaosRules.length > 0"
              class="mt-1.5 flex flex-wrap gap-1"
            >
              <span
                v-for="rId in chaosRules"
                :key="`chip-${rId}`"
                class="border border-[#04060f] bg-[#ffd60a]/90 px-1.5 py-0.5 font-mono text-[9px] font-black text-[#090b1a] uppercase"
              >
                {{ CHAOS_RULES.find(r => r.id === rId)?.shortName || rId }}
              </span>
            </div>

            <div
              v-if="showChaosRules"
              class="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3"
            >
              <button
                v-for="rule in CHAOS_RULES"
                :key="rule.id"
                type="button"
                data-gp-item
                :title="rule.description"
                class="flex cursor-pointer items-center gap-1.5 border-2 px-2 py-1.5 text-left font-mono text-[9px] font-black uppercase transition"
                :class="
                  chaosRules.includes(rule.id)
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff]'
                "
                @click="emit('toggle-chaos-rule', rule.id)"
              >
                <UIcon
                  :name="rule.icon"
                  class="size-3.5 shrink-0"
                />
                <span class="truncate">{{ rule.shortName }}</span>
              </button>
            </div>
          </div>

          <!-- Solo Ghost Racer Selector (when playing solo Grand Prix) -->
          <div
            v-if="activeSquadPlayers.length === 1 && gameMode === 'grand_prix'"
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
          </div>

          <!-- BIG LAUNCH CTA -->
          <div class="mt-4">
            <button
              type="button"
              data-gp-item
              data-gp-default="true"
              :disabled="compatibleCourses.length === 0"
              class="font-display flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-3 text-3xl font-black tracking-wider uppercase italic transition disabled:cursor-not-allowed disabled:opacity-45"
              :class="
                isMmsMode
                  ? 'border-2 border-[#04060f] bg-gradient-to-r from-[#ff2e63] via-[#ff5722] to-[#ff2e63] text-white shadow-[5px_5px_0_#ffd60a] hover:-translate-y-0.5'
                  : 'btn-arcade-cta'
              "
              @click="emit('start-race')"
            >
              <span
                v-if="isGamepadConnected"
                class="gp-glyph gp-bumper"
              >START</span>
              <UIcon
                :name="activeModeDef.icon"
                class="size-6"
              />
              <span>{{ isMmsMode ? 'Start MMS-Klausur!' : 'Start Race!' }}</span>
            </button>
          </div>
        </section>

        <!-- 3C. NON-HOST LIVE "HOST IS SELECTING..." CENTER CARD -->
        <section
          v-else-if="isSetupOpen && !isHost"
          class="setup-card-pop pointer-events-auto w-full max-w-md p-5 text-center"
          :class="isMmsMode ? 'party-card-magenta' : 'party-card-cyan'"
        >
          <div class="mx-auto mb-3 flex items-center justify-center gap-3">
            <div
              v-if="hostPlayer"
              class="size-14 animate-bounce overflow-hidden border-2 border-[#ffd60a] bg-[#0b0e1f] shadow-[4px_4px_0_#04060f]"
            >
              <img
                :src="getAvatarFace(hostPlayer.avatar?.faceId).texture"
                :alt="hostName"
                class="size-full object-cover"
              >
            </div>
            <div class="text-left">
              <span class="border border-[#04060f] bg-[#ffd60a] px-2 py-0.5 font-mono text-[9px] font-black text-[#090b1a] uppercase">
                {{ amIWatcher ? 'WATCHER / KLAUSURAUFSICHT' : 'MATCH SETUP LIVE' }}
              </span>
              <h2 class="font-display mt-1 text-2xl leading-none font-black tracking-wide text-white uppercase italic">
                {{ hostName }} stellt ein...
              </h2>
            </div>
          </div>

          <p class="mb-3 text-xs font-semibold text-slate-300">
            {{
              amIWatcher
                ? 'Die Runde wird gerade gestartet — du schaust diese Runde live zu und darfst als Klausuraufsicht abstimmen!'
                : 'Mach dich bereit! Sobald der Host startet, geht es direkt ins Gebäude LE.'
            }}
          </p>

          <!-- Live Mirror of Host's Current Selections -->
          <div class="party-subcard space-y-2 p-3 text-left">
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[10px] font-bold text-slate-400 uppercase">Mode</span>
              <span
                class="border border-[#04060f] px-2 py-0.5 font-display text-sm font-black uppercase italic"
                :class="isMmsMode ? 'bg-[#ff2e63] text-white' : 'bg-[#ffd60a] text-[#090b1a]'"
              >
                {{ activeModeDef.name }}
              </span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[10px] font-bold text-slate-400 uppercase">Track</span>
              <span class="font-display text-base font-black text-[#00e5ff] uppercase italic">
                {{ courseNameById(room?.selectedCourseId || selectedCourseId) }}
              </span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[10px] font-bold text-slate-400 uppercase">Class</span>
              <span class="font-mono text-xs font-black text-white uppercase">
                {{ speedClass }}{{ mirrored ? ' • MIRRORED' : '' }}
              </span>
            </div>
            <div
              v-if="chaosRules.length > 0"
              class="flex flex-wrap items-center justify-end gap-1 border-t border-[#232d54] pt-2"
            >
              <span
                v-for="rId in chaosRules"
                :key="`guest-chip-${rId}`"
                class="border border-[#04060f] bg-[#ffd60a] px-1.5 py-0.5 font-mono text-[9px] font-black text-[#090b1a] uppercase"
              >
                {{ CHAOS_RULES.find(r => r.id === rId)?.shortName || rId }}
              </span>
            </div>
          </div>

          <button
            type="button"
            class="mt-3 inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-4 py-1.5 font-mono text-[11px] font-black text-white uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778]"
            @click="handleSelfTaunt($event)"
          >
            <UIcon
              name="i-lucide-megaphone"
              class="size-3.5"
            />
            <span>Hype Taunt!</span>
          </button>
        </section>
      </div>

      <!-- 4. BOTTOM-LEFT FLOATING PARTY CHAT (ALWAYS ON TOP OF BLUR & USABLE!) -->
      <div class="absolute bottom-3 left-3 z-40 w-[min(calc(100vw-24px),356px)]">
        <LobbyChatPanel
          compact
          show-quick-emotes
          :messages="chatMessages"
          :my-peer-id="myPeerId"
          :last-results="room?.lastResults ?? null"
          placeholder="Chat pops above your 3D kart..."
          @send="emit('send-chat', $event)"
        />
      </div>

      <!-- 5. RIGHT-HAND SIDEBAR: STARTING GRID + BOTTOM-RIGHT "SETUP ROUND" BIG BUTTON -->
      <aside class="absolute top-3 right-3 bottom-3 z-30 flex w-[min(calc(100vw-24px),352px)] flex-col gap-3">
        <!-- STARTING GRID CARD (Scrollable roster) -->
        <section
          class="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0e1228]/94 backdrop-blur-sm transition-colors duration-300"
          :class="isMmsMode ? 'party-card-magenta' : 'party-card-cyan'"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#232d54] px-3.5 py-2.5">
            <div class="flex items-center gap-2">
              <h2 class="font-display text-xl leading-none font-black tracking-wider text-white uppercase italic">
                Starting Grid
              </h2>
              <span
                class="font-mono-num border border-[#04060f] px-1.5 py-0.5 text-[10px] font-black"
                :class="isMmsMode ? 'bg-[#ff2e63] text-white' : 'bg-[#00e5ff] text-[#090b1a]'"
              >
                {{ activeSquadPlayers.length }}
              </span>
            </div>

            <!-- Side-by-Side "+ AI Bot" & "+ Local P2" Controls -->
            <div class="flex items-center gap-1">
              <button
                v-if="isHost && botCount < 5"
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 border-2 border-[#04060f] bg-[#a855f7] px-2 py-0.5 font-mono text-[9px] font-black tracking-wider text-white uppercase shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#b974ff]"
                title="Add a Campus AI Bot to this lobby"
                @click="emit('update:botCount', Math.min(5, botCount + 1))"
              >
                <UIcon
                  name="i-lucide-bot"
                  class="size-3"
                />
                <span>+ Bot</span>
              </button>

              <button
                v-if="!amIWatcher && localOwnedPlayers.length < 4"
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 border-2 border-[#04060f] bg-[#4ade80] px-2 py-0.5 font-mono text-[9px] font-black tracking-wider text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#6ee7a0]"
                title="Add another local player on this PC (plays splitscreen inside this online match!)"
                @click="emit('add-local-guest')"
              >
                <UIcon
                  name="i-lucide-user-plus"
                  class="size-3"
                />
                <span>+ P{{ localOwnedPlayers.length + 1 }}</span>
              </button>
            </div>
          </div>

          <!-- Scrollable Player List -->
          <div class="flex-1 space-y-2 overflow-y-auto p-3">
            <div
              v-for="(p, idx) in activeSquadPlayers"
              :key="p.id"
              class="party-subcard overflow-hidden transition"
              :class="
                p.id === myPeerId
                  ? 'border-[#ffd60a] bg-[#161d3d]'
                  : isLocalOwned(p)
                    ? 'border-[#4ade80]/70 bg-[#131a34]'
                    : p.isBot
                      ? 'border-[#a855f7]/60 bg-[#161332]'
                      : ''
              "
            >
              <div
                class="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2"
                @click="pingPlayerInArena(p.id)"
              >
                <div class="flex min-w-0 items-center gap-2">
                  <span class="font-display w-5 shrink-0 text-center text-base font-black text-slate-400 italic">
                    #{{ idx + 1 }}
                  </span>
                  <div
                    class="relative size-9 shrink-0 overflow-hidden border-2 bg-[#0b0e1f] shadow-[2px_2px_0_#04060f]"
                    :style="{ borderColor: getSuitCombo(p.avatar?.suitComboId).suit1 }"
                  >
                    <img
                      :src="getAvatarFace(p.avatar?.faceId).texture"
                      :alt="p.name"
                      class="size-full object-cover"
                    >
                    <span
                      v-if="reigningWinnerId === p.id"
                      class="absolute top-0 right-0 flex size-3.5 items-center justify-center bg-[#ffd60a] text-[#090b1a]"
                      title="Reigning Winner"
                    >
                      <UIcon
                        name="i-lucide-crown"
                        class="size-2.5"
                      />
                    </span>
                  </div>

                  <div class="min-w-0">
                    <div
                      v-if="p.id === myPeerId && editingLobbyName"
                      class="flex items-center gap-1"
                      @click.stop
                    >
                      <input
                        :value="playerName"
                        type="text"
                        maxlength="24"
                        autofocus
                        class="font-display w-28 border-2 border-[#ffd60a] bg-[#0b0e1f] px-1.5 py-0.5 text-sm font-black text-white uppercase focus:outline-none"
                        @input="emit('update:playerName', ($event.target as HTMLInputElement).value)"
                        @keydown.enter="editingLobbyName = false"
                        @keydown.escape="editingLobbyName = false"
                      >
                      <button
                        type="button"
                        class="cursor-pointer border border-[#04060f] bg-[#ffd60a] px-1.5 py-0.5 font-mono text-[9px] font-black text-[#090b1a] uppercase"
                        @click="editingLobbyName = false"
                      >
                        OK
                      </button>
                    </div>
                    <div
                      v-else
                      class="flex flex-wrap items-center gap-1"
                    >
                      <span class="max-w-28 truncate text-xs font-extrabold text-white">{{ p.name }}</span>
                      <span
                        v-if="p.isBot"
                        class="border border-[#04060f] bg-[#a855f7] px-1 py-0.2 font-mono text-[8px] font-black text-white uppercase"
                      >
                        BOT
                      </span>
                      <span
                        v-if="p.id === room?.hostId"
                        class="border border-[#04060f] bg-[#ffd60a] px-1 py-0.2 text-[8px] font-black text-[#090b1a] uppercase"
                      >
                        HOST
                      </span>
                      <span
                        v-if="p.id === myPeerId"
                        class="border border-[#04060f] bg-[#00e5ff] px-1 py-0.2 text-[8px] font-black text-[#090b1a] uppercase"
                      >
                        {{ localOwnedPlayers.length > 1 ? 'P1' : 'YOU' }}
                      </span>
                      <span
                        v-else-if="isLocalOwned(p)"
                        class="border border-[#04060f] bg-[#4ade80] px-1 py-0.2 text-[8px] font-black text-[#090b1a] uppercase"
                      >
                        P{{ getLocalSlotNumber(p.id) }}
                      </span>
                    </div>

                    <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300">
                      <span class="truncate font-semibold">{{ carNameById(p.kartId) }}</span>
                      <span
                        class="inline-block size-2.5 shrink-0 rounded-full border border-[#04060f]"
                        :style="{
                          background: `linear-gradient(135deg, ${getSuitCombo(p.avatar?.suitComboId).suit1} 50%, ${getSuitCombo(p.avatar?.suitComboId).suit2} 50%)`
                        }"
                      />
                      <span
                        v-if="getLastRoundBadge(room?.lastResults, p.id, p.name)"
                        :title="`Last round: ${getLastRoundBadge(room?.lastResults, p.id, p.name)!.detail}`"
                        class="inline-flex items-center gap-1 border px-1 py-0.2 font-mono text-[8px] leading-none font-black uppercase"
                        :class="lastRoundBadgeClass(getLastRoundBadge(room?.lastResults, p.id, p.name)!)"
                      >
                        <span>{{ getLastRoundBadge(room?.lastResults, p.id, p.name)!.shortLabel }}</span>
                        <span class="opacity-80">&middot; {{ getLastRoundBadge(room?.lastResults, p.id, p.name)!.detail }}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Self Controls -->
                <div
                  v-if="p.id === myPeerId"
                  class="flex shrink-0 items-center gap-1"
                  @click.stop
                >
                  <button
                    v-if="localOwnedPlayers.length > 1"
                    type="button"
                    title="Change P1 controls"
                    class="btn-party-chip flex size-7 cursor-pointer items-center justify-center text-[#00e5ff]"
                    @click="editingGuestId = editingGuestId === p.id ? null : p.id"
                  >
                    <UIcon
                      name="i-lucide-gamepad-2"
                      class="size-3"
                    />
                  </button>
                  <button
                    type="button"
                    title="Change your driver name"
                    class="btn-party-chip flex size-7 cursor-pointer items-center justify-center text-slate-200 hover:text-[#ffd60a]"
                    @click="editingLobbyName = !editingLobbyName"
                  >
                    <UIcon
                      name="i-lucide-pencil"
                      class="size-3"
                    />
                  </button>
                  <button
                    type="button"
                    title="Play voice taunt & hop!"
                    class="flex size-7 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
                    @click="handleSelfTaunt($event)"
                  >
                    <UIcon
                      name="i-lucide-megaphone"
                      class="size-3"
                    />
                  </button>
                </div>

                <!-- Local Guest Controls -->
                <div
                  v-else-if="isLocalOwned(p)"
                  class="flex shrink-0 items-center gap-1"
                  @click.stop
                >
                  <button
                    type="button"
                    title="Customize local player"
                    class="btn-party-chip flex size-7 cursor-pointer items-center justify-center text-[#ffd60a]"
                    @click="editingGuestId = editingGuestId === p.id ? null : p.id"
                  >
                    <UIcon
                      name="i-lucide-sliders-horizontal"
                      class="size-3"
                    />
                  </button>
                  <button
                    type="button"
                    title="Remove local player"
                    class="flex size-7 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f] hover:bg-[#ff4778]"
                    @click="emit('remove-local-guest', p.id)"
                  >
                    <UIcon
                      name="i-lucide-x"
                      class="size-3"
                    />
                  </button>
                </div>

                <!-- AI Bot Remove Button -->
                <div
                  v-else-if="p.isBot && isHost"
                  class="flex shrink-0 items-center"
                  @click.stop
                >
                  <button
                    type="button"
                    title="Remove AI bot"
                    class="flex size-7 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f] transition hover:bg-[#ff4778]"
                    @click="emit('remove-bot', p.id)"
                  >
                    <UIcon
                      name="i-lucide-x"
                      class="size-3"
                    />
                  </button>
                </div>
              </div>

              <!-- Inline Local Splitscreen Player Config Drawer -->
              <div
                v-if="isLocalOwned(p) && editingGuestId === p.id"
                class="space-y-2 border-t-2 border-[#2b3663] bg-[#0c1024] px-3 py-2.5"
              >
                <div
                  v-if="p.id !== myPeerId"
                  class="flex items-center gap-1.5"
                >
                  <span class="font-mono text-[9px] font-black text-slate-400 uppercase">Name</span>
                  <input
                    :value="p.name"
                    type="text"
                    maxlength="20"
                    class="font-display min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-2 py-0.5 text-sm font-black text-white uppercase focus:border-[#ffd60a] focus:outline-none"
                    @input="emit('update-local-guest', { playerId: p.id, playerName: ($event.target as HTMLInputElement).value })"
                  >
                </div>

                <div class="grid grid-cols-3 gap-1">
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

                <template v-if="p.id !== myPeerId">
                  <div class="flex flex-wrap items-center gap-1">
                    <button
                      v-for="face in AVATAR_FACES"
                      :key="`${p.id}-f-${face.id}`"
                      type="button"
                      class="size-8 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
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

                  <div class="flex flex-wrap items-center justify-between gap-1.5">
                    <div class="flex flex-wrap gap-1">
                      <button
                        v-for="combo in SUIT_COLOR_COMBOS.slice(0, 8)"
                        :key="`${p.id}-s-${combo.id}`"
                        type="button"
                        class="size-5 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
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
                        class="cursor-pointer border px-1.5 py-0.5 text-[9px] font-black uppercase"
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

            <!-- Watchers Section (late joiners who arrived after Host clicked Setup Round!) -->
            <div
              v-if="watcherPlayers.length > 0"
              class="mt-2 border-t-2 border-[#232d54] pt-2"
            >
              <div class="mb-1.5 flex items-center gap-1.5 font-mono text-[9px] font-black tracking-widest text-[#00e5ff] uppercase">
                <UIcon
                  name="i-lucide-eye"
                  class="size-3"
                />
                <span>Watchers This Round ({{ watcherPlayers.length }})</span>
              </div>
              <div class="space-y-1">
                <div
                  v-for="w in watcherPlayers"
                  :key="w.id"
                  class="flex items-center justify-between border border-[#232d54] bg-[#0b0e1f]/90 px-2.5 py-1.5 text-xs"
                >
                  <div class="flex items-center gap-2">
                    <img
                      :src="getAvatarFace(w.avatar?.faceId).texture"
                      :alt="w.name"
                      class="size-6 border object-cover"
                    >
                    <span class="font-bold text-slate-200">{{ w.name }}</span>
                  </div>
                  <span class="border border-[#04060f] bg-[#00e5ff] px-1.5 py-0.2 font-mono text-[8px] font-black text-[#090b1a] uppercase">
                    WATCHER
                  </span>
                </div>
              </div>
            </div>

            <!-- Splitscreen Online Layout Strip -->
            <div
              v-if="localOwnedPlayers.length > 1"
              class="mt-2 flex flex-wrap items-center justify-between gap-1.5 border border-[#4ade80]/70 bg-[#0c1a1e] px-2.5 py-1.5"
            >
              <span class="font-mono text-[9px] font-black text-[#4ade80] uppercase">
                {{ localOwnedPlayers.length }}P Splitscreen Online
              </span>
              <div
                v-if="localOwnedPlayers.length === 2"
                class="flex items-center gap-1"
              >
                <button
                  type="button"
                  class="cursor-pointer border px-1.5 py-0.5 font-mono text-[8px] font-black uppercase"
                  :class="splitLayout2P === 'horizontal' ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]' : 'border-[#2b3663] text-slate-300'"
                  @click="emit('update:splitLayout2P', 'horizontal')"
                >
                  Top/Bot
                </button>
                <button
                  type="button"
                  class="cursor-pointer border px-1.5 py-0.5 font-mono text-[8px] font-black uppercase"
                  :class="splitLayout2P === 'vertical' ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]' : 'border-[#2b3663] text-slate-300'"
                  @click="emit('update:splitLayout2P', 'vertical')"
                >
                  Side
                </button>
              </div>
            </div>
          </div>

          <!-- RIGHT-BOTTOM ACTION DOCK (BIG INVITING "SETUP ROUND" BUTTON FOR HOST ONLY!) -->
          <div class="shrink-0 border-t-2 border-[#232d54] bg-[#0c1024] p-3">
            <template v-if="isHost">
              <button
                v-if="!isSetupOpen"
                type="button"
                data-gp-item
                data-gp-default="true"
                class="btn-arcade-cta group flex w-full cursor-pointer flex-col items-center justify-center px-4 py-3 text-center transition hover:-translate-y-0.5"
                @click="emit('set-lobby-setup', true)"
              >
                <span class="font-display flex items-center gap-2 text-3xl leading-none font-black tracking-wider uppercase italic">
                  <UIcon
                    name="i-lucide-sliders-horizontal"
                    class="size-6 transition-transform group-hover:rotate-12"
                  />
                  <span>Setup Round!</span>
                </span>
                <span class="mt-1 font-mono text-[9px] font-black tracking-widest uppercase opacity-85">
                  Squad Complete &bull; Pick Mode &amp; Track
                </span>
              </button>

              <button
                v-else
                type="button"
                class="btn-party-chip flex w-full cursor-pointer items-center justify-center gap-2 px-3 py-2.5 font-mono text-xs font-black tracking-wider text-slate-200 uppercase hover:border-[#00e5ff] hover:text-[#00e5ff]"
                @click="emit('set-lobby-setup', false)"
              >
                <UIcon
                  name="i-lucide-unlock"
                  class="size-4"
                />
                <span>Reopen Lobby for Players</span>
              </button>
            </template>

            <template v-else>
              <div class="flex items-center justify-between gap-2 border-2 border-dashed border-[#2b3663] bg-[#0b0e1f] px-3 py-2.5">
                <div class="min-w-0">
                  <div class="font-mono text-[10px] font-black tracking-wider text-[#00e5ff] uppercase">
                    {{
                      amIWatcher
                        ? 'Joined as Watcher'
                        : isSetupOpen
                          ? `${hostName} is choosing...`
                          : 'Waiting for Squad...'
                    }}
                  </div>
                  <div class="truncate text-[11px] font-semibold text-slate-400">
                    {{
                      isSetupOpen
                        ? 'Host is picking mode & track!'
                        : `${hostName} will open Setup Round soon`
                    }}
                  </div>
                </div>
                <button
                  type="button"
                  class="flex shrink-0 cursor-pointer items-center gap-1 border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-1.5 font-mono text-[10px] font-black text-white uppercase shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
                  title="Hop & Taunt in the 3D Lobby!"
                  @click="handleSelfTaunt($event)"
                >
                  <UIcon
                    name="i-lucide-megaphone"
                    class="size-3.5"
                  />
                  <span>Honk!</span>
                </button>
              </div>
            </template>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.mms-hazard-bar {
  background: repeating-linear-gradient(
    -45deg,
    #ff2e63,
    #ff2e63 14px,
    #ffd60a 14px,
    #ffd60a 28px
  );
}

.mode-card-active-gp {
  background: linear-gradient(135deg, #ffd60a 0%, #ffb703 55%, #ffe66d 100%);
}

.mode-card-active-mms {
  background: linear-gradient(135deg, #ff2e63 0%, #d90429 55%, #ff6b35 100%);
}

.setup-card-pop {
  animation: setup-pop-in 240ms cubic-bezier(0.16, 1.15, 0.3, 1) forwards;
}

@keyframes setup-pop-in {
  0% {
    opacity: 0;
    transform: translateY(14px) scale(0.95);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.lobby-toast-enter-active,
.lobby-toast-leave-active {
  transition: all 240ms cubic-bezier(0.16, 1.15, 0.3, 1);
}
.lobby-toast-enter-from {
  opacity: 0;
  transform: translateY(-12px) scale(0.92);
}
.lobby-toast-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.95);
}
</style>
