<script setup lang="ts">
import { TresCanvas } from '@tresjs/core'
import KartPreview from '~/components/Kart/KartPreview.client.vue'
import {
  AVATAR_FACES,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type { CarData } from '~/types/car'
import { formatRaceTime, ordinal } from '~/types/race'
import type { RoomPlayerInfo } from '~/types/race'

defineProps<{
  sessionName: string
  courseName: string
  totalLaps: number
  standings: RoomPlayerInfo[]
  previewCarData: CarData
  selectedAvatar: AvatarSelection
}>()

const emit = defineEmits<{
  'select-face': [faceId: string, ev: MouseEvent]
  'select-suit': [comboId: string, ev: MouseEvent]
  'leave': []
}>()
</script>

<template>
  <div class="flex min-h-screen flex-col items-center justify-center px-5 py-10">
    <div class="party-card-yellow w-full max-w-4xl overflow-hidden">
      <div class="party-rainbow-bar h-2 w-full" />

      <div class="border-b-2 border-[#2b3663] px-6 py-5 text-center">
        <span class="inline-block border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-widest text-white uppercase shadow-[3px_3px_0_#04060f]">
          Race In Progress
        </span>
        <h1 class="font-display mt-2 text-4xl font-black tracking-wide text-white uppercase italic">
          Next Round Starting Soon
        </h1>
        <p class="mt-1 text-sm font-semibold text-[#00e5ff]">
          {{ sessionName }} &middot; {{ courseName }}
        </p>
      </div>

      <div class="grid gap-6 p-6 md:grid-cols-2">
        <!-- Live Standings -->
        <div class="space-y-2.5">
          <h2 class="font-mono text-[11px] font-extrabold tracking-widest text-[#ffd60a] uppercase">
            Live Order ({{ totalLaps }} Laps)
          </h2>
          <div
            v-for="(racer, idx) in standings"
            :key="racer.id"
            class="party-subcard flex items-center justify-between px-3 py-2 text-sm"
          >
            <div class="flex items-center gap-2.5">
              <span class="font-display w-7 text-base font-black text-[#ffd60a]">
                {{ ordinal(idx + 1) }}
              </span>
              <img
                :src="getAvatarFace(racer.avatar.faceId).texture"
                :alt="racer.avatar.faceId"
                class="size-6 border border-[#04060f] object-cover"
              >
              <span class="font-bold text-white">{{ racer.name }}</span>
            </div>
            <span class="font-mono-num text-xs font-bold text-[#00e5ff]">
              {{
                racer.race?.finished
                  ? formatRaceTime(racer.race.finishTimeMs)
                  : `LAP ${racer.race?.lap || 1}/${totalLaps}`
              }}
            </span>
          </div>
        </div>

        <!-- Next-Round Kart Preview + Pickers -->
        <div class="space-y-3">
          <div class="h-48 overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f]">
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
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-for="face in AVATAR_FACES"
              :key="`wait-face-${face.id}`"
              type="button"
              data-gp-item
              :aria-label="face.name"
              class="roster-tile size-11 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
              :class="
                selectedAvatar.faceId === face.id
                  ? 'roster-tile-active border-[#ffd60a]'
                  : 'border-[#2b3663] opacity-85'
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
              :class="selectedAvatar.suitComboId === combo.id ? 'suit-chip-active' : 'opacity-85'"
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

      <div class="flex justify-end border-t-2 border-[#2b3663] bg-[#0e1228] px-6 py-3">
        <button
          type="button"
          data-gp-item
          data-gp-default="true"
          class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-4 py-1.5 text-xs font-black tracking-wider text-white uppercase shadow-[3px_3px_0_#04060f] hover:bg-[#ff4778]"
          @click="emit('leave')"
        >
          Leave Party
        </button>
      </div>
    </div>
  </div>
</template>
