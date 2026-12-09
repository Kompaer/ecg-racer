<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { LocalPlayerConfig } from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import {
  LOCAL_CONTROL_BINDINGS,
  getControlBindingInfo
} from '~/composables/useCarControls'
import type { ControlBinding } from '~/composables/useCarControls'
import { useGamepadStatus } from '~/composables/useGamepad'
import {
  AVATAR_FACES,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import { ordinal } from '~/types/race'
import { RACE_SPEED_CLASSES } from '~/types/items'
import type { RaceSpeedClass } from '~/types/items'
import { CHAOS_RULES, GAME_MODES } from '~/types/gameModes'
import type { ChaosRuleId, GameModeId } from '~/types/gameModes'
import { isCourseCompatibleWithMode } from '~/types/course'

export interface LocalCupStanding {
  playerId: string
  name: string
  faceId: string
  badgeColor: string
  points: number
  wins: number
  races: number
}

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
  players: LocalPlayerConfig[]
  availableCourses: CourseSummary[]
  availableCars: CarSummary[]
  selectedCourseId: string
  splitLayout2P: 'horizontal' | 'vertical'
  speedClass: RaceSpeedClass
  mirrored: boolean
  gameMode: GameModeId
  chaosRules: ChaosRuleId[]
  botCount: number
  cupStandings: LocalCupStanding[]
  lastRaceExists: boolean
}>()

const emit = defineEmits<{
  'add-player': []
  'remove-player': [playerId: string]
  'update-player': [payload: { playerId: string, patch: Partial<LocalPlayerConfig> }]
  'roll-name': [playerId: string]
  'select-face': [payload: { playerId: string, faceId: string }]
  'select-course': [courseId: string]
  'update:splitLayout2P': [layout: 'horizontal' | 'vertical']
  'update:speedClass': [speedClass: RaceSpeedClass]
  'update:mirrored': [mirrored: boolean]
  'update:gameMode': [mode: GameModeId]
  'toggle-chaos-rule': [rule: ChaosRuleId]
  'update:botCount': [count: number]
  'auto-assign-inputs': []
  'start-race': []
  'replay-podium': []
  'reset-cup': []
}>()

const { connectedGamepads, refreshConnectedGamepads } = useGamepadStatus()
const showChaosRules = ref(false)

let pollInterval: number | null = null
onMounted(() => {
  refreshConnectedGamepads()
  pollInterval = window.setInterval(() => {
    refreshConnectedGamepads()
  }, 800)
})
onUnmounted(() => {
  if (pollInterval !== null) {
    window.clearInterval(pollInterval)
    pollInterval = null
  }
})

const duplicateBindings = computed(() => {
  const counts = new Map<string, number>()
  for (const p of props.players) {
    counts.set(p.binding, (counts.get(p.binding) ?? 0) + 1)
  }
  const dupes = new Set<string>()
  for (const [b, c] of counts.entries()) {
    if (c > 1) dupes.add(b)
  }
  return dupes
})

const hasDuplicateBinding = computed(() => duplicateBindings.value.size > 0)

const compatibleCourses = computed(() =>
  props.availableCourses.filter(c => isCourseCompatibleWithMode(c, props.gameMode))
)

function isBindingConnected(binding: Exclude<ControlBinding, 'all'>): boolean {
  const info = getControlBindingInfo(binding)
  if (!info.isGamepad || info.gamepadSlot === null) return true
  return info.gamepadSlot < connectedGamepads.value.length
}

function getBindingUsedBySlot(binding: Exclude<ControlBinding, 'all'>, selfId: string): number | null {
  const other = props.players.find(p => p.id !== selfId && p.binding === binding)
  return other ? other.slotIndex + 1 : null
}
</script>

<template>
  <div class="flex flex-1 flex-col gap-5">
    <!-- Top Banner: Couch Splitscreen Header + Live Controller Detector -->
    <div class="party-card-cyan flex flex-wrap items-center justify-between gap-4 p-4">
      <div class="flex items-center gap-3.5">
        <div
          class="flex size-12 shrink-0 -skew-x-10 items-center justify-center border-2 border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[4px_4px_0_#04060f]"
        >
          <UIcon
            name="i-lucide-users"
            class="size-6 skew-x-10"
          />
        </div>
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-display text-3xl leading-none font-black tracking-wider text-white uppercase italic">
              Local Splitscreen
            </h2>
            <span class="border-2 border-[#04060f] bg-[#ffd60a] px-2 py-0.5 font-mono text-[10px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f]">
              {{ players.length }} Players
            </span>
          </div>
          <p class="mt-0.5 text-xs font-semibold text-slate-300">
            Race up to 4 friends on one screen — mix WASD, Arrow Keys &amp; up to 4 Gamepads!
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <!-- Live Controller Status Pill -->
        <div
          class="flex items-center gap-2 border-2 px-3 py-1.5 font-mono text-xs font-extrabold uppercase shadow-[3px_3px_0_#04060f]"
          :class="
            connectedGamepads.length > 0
              ? 'border-[#04060f] bg-emerald-400 text-[#090b1a]'
              : 'border-[#2b3663] bg-[#0c1024] text-slate-300'
          "
        >
          <UIcon
            name="i-lucide-gamepad-2"
            class="size-4"
          />
          <span>
            {{
              connectedGamepads.length === 0
                ? '0 Controllers (Press button to wake)'
                : `${connectedGamepads.length} Controller${connectedGamepads.length === 1 ? '' : 's'} Ready`
            }}
          </span>
        </div>

        <button
          type="button"
          class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-black tracking-wider text-[#ffd60a] uppercase"
          title="Automatically assign unique keyboard + controller bindings to all players"
          @click="emit('auto-assign-inputs')"
        >
          <UIcon
            name="i-lucide-wand-2"
            class="size-3.5"
          />
          <span>Auto-Assign Controls</span>
        </button>
      </div>
    </div>

    <!-- Input Conflict Warning -->
    <div
      v-if="hasDuplicateBinding"
      class="flex items-center justify-between gap-3 border-2 border-[#04060f] bg-[#ff2e63] px-4 py-2.5 text-xs font-black text-white shadow-[4px_4px_0_#04060f]"
    >
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-alert-triangle"
          class="size-4 shrink-0 text-[#ffd60a]"
        />
        <span>Two players share the same controller/keyboard binding! Pick different inputs or click Auto-Assign.</span>
      </div>
      <button
        type="button"
        class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2.5 py-1 text-[11px] font-black text-[#090b1a] uppercase"
        @click="emit('auto-assign-inputs')"
      >
        Fix Now
      </button>
    </div>

    <!-- 2 to 4 Player Setup Grid -->
    <div class="grid gap-4 md:grid-cols-2">
      <div
        v-for="p in players"
        :key="p.id"
        class="party-card relative flex flex-col overflow-hidden"
        :style="{ borderColor: duplicateBindings.has(p.binding) ? '#ff2e63' : p.badgeColor }"
      >
        <!-- Colored Player Header Strip -->
        <div
          class="flex items-center justify-between border-b-2 border-[#04060f] px-4 py-2 text-[#090b1a]"
          :style="{ backgroundColor: p.badgeColor }"
        >
          <div class="flex items-center gap-2">
            <span class="font-display text-2xl leading-none font-black italic">
              P{{ p.slotIndex + 1 }}
            </span>
            <span class="font-mono text-[10px] font-black tracking-widest uppercase opacity-85">
              {{ getControlBindingInfo(p.binding).label }}
            </span>
          </div>

          <button
            v-if="players.length > 2 && p.slotIndex >= 2"
            type="button"
            class="flex size-6 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#090b1a] text-white transition hover:bg-[#ff2e63]"
            title="Remove player"
            @click="emit('remove-player', p.id)"
          >
            <UIcon
              name="i-lucide-x"
              class="size-3.5"
            />
          </button>
          <span
            v-else
            class="border border-[#04060f]/40 bg-[#090b1a]/15 px-1.5 py-0.5 font-mono text-[9px] font-black uppercase"
          >
            READY
          </span>
        </div>

        <div class="flex flex-1 flex-col gap-3.5 p-4">
          <!-- Name + Avatar Preview + Dice -->
          <div class="flex items-center gap-3">
            <div
              class="size-13 shrink-0 overflow-hidden border-2 bg-[#0b0e1f] shadow-[3px_3px_0_#04060f]"
              :style="{ borderColor: getSuitCombo(p.avatar.suitComboId).suit1 }"
            >
              <img
                :src="getAvatarFace(p.avatar.faceId).thumbnail || getAvatarFace(p.avatar.faceId).texture"
                :alt="p.name"
                class="size-full object-cover"
              >
            </div>

            <div class="flex min-w-0 flex-1 items-stretch gap-1.5">
              <input
                :value="p.name"
                type="text"
                maxlength="20"
                :placeholder="`Player ${p.slotIndex + 1}`"
                class="font-display min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-1.5 text-xl font-black tracking-wide text-white uppercase focus:border-[#ffd60a] focus:outline-none"
                @input="emit('update-player', { playerId: p.id, patch: { name: ($event.target as HTMLInputElement).value } })"
              >
              <button
                type="button"
                class="btn-party-chip flex size-10 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                title="Random funny driver name"
                @click="emit('roll-name', p.id)"
              >
                <UIcon
                  name="i-lucide-dices"
                  class="size-4"
                />
              </button>
            </div>
          </div>

          <!-- Input Device Selector (WASD / ARROWS / PAD 1-4) -->
          <div>
            <div class="mb-1.5 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider uppercase">
              <span class="text-slate-400">Controls</span>
              <span class="text-[#00e5ff]">
                {{ getControlBindingInfo(p.binding).driveHint }} &bull; Drift: {{ getControlBindingInfo(p.binding).driftHint }} &bull; Item: {{ getControlBindingInfo(p.binding).itemHint }}
              </span>
            </div>
            <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              <button
                v-for="opt in LOCAL_CONTROL_BINDINGS"
                :key="`${p.id}-${opt.id}`"
                type="button"
                class="relative flex cursor-pointer items-center justify-center gap-1 border-2 px-1.5 py-1.5 font-mono text-[10px] font-black uppercase transition"
                :class="[
                  p.binding === opt.id
                    ? duplicateBindings.has(opt.id)
                      ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f]'
                      : 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                    : getBindingUsedBySlot(opt.id, p.id)
                      ? 'border-[#232d54] bg-[#0a0d1d] text-slate-500 hover:border-slate-400'
                      : 'border-[#2b3663] bg-[#0c1024] text-slate-200 hover:border-[#00e5ff]'
                ]"
                @click="emit('update-player', { playerId: p.id, patch: { binding: opt.id } })"
              >
                <span
                  v-if="opt.isGamepad"
                  class="size-1.5 shrink-0 rounded-full"
                  :class="isBindingConnected(opt.id) ? 'bg-emerald-400' : 'bg-slate-600'"
                />
                <span>{{ opt.shortLabel }}</span>
              </button>
            </div>
          </div>

          <!-- Face + Suit + Kart Compact Picker Row -->
          <div class="grid gap-3 sm:grid-cols-12">
            <!-- Face Tiles -->
            <div class="sm:col-span-6">
              <div class="mb-1 font-mono text-[10px] font-extrabold tracking-wider text-slate-400 uppercase">
                Character
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="face in AVATAR_FACES"
                  :key="`${p.id}-face-${face.id}`"
                  type="button"
                  :aria-label="face.name"
                  class="roster-tile size-10 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
                  :class="
                    p.avatar.faceId === face.id
                      ? 'border-[#ffd60a] ring-2 ring-[#ffd60a]'
                      : 'border-[#2b3663] opacity-75 hover:opacity-100'
                  "
                  @click="emit('select-face', { playerId: p.id, faceId: face.id })"
                >
                  <img
                    :src="face.thumbnail || face.texture"
                    :alt="face.name"
                    class="size-full object-cover"
                  >
                </button>
              </div>
            </div>

            <!-- Suit Colors -->
            <div class="sm:col-span-6">
              <div class="mb-1 font-mono text-[10px] font-extrabold tracking-wider text-slate-400 uppercase">
                Suit &amp; Kart
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  v-for="combo in SUIT_COLOR_COMBOS.slice(0, 8)"
                  :key="`${p.id}-suit-${combo.id}`"
                  type="button"
                  :aria-label="combo.name"
                  class="suit-chip size-6 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                  :class="p.avatar.suitComboId === combo.id ? 'suit-chip-active' : 'opacity-80 hover:opacity-100'"
                  @click="emit('update-player', { playerId: p.id, patch: { avatar: { ...p.avatar, suitComboId: combo.id } } })"
                >
                  <span
                    class="block size-full"
                    :style="{ background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)` }"
                  />
                </button>
              </div>

              <!-- Kart Chips -->
              <div class="mt-2 flex flex-wrap gap-1.5">
                <button
                  v-for="car in availableCars"
                  :key="`${p.id}-car-${car.id}`"
                  type="button"
                  class="cursor-pointer border-2 px-2 py-0.5 text-[11px] font-extrabold uppercase transition"
                  :class="
                    p.kartId === car.id
                      ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
                      : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white'
                  "
                  @click="emit('update-player', { playerId: p.id, patch: { kartId: car.id } })"
                >
                  {{ car.name }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Add Player 3 / Player 4 Card -->
      <button
        v-if="players.length < 4"
        type="button"
        class="party-subcard group flex min-h-[210px] cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed border-[#38467a] p-6 text-center transition hover:border-[#ffd60a] hover:bg-[#141c3c]"
        @click="emit('add-player')"
      >
        <div class="flex size-14 items-center justify-center border-2 border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[4px_4px_0_#04060f] transition group-hover:scale-110">
          <UIcon
            name="i-lucide-user-plus"
            class="size-7"
          />
        </div>
        <span class="font-display text-3xl font-black tracking-wider text-white uppercase italic">
          + Add Player {{ players.length + 1 }}
        </span>
        <span class="font-mono text-[11px] font-bold text-slate-400">
          Supports up to 4 players splitscreen (Keyboard + Controllers)
        </span>
      </button>
    </div>

    <!-- Bottom Row: Track Selector + Split Options + Local Cup Standings + START CTA -->
    <div class="grid gap-5 lg:grid-cols-12">
      <!-- Mode-First + Track & Layout -->
      <div class="party-card-yellow flex flex-col gap-4 p-4 lg:col-span-7">
        <!-- STEP 1: Game Mode FIRST -->
        <div>
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
              1. Game Mode
            </h3>
            <span class="font-mono text-[10px] font-bold text-slate-400">
              {{ GAME_MODES.find(m => m.id === gameMode)?.subtitle }}
            </span>
          </div>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              v-for="mode in GAME_MODES"
              :key="mode.id"
              type="button"
              :title="mode.description"
              class="flex cursor-pointer items-center gap-2 border-2 px-2.5 py-2 text-left transition"
              :class="
                gameMode === mode.id
                  ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#04060f]'
                  : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white'
              "
              @click="emit('update:gameMode', mode.id)"
            >
              <UIcon
                :name="mode.icon"
                class="size-4 shrink-0"
              />
              <div class="min-w-0 leading-tight">
                <div class="font-display truncate text-sm font-black uppercase italic">
                  {{ mode.name }}
                </div>
                <div class="truncate font-mono text-[8px] font-bold uppercase opacity-80">
                  {{ mode.shortName }}
                </div>
              </div>
            </button>
          </div>
          <p
            v-if="gameMode === 'achtung_security'"
            class="mt-2 border-l-4 border-[#f97316] bg-[#0c1024] px-2.5 py-1.5 font-mono text-[10px] font-bold text-slate-300"
          >
            Local Splitscreen Fairplay: Security-Screen wird während der Versteck-Phase schwarz verdeckt (wegschauen!), danach werden versteckte Props ausgeblendet.
          </p>
        </div>

        <!-- STEP 2: Compatible Tracks -->
        <div class="border-t-2 border-[#232d54] pt-3">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-xl font-black tracking-wider text-white uppercase italic">
              2. Select Track
            </h3>

            <!-- 2P Split Orientation Toggle -->
            <div
              v-if="players.length === 2"
              class="flex items-center gap-1.5"
            >
              <span class="font-mono text-[10px] font-extrabold text-slate-400 uppercase">2P Split:</span>
              <button
                type="button"
                class="cursor-pointer border-2 px-2.5 py-1 font-mono text-[10px] font-black uppercase transition"
                :class="
                  splitLayout2P === 'horizontal'
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                    : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
                "
                @click="emit('update:splitLayout2P', 'horizontal')"
              >
                Top / Bottom
              </button>
              <button
                type="button"
                class="cursor-pointer border-2 px-2.5 py-1 font-mono text-[10px] font-black uppercase transition"
                :class="
                  splitLayout2P === 'vertical'
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                    : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
                "
                @click="emit('update:splitLayout2P', 'vertical')"
              >
                Side-by-Side
              </button>
            </div>
            <span
              v-else
              class="border border-[#04060f] bg-[#00e5ff] px-2 py-0.5 font-mono text-[10px] font-black text-[#090b1a] uppercase"
            >
              2×2 Quad Splitscreen
            </span>
          </div>

          <div
            v-if="compatibleCourses.length === 0"
            class="party-subcard border-dashed px-3 py-4 text-center font-mono text-xs text-slate-400"
          >
            No tracks are enabled for this game mode yet — enable it in the Track Editor!
          </div>

          <div
            v-else
            class="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            <button
              v-for="c in compatibleCourses"
              :key="`local-course-${c.id}`"
              type="button"
              class="flex cursor-pointer items-center justify-between border-2 px-3 py-2.5 text-left transition"
              :class="
                selectedCourseId === c.id
                  ? 'border-[#04060f] bg-[#00539b] text-white shadow-[4px_4px_0_#ffd60a] -translate-y-0.5'
                  : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff] hover:text-white'
              "
              @click="emit('select-course', c.id)"
            >
              <span class="truncate text-xs font-black">{{ c.name }}</span>
              <span
                class="font-mono-num ml-1.5 shrink-0 text-[10px] font-bold"
                :class="selectedCourseId === c.id ? 'text-[#ffd60a]' : 'text-slate-400'"
              >
                {{ gameMode === 'mms_klausur' ? '90s' : `${c.laps}L` }}
              </span>
            </button>
          </div>
        </div>

        <!-- Engine Class (50cc / 100cc / 200cc) + Mirrored Toggle -->
        <div class="border-t-2 border-[#232d54] pt-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
              Difficulty &amp; Mirror Mode
            </span>
            <span class="font-mono text-[10px] font-bold text-slate-400">
              {{ speedClass }}{{ mirrored ? ' • MIRRORED' : '' }}
            </span>
          </div>
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="cls in RACE_SPEED_CLASSES"
              :key="`local-cls-${cls.id}`"
              type="button"
              class="flex cursor-pointer flex-col items-center justify-center border-2 px-2 py-1.5 transition"
              :class="
                speedClass === cls.id
                  ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                  : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white'
              "
              @click="emit('update:speedClass', cls.id)"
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
              class="flex cursor-pointer flex-col items-center justify-center border-2 px-2 py-1.5 transition"
              :class="
                mirrored
                  ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#04060f]'
                  : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#ff2e63]'
              "
              @click="emit('update:mirrored', !mirrored)"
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

        <!-- AI Bots + Chaos Rules -->
        <div class="grid gap-3 border-t-2 border-[#232d54] pt-3 sm:grid-cols-12">
          <div class="sm:col-span-5">
            <div class="mb-1.5 font-mono text-[10px] font-extrabold tracking-widest text-[#a855f7] uppercase">
              Campus AI Bots
            </div>
            <div class="flex items-center justify-between border border-[#232d54] bg-[#0c1024] px-2.5 py-2">
              <span class="flex items-center gap-1.5 font-mono text-[10px] font-black text-[#a855f7] uppercase">
                <UIcon
                  name="i-lucide-bot"
                  class="size-3.5"
                />
                AI Bots
              </span>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  :disabled="botCount <= 0"
                  class="flex size-6 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#161d3d] font-mono text-xs font-black text-white hover:border-[#ffd60a] disabled:opacity-40"
                  @click="emit('update:botCount', Math.max(0, botCount - 1))"
                >
                  -
                </button>
                <span class="font-mono-num min-w-8 text-center text-xs font-black text-white">
                  {{ botCount }}
                </span>
                <button
                  type="button"
                  :disabled="botCount >= 5"
                  class="flex size-6 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#161d3d] font-mono text-xs font-black text-white hover:border-[#ffd60a] disabled:opacity-40"
                  @click="emit('update:botCount', Math.min(5, botCount + 1))"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div class="sm:col-span-7">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center justify-between border-2 border-[#232d54] bg-[#0c1024] px-2.5 py-2 text-left transition hover:border-[#00e5ff]"
              @click="showChaosRules = !showChaosRules"
            >
              <span class="flex items-center gap-1.5 font-mono text-[10px] font-black tracking-widest text-white uppercase">
                <UIcon
                  name="i-lucide-sparkles"
                  class="size-3.5 text-[#ffd60a]"
                />
                <span>Chaos Rules</span>
                <span
                  class="border border-[#04060f] px-1.5 py-0.2 text-[8px]"
                  :class="chaosRules.length > 0 ? 'bg-[#ffd60a] text-[#090b1a]' : 'bg-[#1a2244] text-slate-400'"
                >
                  {{ chaosRules.length === 0 ? 'Standard' : `${chaosRules.length} Active` }}
                </span>
              </span>
              <UIcon
                name="i-lucide-chevron-down"
                class="size-3.5 text-slate-400 transition-transform"
                :class="showChaosRules ? 'rotate-180 text-[#ffd60a]' : ''"
              />
            </button>
            <div
              v-if="showChaosRules"
              class="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3"
            >
              <button
                v-for="rule in CHAOS_RULES"
                :key="rule.id"
                type="button"
                :title="rule.description"
                class="flex cursor-pointer items-center gap-1.5 border px-2 py-1.5 text-left font-mono text-[9px] font-black uppercase transition"
                :class="
                  chaosRules.includes(rule.id)
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff]'
                "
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
        </div>

        <button
          type="button"
          :disabled="compatibleCourses.length === 0"
          class="btn-arcade-cta font-display mt-auto flex w-full cursor-pointer items-center justify-center gap-3 px-5 py-3.5 text-3xl font-black tracking-wider uppercase italic disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('start-race')"
        >
          <UIcon
            :name="gameMode === 'mms_klausur' ? 'i-lucide-flame' : 'i-lucide-flag'"
            class="size-6"
          />
          <span>Start {{ players.length }}P {{ gameMode === 'mms_klausur' ? 'MMS-Klausur!' : 'Splitscreen Race!' }}</span>
        </button>
      </div>

      <!-- Local Couch Grand Prix Cup Scoreboard -->
      <div class="party-card-magenta flex flex-col p-4 lg:col-span-5">
        <div class="mb-3 flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-trophy"
              class="size-5 text-[#ffd60a]"
            />
            <h3 class="font-display text-2xl font-black tracking-wider text-white uppercase italic">
              Couch Cup Standings
            </h3>
          </div>
          <div class="flex items-center gap-1.5">
            <button
              v-if="lastRaceExists"
              type="button"
              class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2 py-0.5 font-mono text-[10px] font-black text-[#090b1a] uppercase"
              @click="emit('replay-podium')"
            >
              Podium
            </button>
            <button
              v-if="cupStandings.length > 0"
              type="button"
              class="btn-party-chip cursor-pointer px-2 py-0.5 font-mono text-[10px] font-black text-slate-300 uppercase"
              @click="emit('reset-cup')"
            >
              Reset
            </button>
          </div>
        </div>

        <div
          v-if="cupStandings.length === 0"
          class="party-subcard flex flex-1 flex-col items-center justify-center border-dashed py-6 text-center"
        >
          <p class="font-display text-xl font-black text-slate-200 uppercase italic">
            No Cup Races Yet
          </p>
          <p class="mt-0.5 max-w-xs text-xs text-slate-400">
            Points accumulate here across races so you can crown a Couch Champion!
          </p>
        </div>

        <div
          v-else
          class="space-y-2"
        >
          <div
            v-for="(row, idx) in cupStandings"
            :key="row.playerId"
            class="party-subcard flex items-center justify-between gap-3 px-3 py-2"
          >
            <div class="flex items-center gap-2.5">
              <span
                class="font-display inline-flex w-8 justify-center border border-[#04060f] py-0.5 text-xs font-black"
                :class="
                  idx === 0
                    ? 'bg-[#ffd60a] text-[#090b1a]'
                    : idx === 1
                      ? 'bg-[#00e5ff] text-[#090b1a]'
                      : idx === 2
                        ? 'bg-[#ff2e63] text-white'
                        : 'bg-[#1a2244] text-slate-200'
                "
              >
                {{ ordinal(idx + 1) }}
              </span>
              <img
                :src="getAvatarFace(row.faceId).texture"
                :alt="row.name"
                class="size-8 border-2 object-cover"
                :style="{ borderColor: row.badgeColor }"
              >
              <div>
                <div class="text-sm font-black text-white">
                  {{ row.name }}
                </div>
                <div class="font-mono text-[10px] text-slate-400">
                  {{ row.wins }}W &bull; {{ row.races }} Races
                </div>
              </div>
            </div>
            <span class="font-mono-num text-lg font-black text-[#ffd60a]">
              {{ row.points }} PTS
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
