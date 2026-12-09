<script setup lang="ts">
import { ref, computed } from 'vue'
import { useAchievements } from '~/composables/useAchievements'
import {
  ACHIEVEMENT_CATEGORIES,
  DIFFICULTY_META
} from '~/types/achievements'
import type {
  AchievementCategory,
  AchievementDifficulty
} from '~/types/achievements'
import AchievementBadgeIcon from './AchievementBadgeIcon.client.vue'

const {
  catalog,
  profileId,
  unlockedMap,
  totalCount,
  unlockedCount,
  totalPoints,
  earnedPoints,
  completionPercent,
  isLoading,
  isModalOpen,
  getProgress,
  switchProfile,
  getShareLink,
  closeModal
} = useAchievements()

const selectedCategory = ref<'all' | AchievementCategory>('all')
const selectedDifficulty = ref<'all' | AchievementDifficulty>('all')
const statusFilter = ref<'all' | 'unlocked' | 'locked'>('all')

// Device Sync / Passport Transfer UI
const showSyncDrawer = ref(false)
const transferCodeInput = ref('')
const mergeOnSwitch = ref(true)
const syncFeedback = ref<{ ok: boolean, text: string } | null>(null)
const copiedState = ref<'none' | 'code' | 'link'>('none')

const filteredAchievements = computed(() => {
  return catalog
    .filter((a) => {
      if (selectedCategory.value !== 'all' && a.category !== selectedCategory.value) return false
      if (selectedDifficulty.value !== 'all' && a.difficulty !== selectedDifficulty.value) return false
      const isUnlocked = Boolean(unlockedMap.value[a.id])
      if (statusFilter.value === 'unlocked' && !isUnlocked) return false
      if (statusFilter.value === 'locked' && isUnlocked) return false
      return true
    })
    .sort((a, b) => {
      const aUnl = unlockedMap.value[a.id] ? 1 : 0
      const bUnl = unlockedMap.value[b.id] ? 1 : 0
      if (aUnl !== bUnl) return bUnl - aUnl
      return a.points - b.points
    })
})

function categoryUnlockedCount(cat: AchievementCategory): { unlocked: number, total: number } {
  const inCat = catalog.filter(a => a.category === cat)
  const unl = inCat.filter(a => Boolean(unlockedMap.value[a.id])).length
  return { unlocked: unl, total: inCat.length }
}

async function copyPassportCode() {
  if (!profileId.value) return
  try {
    await navigator.clipboard.writeText(profileId.value)
    copiedState.value = 'code'
    window.setTimeout(() => {
      if (copiedState.value === 'code') copiedState.value = 'none'
    }, 2200)
  } catch {
    // Ignore clipboard fallback
  }
}

async function copyTransferLink() {
  const link = getShareLink()
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
    copiedState.value = 'link'
    window.setTimeout(() => {
      if (copiedState.value === 'link') copiedState.value = 'none'
    }, 2200)
  } catch {
    // Ignore clipboard fallback
  }
}

async function handleSwitchProfile() {
  syncFeedback.value = null
  const res = await switchProfile(transferCodeInput.value, mergeOnSwitch.value)
  syncFeedback.value = { ok: res.ok, text: res.message }
  if (res.ok) {
    transferCodeInput.value = ''
  }
}

function formatUnlockDate(iso?: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isModalOpen"
      class="fixed inset-0 z-[110] flex items-center justify-center bg-[#04060f]/80 p-3 backdrop-blur-sm sm:p-6"
      @click.self="closeModal"
    >
      <div class="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden border-2 border-[#ffd60a] bg-[#0c1026] text-white shadow-[10px_10px_0_#04060f]">
        <!-- Top Accent Stripe -->
        <div class="h-1.5 w-full bg-gradient-to-r from-[#ffd60a] via-[#00e5ff] to-[#ff2e63]" />

        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#232d54] bg-[#101633] px-5 py-3.5">
          <div class="flex items-center gap-3">
            <div class="flex size-10 items-center justify-center border-2 border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]">
              <UIcon
                name="i-lucide-award"
                class="size-6"
              />
            </div>
            <div>
              <h2 class="font-display text-2xl leading-none font-black tracking-wide uppercase italic sm:text-3xl">
                Campus Achievements
              </h2>
              <p class="mt-0.5 font-mono text-[11px] font-bold text-slate-300">
                <span class="text-[#ffd60a]">{{ unlockedCount }} / {{ totalCount }}</span> FREIGESCHALTET
                &bull;
                <span class="text-[#00e5ff]">{{ earnedPoints }} / {{ totalPoints }}</span> CAMPUS-CREDITS
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <!-- Device Sync Toggle Button -->
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] px-3 py-1.5 font-mono text-[11px] font-black tracking-wider uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5"
              :class="showSyncDrawer ? 'bg-[#00e5ff] text-[#090b1a]' : 'bg-[#172044] text-[#00e5ff] hover:border-[#00e5ff]'"
              @click="showSyncDrawer = !showSyncDrawer"
            >
              <UIcon
                name="i-lucide-smartphone"
                class="size-3.5"
              />
              <span>Gerät-Sync</span>
            </button>

            <button
              type="button"
              class="inline-flex size-9 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#1a2244] text-slate-200 shadow-[3px_3px_0_#04060f] transition hover:bg-[#ff2e63] hover:text-white"
              title="Schließen"
              @click="closeModal"
            >
              <UIcon
                name="i-lucide-x"
                class="size-5"
              />
            </button>
          </div>
        </div>

        <!-- Global Progress Bar -->
        <div class="border-b border-[#232d54] bg-[#0e132b] px-5 py-2.5">
          <div class="mb-1 flex items-center justify-between font-mono text-[10px] font-bold tracking-wider uppercase">
            <span class="text-slate-400">Gesamtfortschritt</span>
            <span class="text-[#ffd60a]">{{ completionPercent }}%</span>
          </div>
          <div class="h-2.5 w-full overflow-hidden border border-[#04060f] bg-[#182042]">
            <div
              class="h-full bg-gradient-to-r from-[#4ade80] via-[#00e5ff] to-[#ffd60a] transition-all duration-500"
              :style="{ width: `${completionPercent}%` }"
            />
          </div>
        </div>

        <!-- Collapsible Device Sync / Cookie Transfer Drawer -->
        <div
          v-if="showSyncDrawer"
          class="border-b-2 border-[#00e5ff]/60 bg-[#0b1530] px-5 py-3.5"
        >
          <div class="grid gap-4 md:grid-cols-2">
            <!-- Current Device Passport -->
            <div class="space-y-2 border border-[#2b3663] bg-[#0f1938] p-3">
              <p class="font-mono text-[10px] font-black tracking-widest text-[#00e5ff] uppercase">
                Dein Campus-Pass (Cookie-ID)
              </p>
              <div class="flex flex-wrap items-center gap-2">
                <code class="border border-[#00e5ff]/50 bg-[#070b1a] px-3 py-1.5 font-mono text-sm font-black tracking-widest text-[#ffd60a]">
                  {{ profileId || 'Lade...' }}
                </code>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 border border-[#04060f] bg-[#ffd60a] px-2.5 py-1.5 font-mono text-[10px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] hover:bg-[#ffe347]"
                  @click="copyPassportCode"
                >
                  <UIcon
                    :name="copiedState === 'code' ? 'i-lucide-check' : 'i-lucide-copy'"
                    class="size-3.5"
                  />
                  <span>{{ copiedState === 'code' ? 'Kopiert!' : 'Code kopieren' }}</span>
                </button>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 border border-[#04060f] bg-[#1e2952] px-2.5 py-1.5 font-mono text-[10px] font-black text-[#00e5ff] uppercase shadow-[2px_2px_0_#04060f] hover:bg-[#273568]"
                  @click="copyTransferLink"
                >
                  <UIcon
                    :name="copiedState === 'link' ? 'i-lucide-check' : 'i-lucide-link'"
                    class="size-3.5"
                  />
                  <span>{{ copiedState === 'link' ? 'Link kopiert!' : 'Sync-Link' }}</span>
                </button>
              </div>
              <p class="text-[11px] leading-snug text-slate-300">
                Deine Achievements werden serverseitig über dieses Cookie gespeichert. Kopiere den Code oder Sync-Link, um dein Profil auf Handy oder PC mitzunehmen!
              </p>
            </div>

            <!-- Load / Merge Existing Code -->
            <div class="space-y-2 border border-[#2b3663] bg-[#0f1938] p-3">
              <p class="font-mono text-[10px] font-black tracking-widest text-[#ffd60a] uppercase">
                Code von anderem Gerät laden
              </p>
              <div class="flex gap-2">
                <input
                  v-model="transferCodeInput"
                  type="text"
                  placeholder="z.B. UDE-7K4M-9P2Q"
                  class="flex-1 border border-[#2b3663] bg-[#070b1a] px-2.5 py-1.5 font-mono text-xs font-bold tracking-wider text-white uppercase placeholder:text-slate-500 focus:border-[#00e5ff] focus:outline-none"
                  @keydown.enter="handleSwitchProfile"
                >
                <button
                  type="button"
                  :disabled="isLoading || !transferCodeInput.trim()"
                  class="cursor-pointer border border-[#04060f] bg-[#00e5ff] px-3 py-1.5 font-mono text-[11px] font-black text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] disabled:cursor-not-allowed disabled:opacity-50"
                  @click="handleSwitchProfile"
                >
                  Laden
                </button>
              </div>
              <label class="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                <input
                  v-model="mergeOnSwitch"
                  type="checkbox"
                  class="accent-[#00e5ff]"
                >
                <span>Fortschritt dieses Geräts mit dem Ziel-Profil zusammenführen</span>
              </label>
              <p
                v-if="syncFeedback"
                class="font-mono text-[11px] font-bold"
                :class="syncFeedback.ok ? 'text-[#4ade80]' : 'text-[#ff2e63]'"
              >
                {{ syncFeedback.text }}
              </p>
            </div>
          </div>
        </div>

        <!-- Category & Difficulty Filter Bar -->
        <div class="space-y-2 border-b border-[#232d54] bg-[#0f142e] px-5 py-3">
          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              class="cursor-pointer border px-2.5 py-1 font-mono text-[10px] font-black tracking-wider uppercase transition"
              :class="selectedCategory === 'all'
                ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                : 'border-[#2b3663] bg-[#141b3a] text-slate-300 hover:border-slate-400'"
              @click="selectedCategory = 'all'"
            >
              Alle ({{ unlockedCount }}/{{ totalCount }})
            </button>
            <button
              v-for="cat in ACHIEVEMENT_CATEGORIES"
              :key="cat.id"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 border px-2.5 py-1 font-mono text-[10px] font-black tracking-wider uppercase transition"
              :class="selectedCategory === cat.id
                ? 'border-[#04060f] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                : 'border-[#2b3663] bg-[#141b3a] text-slate-300 hover:border-slate-400'"
              :style="selectedCategory === cat.id ? { backgroundColor: cat.color } : undefined"
              @click="selectedCategory = cat.id"
            >
              <UIcon
                :name="cat.icon"
                class="size-3"
              />
              <span>{{ cat.label }}</span>
              <span class="opacity-75">({{ categoryUnlockedCount(cat.id).unlocked }}/{{ categoryUnlockedCount(cat.id).total }})</span>
            </button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-mono text-[10px] font-bold text-slate-400 uppercase">Stufe:</span>
              <button
                v-for="diff in (['all', 'easy', 'medium', 'hard', 'legend'] as const)"
                :key="diff"
                type="button"
                class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-black uppercase transition"
                :class="selectedDifficulty === diff
                  ? 'border-[#00e5ff] bg-[#00e5ff]/20 text-[#00e5ff]'
                  : 'border-[#232d54] bg-[#121834] text-slate-400 hover:text-slate-200'"
                @click="selectedDifficulty = diff"
              >
                {{ diff === 'all' ? 'Alle' : DIFFICULTY_META[diff].label }}
              </button>
            </div>

            <div class="flex items-center gap-1">
              <button
                v-for="st in ([
                  { id: 'all', label: 'Alle' },
                  { id: 'unlocked', label: 'Freigeschaltet' },
                  { id: 'locked', label: 'Offen' }
                ] as const)"
                :key="st.id"
                type="button"
                class="cursor-pointer border px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                :class="statusFilter === st.id
                  ? 'border-[#ffd60a] bg-[#ffd60a]/20 text-[#ffd60a]'
                  : 'border-[#232d54] bg-[#121834] text-slate-400 hover:text-slate-200'"
                @click="statusFilter = st.id"
              >
                {{ st.label }}
              </button>
            </div>
          </div>
        </div>

        <!-- Achievement Cards Grid -->
        <div class="flex-1 overflow-y-auto p-5">
          <div
            v-if="filteredAchievements.length === 0"
            class="py-12 text-center font-mono text-xs text-slate-400"
          >
            Keine Achievements für diesen Filter gefunden.
          </div>

          <div
            v-else
            class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div
              v-for="ach in filteredAchievements"
              :key="ach.id"
              class="relative flex flex-col justify-between gap-2.5 border-2 p-3.5 transition"
              :class="unlockedMap[ach.id]
                ? 'bg-[#12193a] shadow-[4px_4px_0_#04060f]'
                : 'border-[#1f284c] bg-[#0d1229]/85'"
              :style="unlockedMap[ach.id] ? { borderColor: ach.color } : undefined"
            >
              <div class="flex items-start gap-3">
                <AchievementBadgeIcon
                  :achievement="ach"
                  :unlocked="Boolean(unlockedMap[ach.id])"
                  size="md"
                />

                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span
                      class="border px-1.5 py-0.5 font-mono text-[9px] font-black tracking-wider uppercase"
                      :style="{
                        backgroundColor: DIFFICULTY_META[ach.difficulty].bg,
                        color: DIFFICULTY_META[ach.difficulty].text,
                        borderColor: DIFFICULTY_META[ach.difficulty].border
                      }"
                    >
                      {{ DIFFICULTY_META[ach.difficulty].label }}
                    </span>
                    <span class="font-mono text-[10px] font-black text-[#ffd60a]">
                      +{{ ach.points }} CR
                    </span>
                    <span
                      v-if="ach.secret && !unlockedMap[ach.id]"
                      class="border border-slate-600 bg-slate-800 px-1 py-0.5 font-mono text-[8px] font-bold text-slate-300 uppercase"
                    >
                      GEHEIM
                    </span>
                  </div>

                  <h3
                    class="mt-1 font-display text-lg leading-tight font-black tracking-wide uppercase italic"
                    :class="unlockedMap[ach.id] ? 'text-white' : 'text-slate-300'"
                  >
                    {{ ach.secret && !unlockedMap[ach.id] ? '???' : ach.title }}
                  </h3>
                  <p class="mt-0.5 text-xs leading-snug text-slate-300">
                    {{
                      ach.secret && !unlockedMap[ach.id]
                        ? 'Geheimes Campus-Achievement — probiere verrückte Sachen aus!'
                        : ach.description
                    }}
                  </p>
                </div>
              </div>

              <!-- Progress Bar or Unlock Timestamp -->
              <div class="pt-1">
                <div
                  v-if="unlockedMap[ach.id]"
                  class="flex items-center justify-between border-t border-white/10 pt-1.5 font-mono text-[10px]"
                >
                  <span
                    class="inline-flex items-center gap-1 font-black uppercase"
                    :style="{ color: ach.color }"
                  >
                    <UIcon
                      name="i-lucide-check-circle-2"
                      class="size-3.5"
                    />
                    Freigeschaltet
                  </span>
                  <span class="text-slate-400">
                    {{ formatUnlockDate(unlockedMap[ach.id]?.unlockedAt) }}
                  </span>
                </div>

                <div
                  v-else-if="ach.statKey && (ach.target ?? 1) > 1"
                  class="space-y-1"
                >
                  <div class="flex justify-between font-mono text-[10px] text-slate-400">
                    <span>Fortschritt</span>
                    <span>{{ getProgress(ach).current }} / {{ getProgress(ach).target }}</span>
                  </div>
                  <div class="h-1.5 w-full overflow-hidden border border-[#04060f] bg-[#182042]">
                    <div
                      class="h-full transition-all duration-300"
                      :style="{
                        width: `${getProgress(ach).percent}%`,
                        backgroundColor: ach.color
                      }"
                    />
                  </div>
                </div>

                <div
                  v-else
                  class="flex items-center justify-between border-t border-white/5 pt-1.5 font-mono text-[10px] text-slate-500 uppercase"
                >
                  <span class="inline-flex items-center gap-1">
                    <UIcon
                      name="i-lucide-lock"
                      class="size-3"
                    />
                    Noch gesperrt
                  </span>
                  <span>0 / 1</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
