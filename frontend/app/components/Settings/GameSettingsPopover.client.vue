<script setup lang="ts">
import { ref } from 'vue'
import { useUserSettings } from '~/composables/useUserSettings'
import type { ColorThemeId } from '~/composables/useUserSettings'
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
  themes,
  theme,
  showMinimap,
  showEventFeed,
  speedUnit,
  cameraShake,
  cameraFov,
  rumbleEnabled,
  reducedFlash,
  setTheme,
  setCameraShake,
  setCameraFov,
  setSpeedUnit,
  resetAllSettings
} = useUserSettings()

const { playUiSelect, playUiTab, playUiBack } = useRaceAudio()

const activeTab = ref<'theme' | 'gameplay'>('theme')

const SHAKE_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: 'Mild', value: 0.5 },
  { label: 'Full', value: 1 }
] as const

function pickTheme(id: ColorThemeId) {
  setTheme(id)
  playUiSelect()
}

function handleReset() {
  resetAllSettings()
  playUiBack()
}
</script>

<template>
  <UPopover
    :content="{ align: 'end', sideOffset: 8 }"
    :ui="{
      content: 'z-[80] w-84 border-2 border-[#00e5ff] bg-[#131832] p-0 shadow-[6px_6px_0_#04060f]'
    }"
  >
    <button
      type="button"
      data-gp-item
      class="flex cursor-pointer items-center gap-1.5 border-2 transition"
      :class="
        props.compact
          ? 'border-[#2b3663] bg-[#131832] px-2 py-1 text-white shadow-[2px_2px_0_#04060f] hover:border-[#00e5ff]'
          : 'border-[#2b3663] bg-[#161d3d] px-2.5 py-1.5 text-white shadow-[3px_3px_0_#04060f] hover:-translate-y-0.5 hover:border-[#00e5ff]'
      "
      title="Settings (Color Themes, HUD, Camera & Comfort)"
    >
      <UIcon
        name="i-lucide-settings"
        :class="props.compact ? 'size-3.5' : 'size-4'"
        class="shrink-0"
      />
      <span
        v-if="!props.compact"
        class="hidden font-mono text-[10px] font-black tracking-wider uppercase sm:inline"
      >
        Settings
      </span>
    </button>

    <template #content>
      <div class="p-3.5 text-slate-100 select-none">
        <!-- Popover Header + Tab Switcher -->
        <div class="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-settings"
              class="size-4 text-[#00e5ff]"
            />
            <span class="font-display text-base font-extrabold tracking-wider text-white uppercase italic">
              Settings
            </span>
          </div>

          <div class="flex items-center gap-1">
            <button
              type="button"
              class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase transition"
              :class="
                activeTab === 'theme'
                  ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                  : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
              "
              @click="playUiTab(); activeTab = 'theme'"
            >
              Themes
            </button>
            <button
              type="button"
              class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase transition"
              :class="
                activeTab === 'gameplay'
                  ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
                  : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
              "
              @click="playUiTab(); activeTab = 'gameplay'"
            >
              Gameplay
            </button>
          </div>
        </div>

        <!-- TAB 1: COLOR THEMES -->
        <div
          v-if="activeTab === 'theme'"
          class="space-y-3"
        >
          <div class="grid grid-cols-2 gap-2">
            <button
              v-for="t in themes"
              :key="t.id"
              type="button"
              class="flex cursor-pointer flex-col border-2 p-2 text-left transition"
              :class="
                theme === t.id
                  ? 'border-[#ffd60a] bg-[#1a2246] shadow-[3px_3px_0_#04060f]'
                  : 'border-[#2b3663] bg-[#0c1024] hover:border-[#00e5ff]'
              "
              @click="pickTheme(t.id)"
            >
              <!-- 4-swatch theme preview bar (uses raw colors unaffected by theme overrides) -->
              <div class="mb-2 flex h-5 w-full overflow-hidden border border-black/40">
                <span
                  v-for="(col, idx) in t.swatches"
                  :key="`${t.id}-sw-${idx}`"
                  class="flex-1"
                  :style="{ backgroundColor: col }"
                />
              </div>

              <div class="flex items-center justify-between gap-1">
                <span class="font-display truncate text-sm leading-tight font-black tracking-wide text-white uppercase italic">
                  {{ t.name }}
                </span>
                <UIcon
                  v-if="theme === t.id"
                  name="i-lucide-check"
                  class="size-3.5 shrink-0 text-[#ffd60a]"
                />
              </div>
              <div class="mt-0.5 flex items-center justify-between gap-1">
                <span class="truncate font-mono text-[9px] font-bold text-slate-400">
                  {{ t.subtitle }}
                </span>
                <span class="shrink-0 font-mono text-[8px] font-black text-slate-400 uppercase">
                  {{ t.isLight ? 'Light' : 'Dark' }}
                </span>
              </div>
            </button>
          </div>

          <p class="font-mono text-[10px] text-slate-400">
            Themes apply live across menus, lobbies &amp; race HUDs and are saved automatically.
          </p>
        </div>

        <!-- TAB 2: GAMEPLAY, HUD & COMFORT -->
        <div
          v-else
          class="space-y-3"
        >
          <!-- HUD Toggles -->
          <div class="space-y-2">
            <div class="font-mono text-[9px] font-black tracking-widest text-[#00e5ff] uppercase">
              HUD &amp; Display
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Track Minimap
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Show live spline radar in races
                </div>
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="showMinimap"
                class="settings-switch"
                :class="showMinimap ? 'settings-switch-on' : 'settings-switch-off'"
                @click="playUiSelect(); showMinimap = !showMinimap"
              >
                <span
                  class="settings-switch-thumb"
                  :class="showMinimap ? 'translate-x-4' : 'translate-x-0'"
                />
              </button>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Live Event Ticker
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Overtake trash-talk &amp; item alerts
                </div>
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="showEventFeed"
                class="settings-switch"
                :class="showEventFeed ? 'settings-switch-on' : 'settings-switch-off'"
                @click="playUiSelect(); showEventFeed = !showEventFeed"
              >
                <span
                  class="settings-switch-thumb"
                  :class="showEventFeed ? 'translate-x-4' : 'translate-x-0'"
                />
              </button>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Speed Unit
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Speedometer display units
                </div>
              </div>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase"
                  :class="speedUnit === 'kmh' ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]' : 'border-[#2b3663] bg-[#0c1024] text-slate-300'"
                  @click="playUiSelect(); setSpeedUnit('kmh')"
                >
                  KM/H
                </button>
                <button
                  type="button"
                  class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase"
                  :class="speedUnit === 'mph' ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]' : 'border-[#2b3663] bg-[#0c1024] text-slate-300'"
                  @click="playUiSelect(); setSpeedUnit('mph')"
                >
                  MPH
                </button>
              </div>
            </div>
          </div>

          <!-- Camera & Comfort -->
          <div class="space-y-2 border-t border-white/10 pt-2.5">
            <div class="font-mono text-[9px] font-black tracking-widest text-[#ffd60a] uppercase">
              Camera &amp; Comfort
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Camera Shake
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Boost, off-road &amp; impact rumble
                </div>
              </div>
              <div class="flex items-center gap-1">
                <button
                  v-for="opt in SHAKE_OPTIONS"
                  :key="opt.label"
                  type="button"
                  class="cursor-pointer border px-1.5 py-0.5 font-mono text-[10px] font-black uppercase"
                  :class="
                    Math.abs(cameraShake - opt.value) < 0.05
                      ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
                      : 'border-[#2b3663] bg-[#0c1024] text-slate-300'
                  "
                  @click="playUiSelect(); setCameraShake(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Camera FOV
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Normal or Wide pro-racer view
                </div>
              </div>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase"
                  :class="cameraFov === 'normal' ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]' : 'border-[#2b3663] bg-[#0c1024] text-slate-300'"
                  @click="playUiSelect(); setCameraFov('normal')"
                >
                  Normal
                </button>
                <button
                  type="button"
                  class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase"
                  :class="cameraFov === 'wide' ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]' : 'border-[#2b3663] bg-[#0c1024] text-slate-300'"
                  @click="playUiSelect(); setCameraFov('wide')"
                >
                  Wide
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Controller Rumble
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Gamepad vibration on drifts &amp; hits
                </div>
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="rumbleEnabled"
                class="settings-switch"
                :class="rumbleEnabled ? 'settings-switch-on' : 'settings-switch-off'"
                @click="playUiSelect(); rumbleEnabled = !rumbleEnabled"
              >
                <span
                  class="settings-switch-thumb"
                  :class="rumbleEnabled ? 'translate-x-4' : 'translate-x-0'"
                />
              </button>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="leading-tight">
                <div class="text-xs font-bold text-white">
                  Reduced Flash Effects
                </div>
                <div class="font-mono text-[9px] text-slate-400">
                  Softens Projector &amp; impact flashes
                </div>
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="reducedFlash"
                class="settings-switch"
                :class="reducedFlash ? 'settings-switch-on' : 'settings-switch-off'"
                @click="playUiSelect(); reducedFlash = !reducedFlash"
              >
                <span
                  class="settings-switch-thumb"
                  :class="reducedFlash ? 'translate-x-4' : 'translate-x-0'"
                />
              </button>
            </div>
          </div>

          <!-- Footer Reset -->
          <div class="flex justify-end border-t border-white/10 pt-2">
            <button
              type="button"
              class="cursor-pointer border border-[#2b3663] bg-[#0c1024] px-2.5 py-1 font-mono text-[10px] font-black text-slate-300 uppercase transition hover:border-[#ff2e63] hover:text-[#ff2e63]"
              @click="handleReset"
            >
              Reset Defaults
            </button>
          </div>
        </div>
      </div>
    </template>
  </UPopover>
</template>

<style scoped>
.settings-switch {
  position: relative;
  display: inline-flex;
  height: 18px;
  width: 34px;
  flex-shrink: 0;
  align-items: center;
  border-radius: 9999px;
  padding: 2px;
  transition: background-color 140ms ease;
  cursor: pointer;
}
.settings-switch-on {
  background-color: var(--th-primary, #ffd60a);
}
.settings-switch-off {
  background-color: rgba(148, 163, 184, 0.3);
}
.settings-switch-thumb {
  display: block;
  height: 14px;
  width: 14px;
  border-radius: 9999px;
  background-color: var(--th-primary-ink, #090b1a);
  transition: transform 140ms ease;
}
</style>
