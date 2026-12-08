<script setup lang="ts">
import { computed } from 'vue'
import { getAvatarFace } from '~/types/avatar'
import { formatRaceTime, ordinal } from '~/types/race'
import type { LeaderboardResponse } from '~/types/race'

interface CourseSummary {
  id: string
  name: string
  laps: number
}

const props = withDefaults(
  defineProps<{
    leaderboard: LeaderboardResponse | null
    leaderboardTab: 'overall' | 'tracks'
    courseFilter: string
    availableCourses: CourseSummary[]
    courseNameById: (id?: string | null) => string
    isGamepadConnected: boolean
    compact?: boolean
  }>(),
  {
    compact: false
  }
)

const emit = defineEmits<{
  'update:leaderboardTab': [tab: 'overall' | 'tracks']
  'update:courseFilter': [courseId: string]
  'refresh': []
}>()

const activeTrack = computed(() => {
  if (!props.leaderboard?.tracks) return null
  return props.leaderboard.tracks[props.courseFilter] ?? null
})

function rankAccentClass(rank: number): string {
  if (rank === 1) return 'bg-[#ffd60a] text-[#090b1a] border border-[#04060f]'
  if (rank === 2) return 'bg-[#00e5ff] text-[#090b1a] border border-[#04060f]'
  if (rank === 3) return 'bg-[#ff2e63] text-white border border-[#04060f]'
  return 'bg-[#1a2244] text-slate-200 border border-[#2b3663]'
}
</script>

<template>
  <section
    data-anim-item
    :class="compact ? 'party-card p-4' : 'party-card-cyan flex-1 p-5'"
  >
    <div
      class="flex flex-wrap items-center justify-between gap-3"
      :class="compact ? 'mb-3' : 'mb-5 border-b-2 border-[#2b3663] pb-4'"
    >
      <div class="flex items-center gap-3">
        <h2
          class="font-display font-black tracking-wider text-white uppercase italic"
          :class="compact ? 'text-2xl' : 'text-3xl'"
        >
          {{ compact ? 'Overall Best' : 'Global Standings' }}
        </h2>

        <div
          v-if="!compact"
          class="flex items-center gap-1.5"
        >
          <button
            type="button"
            data-gp-item
            data-gp-default="true"
            class="cursor-pointer border-2 px-3 py-1 text-xs font-black tracking-wider uppercase transition"
            :class="
              leaderboardTab === 'overall'
                ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
            "
            @click="emit('update:leaderboardTab', 'overall')"
          >
            Championship
          </button>
          <button
            type="button"
            data-gp-item
            class="cursor-pointer border-2 px-3 py-1 text-xs font-black tracking-wider uppercase transition"
            :class="
              leaderboardTab === 'tracks'
                ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
            "
            @click="emit('update:leaderboardTab', 'tracks')"
          >
            Track Records
          </button>
        </div>
      </div>

      <div
        v-if="compact"
        class="flex items-center gap-1.5"
      >
        <span
          v-if="isGamepadConnected"
          class="gp-glyph gp-bumper"
        >LB/RB</span>
        <button
          type="button"
          data-gp-item
          class="cursor-pointer border-2 px-2.5 py-1 text-xs font-black uppercase transition"
          :class="
            leaderboardTab === 'overall'
              ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
              : 'border-[#232d54] bg-[#0c1024] text-slate-300'
          "
          @click="emit('update:leaderboardTab', 'overall')"
        >
          Overall
        </button>
        <button
          type="button"
          data-gp-item
          class="cursor-pointer border-2 px-2.5 py-1 text-xs font-black uppercase transition"
          :class="
            leaderboardTab === 'tracks'
              ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
              : 'border-[#232d54] bg-[#0c1024] text-slate-300'
          "
          @click="emit('update:leaderboardTab', 'tracks')"
        >
          {{ courseNameById(courseFilter) }}
        </button>
      </div>

      <button
        v-else
        type="button"
        data-gp-item
        class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold uppercase"
        @click="emit('refresh')"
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
        :class="compact ? 'py-5 text-center text-xs text-slate-400' : 'py-16 text-center'"
      >
        <p class="font-display text-xl font-black tracking-wide text-slate-200 uppercase italic">
          No Races Recorded Yet
        </p>
        <p
          v-if="!compact"
          class="mt-1 text-xs text-slate-400"
        >
          Complete a race to claim the #1 spot.
        </p>
      </div>

      <div
        v-else
        class="overflow-x-auto"
      >
        <table class="w-full text-left text-sm">
          <thead class="border-b-2 border-[#2b3663] font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
            <tr>
              <th class="py-2 pr-3">Pos</th>
              <th class="py-2 pr-3">Driver</th>
              <th class="py-2 pr-3">Pts</th>
              <th class="py-2 pr-3">Wins</th>
              <th class="py-2 pr-3">Podiums</th>
              <th class="py-2">Races</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[#232d54]">
            <tr
              v-for="(row, idx) in leaderboard.overall"
              :key="row.username"
              data-anim-item
              class="transition hover:bg-[#1a2246]"
            >
              <td class="py-2.5 pr-3">
                <span
                  class="font-display inline-flex min-w-8 items-center justify-center px-2 py-0.5 text-sm font-black"
                  :class="rankAccentClass(idx + 1)"
                >
                  {{ ordinal(idx + 1) }}
                </span>
              </td>
              <td class="py-2.5 pr-3 font-extrabold text-white">
                <div class="flex items-center gap-2.5">
                  <img
                    :src="getAvatarFace(row.faceId).texture"
                    :alt="row.faceId"
                    class="border border-[#04060f] object-cover"
                    :class="compact ? 'size-6' : 'size-8 border-2'"
                  >
                  <span>{{ row.username }}</span>
                </div>
              </td>
              <td class="font-mono-num py-2.5 pr-3 font-black text-[#ffd60a]">
                {{ row.points }}
              </td>
              <td class="font-mono-num py-2.5 pr-3 font-bold text-white">
                {{ row.wins }}
              </td>
              <td class="font-mono-num py-2.5 pr-3 text-slate-300">
                {{ row.podiums }}
              </td>
              <td class="font-mono-num py-2.5 text-slate-400">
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
      class="space-y-4"
    >
      <div
        v-if="!compact"
        class="flex flex-wrap gap-2"
      >
        <button
          v-for="c in availableCourses"
          :key="c.id"
          type="button"
          data-gp-item
          class="cursor-pointer border-2 px-3 py-1.5 text-xs font-extrabold transition"
          :class="
            courseFilter === c.id
              ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
              : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff] hover:text-white'
          "
          @click="emit('update:courseFilter', c.id)"
        >
          {{ c.name }}
        </button>
      </div>

      <div
        v-if="!activeTrack || (!activeTrack.bestTimes.length && !activeTrack.bestLaps.length)"
        class="py-8 text-center text-sm text-slate-400"
      >
        No time records on {{ courseNameById(courseFilter) }} yet.
      </div>

      <div
        v-else
        class="grid gap-5 md:grid-cols-2"
      >
        <div>
          <h3 class="mb-2.5 font-mono text-[10px] font-extrabold tracking-widest text-[#ffd60a] uppercase">
            Fastest Race Times
          </h3>
          <div class="space-y-1.5">
            <div
              v-for="(entry, idx) in activeTrack.bestTimes"
              :key="`race-${entry.username}`"
              class="party-subcard flex items-center justify-between px-3 py-2 text-sm"
            >
              <div class="flex items-center gap-2.5">
                <span
                  class="font-display inline-flex w-8 justify-center py-0.5 text-xs font-black"
                  :class="rankAccentClass(idx + 1)"
                >
                  {{ ordinal(idx + 1) }}
                </span>
                <img
                  :src="getAvatarFace(entry.faceId).texture"
                  :alt="entry.faceId"
                  class="size-6 border border-[#04060f] object-cover"
                >
                <span class="font-bold text-white">{{ entry.username }}</span>
              </div>
              <span class="font-mono-num font-black text-[#ffd60a]">
                {{ formatRaceTime(entry.timeMs) }}
              </span>
            </div>
          </div>
        </div>

        <div>
          <h3 class="mb-2.5 font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase">
            Fastest Single Laps
          </h3>
          <div class="space-y-1.5">
            <div
              v-for="(entry, idx) in activeTrack.bestLaps"
              :key="`lap-${entry.username}`"
              class="party-subcard flex items-center justify-between px-3 py-2 text-sm"
            >
              <div class="flex items-center gap-2.5">
                <span
                  class="font-display inline-flex w-8 justify-center py-0.5 text-xs font-black"
                  :class="rankAccentClass(idx + 1)"
                >
                  {{ ordinal(idx + 1) }}
                </span>
                <img
                  :src="getAvatarFace(entry.faceId).texture"
                  :alt="entry.faceId"
                  class="size-6 border border-[#04060f] object-cover"
                >
                <span class="font-bold text-white">{{ entry.username }}</span>
              </div>
              <span class="font-mono-num font-black text-[#00e5ff]">
                {{ formatRaceTime(entry.timeMs) }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
