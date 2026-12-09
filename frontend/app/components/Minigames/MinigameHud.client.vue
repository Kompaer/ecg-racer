<script setup lang="ts">
import { computed } from 'vue'
import AudioSettingsPopover from '~/components/Audio/AudioSettingsPopover.client.vue'
import GameSettingsPopover from '~/components/Settings/GameSettingsPopover.client.vue'
import RaceEventFeed from '~/components/Race/RaceEventFeed.client.vue'
import { getAvatarFace } from '~/types/avatar'
import { getGameMode } from '~/types/gameModes'
import type { ArenaMinigameModeId } from '~/types/gameModes'
import type { RaceFeedEvent } from '~/types/items'
import type { LocalPlayerConfig } from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import type { MinigameSpectateInfo } from '~/components/Minigames/MinigameArenaPlaytest.client.vue'
import { PROP_DISGUISES } from '~/minigames/types'
import type { AnyMinigameState } from '~/minigames/types'

const props = withDefaults(
  defineProps<{
    gameMode: ArenaMinigameModeId
    courseName: string
    players: LocalPlayerConfig[]
    allPlayerNamesById: Record<string, string>
    state: AnyMinigameState | null
    spectateByPlayerId?: Record<string, MinigameSpectateInfo>
    countdownLabel: string | null
    raceEvents: RaceFeedEvent[]
    splitLayout2P?: 'horizontal' | 'vertical'
    isOnlineMode?: boolean
    isHost?: boolean
  }>(),
  {
    spectateByPlayerId: () => ({}),
    splitLayout2P: 'horizontal',
    isOnlineMode: false,
    isHost: true
  }
)

const emit = defineEmits<{
  returnLobby: []
  restart: []
  exit: []
  cycleSpectate: [payload: { playerId: string, dir: -1 | 1 }]
}>()

const modeDef = computed(() => getGameMode(props.gameMode))

const gridClass = computed(() => {
  if (props.players.length <= 1) return 'grid-cols-1 grid-rows-1'
  if (props.players.length === 2) {
    return props.splitLayout2P === 'vertical'
      ? 'grid-cols-2 grid-rows-1'
      : 'grid-cols-1 grid-rows-2'
  }
  return 'grid-cols-2 grid-rows-2'
})

const remainingSeconds = computed(() => {
  const st = props.state
  if (!st) return 0
  if (st.kind === 'workday_begins' || st.kind === 'achtung_security') {
    return Math.ceil(st.phaseRemainingMs / 1000)
  }
  return Math.ceil(st.remainingMs / 1000)
})

function playerName(id?: string | null): string {
  if (!id) return '—'
  return props.allPlayerNamesById[id] || id.slice(0, 8)
}

function getDisguiseLabel(playerId: string): string {
  if (props.state?.kind !== 'achtung_security') return ''
  const dId = props.state.disguiseByPlayerId[playerId] ?? 'office_chair'
  return PROP_DISGUISES.find(d => d.id === dId)?.name ?? 'Bürostuhl'
}

/**
 * Local Splitscreen fairness curtain for "Achtung! Security":
 * - During HIDE phase: Security Guard's quadrant is blacked out ("WEGSCHAUEN!").
 * - During SEEK phase: Locked/hidden props' quadrants are blacked out so Security can't screen-peek!
 */
function getLocalSecurityBlackout(playerId: string): { title: string, subtitle: string } | null {
  if (props.isOnlineMode || props.players.length <= 1 || props.state?.kind !== 'achtung_security') {
    return null
  }
  const st = props.state
  if (st.phase === 'hide' && st.guardId === playerId) {
    return {
      title: '🙈 WEGSCHAUEN! SECURITY BLIND!',
      subtitle: `Alle anderen verstecken sich als Möbel... (${Math.ceil(st.phaseRemainingMs / 1000)}s)`
    }
  }
  if (st.phase === 'seek' && st.guardId !== playerId && st.lockedByPlayerId[playerId] && !st.caughtIds.includes(playerId)) {
    return {
      title: '🪑 GETARNT & VERSTECKT',
      subtitle: 'Screen verdeckt damit Security nicht spickt! (E/Enter zum Entsperren & Wegrennen)'
    }
  }
  return null
}

function isSecurityGuard(playerId: string): boolean {
  return props.state?.kind === 'achtung_security' && props.state.guardId === playerId
}

function isPlayerOut(playerId: string): boolean {
  const st = props.state
  if (!st) return false
  if (st.kind === 'workday_begins' || st.kind === 'le_sumo') return !st.aliveIds.includes(playerId)
  if (st.kind === 'achtung_security') return st.caughtIds.includes(playerId)
  return false
}
</script>

<template>
  <div class="relative flex h-screen w-full flex-col overflow-hidden bg-[#0b0e1f]">
    <!-- TOP MINIGAME TELEMETRY BAR -->
    <header class="relative z-50 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#04060f] bg-[#0e1228] px-3 py-2 shadow-[0_4px_0_#04060f]">
      <div class="flex items-center gap-2.5">
        <span
          class="-skew-x-10 border-2 border-[#04060f] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-wider text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f]"
          :style="{ backgroundColor: modeDef.accent }"
        >
          <span class="inline-flex skew-x-10 items-center gap-1">
            <UIcon
              :name="modeDef.icon"
              class="size-3.5"
            />
            {{ modeDef.name }}
          </span>
        </span>
        <span class="font-display hidden text-lg font-black tracking-wide text-white uppercase italic sm:inline">
          {{ courseName }}
        </span>
      </div>

      <!-- Center Live Objective Status -->
      <div
        v-if="state"
        class="flex items-center gap-3 border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-1"
      >
        <span class="font-mono-num text-base font-black text-[#ffd60a]">
          {{ remainingSeconds }}s
        </span>

        <span
          v-if="state.kind === 'workday_begins'"
          class="font-mono text-[11px] font-black uppercase"
          :class="state.phase === 'scramble' ? 'text-[#00e5ff]' : 'text-slate-200'"
        >
          R{{ state.round }} &bull;
          {{ state.phase === 'scramble' ? `${state.desks.length} PC-Plätze aktiv!` : state.phase === 'music' ? 'Musik läuft...' : 'Auswertung...' }}
          &bull; {{ state.aliveIds.length }} im Spiel
        </span>

        <span
          v-else-if="state.kind === 'achtung_security'"
          class="font-mono text-[11px] font-black uppercase"
          :class="state.phase === 'hide' ? 'text-[#4ade80]' : 'text-[#f97316]'"
        >
          {{ state.phase === 'hide' ? 'VERSTECK-PHASE' : 'SECURITY RUNDGANG' }}
          &bull; Erwischt: {{ state.caughtIds.length }}
        </span>

        <span
          v-else-if="state.kind === 'hiwi_delivery'"
          class="flex items-center gap-2 font-mono text-[11px] font-black uppercase"
        >
          <span
            class="border border-[#04060f] px-1.5 py-0.5 text-[10px]"
            :class="state.officeOpen ? 'bg-[#4ade80] text-[#090b1a]' : 'bg-[#ff2e63] text-white'"
          >
            {{ state.officeOpen ? `SPRECHSTUNDE: ${state.officeRoomName}` : 'IM MEETING!' }} ({{ Math.ceil(state.officeTimerMs / 1000) }}s)
          </span>
          <span class="text-[#38bdf8]">
            VISION PRO: {{ state.carrierId ? playerName(state.carrierId) : state.pickupRoomName }}
          </span>
        </span>

        <span
          v-else-if="state.kind === 'ects_jagd'"
          class="font-mono text-[11px] font-black uppercase"
        >
          <span class="text-[#a855f7]">2× BAFÖG-HOTSPOT: {{ state.hotspotRoomName || '—' }}</span>
          <span class="ml-1.5 text-slate-400">({{ Math.ceil(state.hotspotRemainingMs / 1000) }}s)</span>
        </span>

        <span
          v-else-if="state.kind === 'le_sumo'"
          class="font-mono text-[11px] font-black uppercase"
        >
          <span class="text-[#4ade80]">Runde {{ state.round }}/{{ state.maxRounds }}</span>
          <span class="mx-1.5 text-slate-500">&bull;</span>
          <span class="text-[#ff2e63]">Ring {{ state.ringRadius.toFixed(1) }}m</span>
          <span class="mx-1.5 text-slate-500">&bull;</span>
          <span class="text-white">{{ state.aliveIds.length }} übrig</span>
        </span>
      </div>

      <!-- Right Controls -->
      <div class="flex items-center gap-1.5">
        <ClientOnly>
          <AudioSettingsPopover />
          <GameSettingsPopover />
        </ClientOnly>
        <button
          v-if="!isOnlineMode"
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#00e5ff] px-2.5 py-1 font-mono text-[10px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f]"
          @click="emit('restart')"
        >
          Restart
        </button>
        <button
          v-else-if="isHost"
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2.5 py-1 font-mono text-[10px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f]"
          @click="emit('returnLobby')"
        >
          Lobby
        </button>
        <button
          type="button"
          class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-1 font-mono text-[10px] font-black text-white uppercase shadow-[2px_2px_0_#04060f]"
          @click="emit('exit')"
        >
          {{ isOnlineMode ? 'Leave' : 'Exit' }}
        </button>
      </div>
    </header>

    <!-- 3D VIEWPORT + PER-PLAYER QUADRANT HUD OVERLAYS -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <slot />

      <!-- Matching 1P / 2-4P Splitscreen Overlay -->
      <div class="pointer-events-none absolute inset-0 z-30">
        <div
          class="grid h-full w-full"
          :class="gridClass"
        >
          <div
            v-for="p in players"
            :key="`mg-hud-${p.id}`"
            class="relative overflow-hidden"
            :class="players.length > 1 ? 'border-2 border-[#04060f]' : ''"
          >
            <!-- Local Splitscreen Anti-Peek Blackout Curtain for Achtung! Security -->
            <div
              v-if="getLocalSecurityBlackout(p.id)"
              class="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#060812] p-6 text-center"
            >
              <div class="border-4 border-[#ffd60a] bg-[#0e1228] px-6 py-4 shadow-[8px_8px_0_#ff2e63]">
                <p class="font-display text-3xl font-black tracking-wider text-[#ffd60a] uppercase italic">
                  {{ getLocalSecurityBlackout(p.id)!.title }}
                </p>
                <p class="mt-2 font-mono text-xs font-bold text-slate-200">
                  {{ getLocalSecurityBlackout(p.id)!.subtitle }}
                </p>
              </div>
            </div>

            <!-- Online / Solo Security Blindfold Curtain during Hide Phase -->
            <div
              v-else-if="state?.kind === 'achtung_security' && state.phase === 'hide' && state.guardId === p.id"
              class="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#060812]/96 p-6 text-center"
            >
              <div class="border-4 border-[#f97316] bg-[#0e1228] px-8 py-5 shadow-[8px_8px_0_#04060f]">
                <p class="font-display text-4xl font-black tracking-wider text-[#f97316] uppercase italic">
                  🙈 DU BIST SECURITY — AUGEN ZU!
                </p>
                <p class="mt-2 font-mono text-sm font-bold text-slate-200">
                  Die Büro-Props verstecken sich noch {{ Math.ceil(state.phaseRemainingMs / 1000) }}s...
                </p>
              </div>
            </div>

            <!-- First-Person Security Guard Crosshair & Stun Overlay -->
            <div
              v-if="isSecurityGuard(p.id) && state?.kind === 'achtung_security' && state.phase === 'seek'"
              class="absolute inset-0 flex items-center justify-center"
            >
              <div class="relative flex size-8 items-center justify-center">
                <span class="h-0.5 w-5 bg-[#ffd60a] shadow-[0_0_4px_#04060f]" />
                <span class="absolute h-5 w-0.5 bg-[#ffd60a] shadow-[0_0_4px_#04060f]" />
                <span class="absolute size-2 rounded-full border-2 border-[#04060f] bg-white" />
              </div>
              <div
                v-if="state.guardStunMs > 0"
                class="absolute top-1/2 mt-10 border-2 border-[#04060f] bg-[#ff2e63] px-3 py-1 font-mono text-xs font-black text-white uppercase shadow-[3px_3px_0_#04060f]"
              >
                NUR EIN STUHL! KURZ BETÄUBT...
              </div>
            </div>

            <!-- Dramatic Ring-Out / K.O. Death Animation Flash OR Live Survivor Spectator Switcher -->
            <div
              v-if="isPlayerOut(p.id) && spectateByPlayerId[p.id]?.deathAnimActive"
              class="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-[#ff2e63]/20"
            >
              <div class="-skew-x-10 animate-bounce border-4 border-[#04060f] bg-[#ff2e63] px-7 py-3 text-center shadow-[8px_8px_0_#ffd60a]">
                <div class="font-display skew-x-10 text-4xl font-black tracking-wider text-white uppercase italic sm:text-5xl">
                  {{ gameMode === 'le_sumo' ? '💥 RING-OUT!' : state?.kind === 'achtung_security' ? '🚨 ERWISCHT!' : '💀 RAUS!' }}
                </div>
                <div class="skew-x-10 font-mono text-[11px] font-black tracking-widest text-[#ffd60a] uppercase">
                  Wechsle zu Live-Kamera...
                </div>
              </div>
            </div>

            <div
              v-else-if="isPlayerOut(p.id)"
              class="pointer-events-auto absolute bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 border-2 border-[#04060f] bg-[#0e1228]/95 px-3 py-1.5 shadow-[4px_4px_0_#04060f]"
            >
              <button
                v-if="(spectateByPlayerId[p.id]?.aliveCount ?? 0) > 1"
                type="button"
                class="flex size-6 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#161d3d] text-[#00e5ff] transition hover:border-[#ffd60a] hover:text-[#ffd60a]"
                title="Previous survivor (A / Left)"
                @click="emit('cycleSpectate', { playerId: p.id, dir: -1 })"
              >
                <UIcon
                  name="i-lucide-chevron-left"
                  class="size-4"
                />
              </button>

              <div class="flex items-center gap-1.5 px-1 text-center leading-tight">
                <UIcon
                  name="i-lucide-eye"
                  class="size-3.5 shrink-0 text-[#00e5ff]"
                />
                <span class="font-mono text-[10px] font-black tracking-wider text-slate-400 uppercase">
                  {{ spectateByPlayerId[p.id]?.targetName ? 'ZUSCHAUEN:' : 'ARENA-CAM' }}
                </span>
                <span
                  v-if="spectateByPlayerId[p.id]?.targetName"
                  class="font-display text-base font-black tracking-wide text-[#ffd60a] uppercase italic"
                >
                  {{ spectateByPlayerId[p.id]!.targetName }}
                </span>
              </div>

              <button
                v-if="(spectateByPlayerId[p.id]?.aliveCount ?? 0) > 1"
                type="button"
                class="flex size-6 cursor-pointer items-center justify-center border border-[#2b3663] bg-[#161d3d] text-[#00e5ff] transition hover:border-[#ffd60a] hover:text-[#ffd60a]"
                title="Next survivor (D / Right)"
                @click="emit('cycleSpectate', { playerId: p.id, dir: 1 })"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4"
                />
              </button>

              <span
                v-if="(spectateByPlayerId[p.id]?.aliveCount ?? 0) > 1"
                class="hidden border-l border-[#2b3663] pl-2 font-mono text-[9px] font-bold text-slate-400 uppercase sm:inline"
              >
                A / D
              </span>
            </div>

            <!-- Top-Left Player Score / Role Card -->
            <div class="absolute top-3 left-3 flex items-center gap-2 border-2 border-[#04060f] bg-[#0e1228]/92 px-2.5 py-1.5 shadow-[3px_3px_0_#04060f]">
              <img
                :src="getAvatarFace(p.avatar.faceId).texture"
                :alt="p.name"
                class="size-7 border border-[#04060f] object-cover"
              >
              <div class="leading-tight">
                <div class="font-display text-base font-black text-white uppercase italic">
                  {{ p.name }}
                </div>
                <div class="font-mono text-[10px] font-black uppercase">
                  <span
                    v-if="state?.kind === 'achtung_security'"
                    :class="isSecurityGuard(p.id) ? 'text-[#f97316]' : 'text-[#4ade80]'"
                  >
                    {{ isSecurityGuard(p.id) ? 'SECURITY GUARD (1ST PERSON)' : `PROP: ${getDisguiseLabel(p.id)} ${state.lockedByPlayerId[p.id] ? '🔒' : ''}` }}
                  </span>
                  <span
                    v-else-if="state?.kind === 'ects_jagd'"
                    class="text-[#facc15]"
                  >
                    {{ state.scoresByPlayerId[p.id] ?? 0 }} ECTS
                  </span>
                  <span
                    v-else-if="state?.kind === 'hiwi_delivery'"
                    class="text-[#38bdf8]"
                  >
                    {{ state.scoresByPlayerId[p.id] ?? 0 }} Pkt ({{ state.deliveriesByPlayerId[p.id] ?? 0 }}×)
                  </span>
                  <span
                    v-else-if="state?.kind === 'le_sumo'"
                    class="text-[#4ade80]"
                  >
                    {{ state.roundWinsByPlayerId[p.id] ?? 0 }} Siege &bull; {{ state.koCountByPlayerId[p.id] ?? 0 }} KO
                  </span>
                  <span
                    v-else-if="state?.kind === 'workday_begins'"
                    class="text-[#00e5ff]"
                  >
                    {{ state.roundsSurvivedById[p.id] ?? 0 }} Runden überlebt
                  </span>
                </div>
              </div>
            </div>

            <!-- Bottom-Left Context Controls Hint (hidden when dead so spectator bar stays clean) -->
            <div
              v-if="!isPlayerOut(p.id)"
              class="absolute bottom-3 left-3 flex flex-wrap items-center gap-2 border-2 border-[#2b3663] bg-[#0e1228]/92 px-3 py-1 font-mono text-[10px] font-bold text-slate-200 shadow-[3px_3px_0_#04060f]"
            >
              <template v-if="isSecurityGuard(p.id)">
                <span><strong class="text-[#ffd60a]">WASD</strong> Walk</span>
                <span><strong class="text-[#00e5ff]">Maus / Q E</strong> Look</span>
                <span><strong class="text-[#ff2e63]">Klick / F / E</strong> GRAB!</span>
              </template>
              <template v-else-if="gameMode === 'achtung_security'">
                <span><strong class="text-[#ffd60a]">WASD</strong> Bewegen</span>
                <span><strong class="text-[#4ade80]">E / Enter</strong> Tarnen (Lock)</span>
                <span><strong class="text-[#00e5ff]">C / F</strong> Prop wechseln</span>
              </template>
              <template v-else-if="gameMode === 'le_sumo'">
                <span><strong class="text-[#ffd60a]">WASD</strong> Drive</span>
                <span>
                  <strong class="text-[#ff2e63]">E / Shift</strong>
                  {{ (state?.kind === 'le_sumo' && (state.dashCooldownMsByPlayerId[p.id] ?? 0) > 0) ? `Dash (${((state.dashCooldownMsByPlayerId[p.id] ?? 0) / 1000).toFixed(1)}s)` : 'RAMMBOCK DASH READY!' }}
                </span>
              </template>
              <template v-else>
                <span><strong class="text-[#ffd60a]">WASD</strong> Drive</span>
                <span><strong class="text-[#00e5ff]">Space</strong> Drift</span>
              </template>
            </div>
          </div>
        </div>
      </div>

      <!-- Top-Center Live Action Banner -->
      <div
        v-if="state?.bannerText && !countdownLabel"
        class="pointer-events-none absolute top-16 left-1/2 z-40 -translate-x-1/2"
      >
        <div class="font-display -skew-x-8 border-2 border-[#04060f] bg-[#ffd60a] px-5 py-1 text-center text-lg font-black tracking-wider text-[#090b1a] uppercase italic shadow-[5px_5px_0_#04060f]">
          <span class="inline-block skew-x-8">{{ state.bannerText }}</span>
        </div>
      </div>

      <!-- Event Feed -->
      <RaceEventFeed :events="raceEvents" />

      <!-- 3-2-1-GO Countdown -->
      <div
        v-if="countdownLabel"
        class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center"
      >
        <div class="font-display -skew-x-10 border-4 border-[#04060f] bg-[#ffd60a] px-14 py-5 text-center text-7xl font-black tracking-wider text-[#090b1a] uppercase italic shadow-[10px_10px_0_#ff2e63]">
          <span class="inline-block skew-x-10">{{ countdownLabel }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
