<script setup lang="ts">
import { computed } from 'vue'
import { useAudioSettings } from '~/composables/useAudioSettings'
import { useGameMusic } from '~/composables/useGameMusic'
import { useRaceAudio } from '~/composables/useRaceAudio'

const props = withDefaults(
  defineProps<{
    compact?: boolean
  }>(),
  {
    compact: false
  }
)

const {
  musicEnabled,
  musicVolume,
  sfxEnabled,
  sfxVolume,
  isAllMuted,
  toggleMusic,
  setMusicVolume,
  toggleSfx,
  setSfxVolume,
  toggleAllMute
} = useAudioSettings()

const {
  soundtracks,
  activeTrack,
  selectedSoundtrack,
  currentMode,
  isMusicPlaying,
  liveIsFinalLap,
  selectTrack,
  nextTrack,
  prevTrack
} = useGameMusic()
const { playUiMove } = useRaceAudio()

const musicPercent = computed(() => Math.round((musicEnabled.value ? musicVolume.value : 0) * 100))
const sfxPercent = computed(() => Math.round((sfxEnabled.value ? sfxVolume.value : 0) * 100))

const modeLabel = computed(() => {
  if (!musicEnabled.value || currentMode.value === 'off') return 'Off'
  if (liveIsFinalLap.value) return 'Final Lap!'
  switch (currentMode.value) {
    case 'race':
      return 'Race'
    case 'lobby':
      return 'Lobby'
    case 'countdown':
      return 'Grid'
    case 'finish':
      return 'Victory'
    default:
      return 'Menu'
  }
})

function onMusicSliderInput(e: Event) {
  const val = Number((e.target as HTMLInputElement).value)
  setMusicVolume(val / 100)
}

function onSfxSliderInput(e: Event) {
  const val = Number((e.target as HTMLInputElement).value)
  setSfxVolume(val / 100)
}

function onSfxSliderChange() {
  playUiMove()
}
</script>

<template>
  <UPopover
    :content="{ align: 'end', sideOffset: 8 }"
    :ui="{
      content: 'z-[80] w-80 rounded-md border border-white/15 bg-[#12151d]/96 p-0 shadow-[0_18px_50px_rgba(0,0,0,0.85)] backdrop-blur-md'
    }"
  >
    <button
      type="button"
      data-gp-item
      class="flex cursor-pointer items-center gap-1.5 rounded border transition"
      :class="
        props.compact
          ? 'border-white/10 bg-white/8 px-2 py-1 text-stone-200 hover:border-white/25 hover:bg-white/16'
          : 'border-white/10 bg-white/4 px-2 py-1.5 text-stone-300 hover:border-white/25 hover:text-white'
      "
      title="Audio settings (Music & Sounds)"
    >
      <UIcon
        :name="isAllMuted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
        :class="props.compact ? 'size-3.5' : 'size-4'"
        class="shrink-0"
      />
      <UIcon
        name="i-lucide-sliders-horizontal"
        :class="props.compact ? 'size-3' : 'size-3.5'"
        class="shrink-0 opacity-75"
      />
    </button>

    <template #content>
      <div class="p-3.5 text-stone-100 select-none">
        <!-- Header -->
        <div class="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-sliders-horizontal"
              class="size-3.5 text-[#f5b700]"
            />
            <span class="font-display text-base font-extrabold tracking-wider text-white uppercase italic">
              Audio Settings
            </span>
          </div>

          <button
            type="button"
            class="cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase transition"
            :class="
              isAllMuted
                ? 'border-red-500/50 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                : 'border-white/15 bg-white/5 text-stone-300 hover:border-white/30 hover:text-white'
            "
            @click="toggleAllMute"
          >
            {{ isAllMuted ? 'Unmute' : 'Mute All' }}
          </button>
        </div>

        <div class="space-y-3.5">
          <!-- Music Toggle + Slider -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <button
                type="button"
                class="flex cursor-pointer items-center gap-2 text-left transition"
                @click="toggleMusic"
              >
                <span
                  class="flex size-7 items-center justify-center rounded border transition"
                  :class="
                    musicEnabled
                      ? 'border-[#f5b700]/60 bg-[#f5b700]/15 text-[#f5b700]'
                      : 'border-white/10 bg-white/4 text-stone-500'
                  "
                >
                  <UIcon
                    :name="musicEnabled ? 'i-lucide-music' : 'i-lucide-music-2'"
                    class="size-3.5"
                  />
                </span>
                <div class="leading-tight">
                  <div class="text-xs font-bold tracking-wide text-stone-100 uppercase">
                    Music
                  </div>
                  <div class="flex items-center gap-1.5 font-mono text-[10px] tracking-wider uppercase">
                    <span
                      :class="
                        liveIsFinalLap
                          ? 'text-red-400'
                          : musicEnabled
                            ? 'text-[#f5b700]'
                            : 'text-stone-500'
                      "
                    >
                      {{ modeLabel }}
                    </span>
                    <span
                      v-if="isMusicPlaying && musicEnabled"
                      class="eq-bars inline-flex h-2.5 items-end gap-[2px]"
                    >
                      <span class="eq-bar eq-bar-1" />
                      <span class="eq-bar eq-bar-2" />
                      <span class="eq-bar eq-bar-3" />
                    </span>
                  </div>
                </div>
              </button>

              <div class="flex items-center gap-2">
                <span class="font-mono text-xs font-bold text-stone-300 tabular-nums">
                  {{ musicPercent }}%
                </span>
                <button
                  type="button"
                  role="switch"
                  :aria-checked="musicEnabled"
                  class="audio-switch"
                  :class="musicEnabled ? 'audio-switch-gold' : 'audio-switch-off'"
                  @click="toggleMusic"
                >
                  <span
                    class="audio-switch-thumb"
                    :class="musicEnabled ? 'translate-x-4' : 'translate-x-0'"
                  />
                </button>
              </div>
            </div>

            <input
              type="range"
              min="0"
              max="100"
              step="1"
              :value="musicPercent"
              class="audio-slider audio-slider-gold w-full"
              :style="{ '--pct': `${musicPercent}%` }"
              @input="onMusicSliderInput"
            >

            <!-- Live Soundtrack Jukebox Switcher -->
            <div class="rounded border border-white/10 bg-[#0b0e14] p-2">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded border border-white/10 bg-white/5 text-stone-300 transition hover:border-[#f5b700]/60 hover:text-white"
                  title="Previous soundtrack"
                  @click="prevTrack"
                >
                  <UIcon
                    name="i-lucide-chevron-left"
                    class="size-3.5"
                  />
                </button>

                <div class="min-w-0 flex-1 text-center leading-tight">
                  <div class="truncate text-xs font-bold text-amber-200">
                    {{ activeTrack.name }}
                  </div>
                  <div class="truncate font-mono text-[9px] tracking-wider text-stone-400 uppercase">
                    {{ selectedSoundtrack === 'auto' ? `Auto • ${activeTrack.subtitle}` : activeTrack.subtitle }}
                  </div>
                </div>

                <button
                  type="button"
                  class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded border border-white/10 bg-white/5 text-stone-300 transition hover:border-[#f5b700]/60 hover:text-white"
                  title="Next soundtrack"
                  @click="nextTrack"
                >
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="size-3.5"
                  />
                </button>
              </div>

              <div class="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  class="cursor-pointer truncate rounded border px-2 py-1 text-left font-mono text-[10px] font-bold tracking-wide uppercase transition"
                  :class="
                    selectedSoundtrack === 'auto'
                      ? 'border-[#f5b700] bg-[#f5b700]/18 text-[#f5b700]'
                      : 'border-white/8 bg-white/[0.03] text-stone-400 hover:border-white/20 hover:text-stone-200'
                  "
                  @click="selectTrack('auto')"
                >
                  Auto Mix
                </button>
                <button
                  v-for="track in soundtracks"
                  :key="track.id"
                  type="button"
                  class="cursor-pointer truncate rounded border px-2 py-1 text-left text-[10px] font-semibold transition"
                  :class="
                    selectedSoundtrack === track.id
                      ? 'border-[#f5b700] bg-[#f5b700]/18 text-amber-200'
                      : 'border-white/8 bg-white/[0.03] text-stone-400 hover:border-white/20 hover:text-stone-200'
                  "
                  :title="`${track.name} — ${track.subtitle}`"
                  @click="selectTrack(track.id)"
                >
                  {{ track.name }}
                </button>
              </div>
            </div>
          </div>

          <!-- Sounds (SFX) Toggle + Slider -->
          <div class="space-y-2 border-t border-white/8 pt-3">
            <div class="flex items-center justify-between gap-2">
              <button
                type="button"
                class="flex cursor-pointer items-center gap-2 text-left transition"
                @click="toggleSfx"
              >
                <span
                  class="flex size-7 items-center justify-center rounded border transition"
                  :class="
                    sfxEnabled
                      ? 'border-sky-400/60 bg-sky-400/15 text-sky-300'
                      : 'border-white/10 bg-white/4 text-stone-500'
                  "
                >
                  <UIcon
                    :name="sfxEnabled ? 'i-lucide-volume-2' : 'i-lucide-volume-x'"
                    class="size-3.5"
                  />
                </span>
                <div class="leading-tight">
                  <div class="text-xs font-bold tracking-wide text-stone-100 uppercase">
                    Sounds
                  </div>
                  <div class="font-mono text-[10px] tracking-wider text-stone-400 uppercase">
                    Engine &amp; FX
                  </div>
                </div>
              </button>

              <div class="flex items-center gap-2">
                <span class="font-mono text-xs font-bold text-stone-300 tabular-nums">
                  {{ sfxPercent }}%
                </span>
                <button
                  type="button"
                  role="switch"
                  :aria-checked="sfxEnabled"
                  class="audio-switch"
                  :class="sfxEnabled ? 'audio-switch-cyan' : 'audio-switch-off'"
                  @click="toggleSfx"
                >
                  <span
                    class="audio-switch-thumb"
                    :class="sfxEnabled ? 'translate-x-4' : 'translate-x-0'"
                  />
                </button>
              </div>
            </div>

            <input
              type="range"
              min="0"
              max="100"
              step="1"
              :value="sfxPercent"
              class="audio-slider audio-slider-cyan w-full"
              :style="{ '--pct': `${sfxPercent}%` }"
              @input="onSfxSliderInput"
              @change="onSfxSliderChange"
            >
          </div>
        </div>
      </div>
    </template>
  </UPopover>
</template>

<style scoped>
.audio-switch {
  position: relative;
  display: inline-flex;
  height: 18px;
  width: 34px;
  align-items: center;
  border-radius: 9999px;
  padding: 2px;
  transition: background-color 140ms ease;
  cursor: pointer;
}
.audio-switch-gold {
  background-color: #f5b700;
}
.audio-switch-cyan {
  background-color: #38bdf8;
}
.audio-switch-off {
  background-color: rgba(255, 255, 255, 0.16);
}
.audio-switch-thumb {
  display: block;
  height: 14px;
  width: 14px;
  border-radius: 9999px;
  background-color: #0d1017;
  transition: transform 140ms ease;
}

.audio-slider {
  -webkit-appearance: none;
  appearance: none;
  height: 6px;
  border-radius: 3px;
  outline: none;
  cursor: pointer;
}
.audio-slider-gold {
  background: linear-gradient(
    90deg,
    #f5b700 0%,
    #f5b700 var(--pct, 25%),
    rgba(255, 255, 255, 0.12) var(--pct, 25%),
    rgba(255, 255, 255, 0.12) 100%
  );
}
.audio-slider-cyan {
  background: linear-gradient(
    90deg,
    #38bdf8 0%,
    #38bdf8 var(--pct, 80%),
    rgba(255, 255, 255, 0.12) var(--pct, 80%),
    rgba(255, 255, 255, 0.12) 100%
  );
}
.audio-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  background: #f8fafc;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.65);
}
.audio-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  background: #f8fafc;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.65);
}

.eq-bar {
  width: 2px;
  background: #f5b700;
  border-radius: 1px;
  animation: eq-bounce 520ms ease-in-out infinite alternate;
}
.eq-bar-1 { height: 45%; animation-delay: 0ms; }
.eq-bar-2 { height: 100%; animation-delay: 140ms; }
.eq-bar-3 { height: 65%; animation-delay: 280ms; }

@keyframes eq-bounce {
  0% { transform: scaleY(0.35); }
  100% { transform: scaleY(1); }
}
</style>
