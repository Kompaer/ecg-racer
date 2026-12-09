<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { getAvatarFace } from '~/types/avatar'
import { getLastRoundBadge, lastRoundBadgeClass } from '~/types/race'
import type { LobbyChatMessage, RaceResults } from '~/types/race'

const props = withDefaults(
  defineProps<{
    messages: LobbyChatMessage[]
    myPeerId: string | null
    lastResults?: RaceResults | null
    compact?: boolean
    showQuickEmotes?: boolean
    placeholder?: string
  }>(),
  {
    lastResults: null,
    compact: false,
    showQuickEmotes: false,
    placeholder: 'Write a message to the lobby...'
  }
)

const QUICK_EMOTES = ['🔥 Let\'s go!', '☕ Kaffee!', '💀 5,0...', '👀 Ready?', '🏁 Vollgas!'] as const

const emit = defineEmits<{
  send: [text: string]
}>()

const draft = ref('')
const listRef = ref<HTMLElement | null>(null)

function formatClock(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function submitChat() {
  const clean = draft.value.trim()
  if (!clean) return
  emit('send', clean)
  draft.value = ''
}

watch(
  () => props.messages.length,
  () => {
    void nextTick(() => {
      if (listRef.value) {
        listRef.value.scrollTop = listRef.value.scrollHeight
      }
    })
  },
  { immediate: true }
)
</script>

<template>
  <section
    class="flex flex-col overflow-hidden"
    :class="compact ? 'border-2 border-[#2b3663] bg-[#0b0e1f]/95 shadow-[4px_4px_0_#04060f]' : 'party-card-cyan'"
  >
    <div class="flex items-center justify-between border-b-2 border-[#2b3663] bg-[#0e1228] px-3.5 py-2">
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-message-square-text"
          class="size-4 text-[#00e5ff]"
        />
        <h3 class="font-display text-lg leading-none font-black tracking-wider text-white uppercase italic">
          Party Chat
        </h3>
      </div>
      <span class="font-mono text-[10px] font-extrabold text-slate-400 uppercase">
        {{ messages.length }} {{ messages.length === 1 ? 'msg' : 'msgs' }}
      </span>
    </div>

    <div
      ref="listRef"
      class="flex-1 space-y-2 overflow-y-auto px-3.5 py-3"
      :class="compact ? 'max-h-52 min-h-36' : 'max-h-64 min-h-44'"
    >
      <div
        v-if="messages.length === 0"
        class="flex h-full min-h-24 flex-col items-center justify-center text-center"
      >
        <p class="font-display text-base font-black text-slate-300 uppercase italic">
          Quiet in the Pits...
        </p>
        <p class="mt-0.5 text-[11px] text-slate-400">
          Drop some trash-talk or say hi before lights out!
        </p>
      </div>

      <div
        v-for="msg in messages"
        :key="msg.id"
        class="flex items-start gap-2.5"
      >
        <img
          :src="getAvatarFace(msg.faceId).texture"
          :alt="msg.senderName"
          class="mt-0.5 size-7 shrink-0 border-2 object-cover shadow-[2px_2px_0_#04060f]"
          :style="{ borderColor: msg.color || '#00e5ff' }"
        >
        <div
          class="min-w-0 flex-1 border px-2.5 py-1.5"
          :class="
            msg.senderId === myPeerId
              ? 'border-[#ffd60a]/60 bg-[#1a2246]'
              : 'border-[#232d54] bg-[#0c1024]'
          "
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex min-w-0 items-center gap-1.5">
              <span
                class="truncate text-xs font-black"
                :class="msg.senderId === myPeerId ? 'text-[#ffd60a]' : 'text-[#00e5ff]'"
              >
                {{ msg.senderName }}
              </span>
              <span
                v-if="getLastRoundBadge(lastResults, msg.senderId, msg.senderName)"
                :title="`Last round: ${getLastRoundBadge(lastResults, msg.senderId, msg.senderName)!.detail}`"
                class="shrink-0 border px-1 py-0.2 font-mono text-[8px] leading-none font-black uppercase"
                :class="lastRoundBadgeClass(getLastRoundBadge(lastResults, msg.senderId, msg.senderName)!)"
              >
                {{ getLastRoundBadge(lastResults, msg.senderId, msg.senderName)!.shortLabel }}
              </span>
            </div>
            <span class="font-mono-num shrink-0 text-[9px] text-slate-500">
              {{ formatClock(msg.timestamp) }}
            </span>
          </div>
          <p class="mt-0.5 break-words text-xs font-medium text-slate-100">
            {{ msg.text }}
          </p>
        </div>
      </div>
    </div>

    <div
      v-if="showQuickEmotes"
      class="flex flex-wrap items-center gap-1 border-t border-[#232d54] bg-[#0c1024]/95 px-2.5 py-1.5"
    >
      <button
        v-for="emote in QUICK_EMOTES"
        :key="emote"
        type="button"
        class="cursor-pointer border border-[#2b3663] bg-[#131832] px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-slate-200 transition hover:border-[#ffd60a] hover:bg-[#1d2650] hover:text-[#ffd60a]"
        @click="emit('send', emote)"
      >
        {{ emote }}
      </button>
    </div>

    <form
      class="flex items-stretch gap-2 border-t-2 border-[#2b3663] bg-[#0e1228] p-2.5"
      @submit.prevent="submitChat"
    >
      <input
        v-model="draft"
        type="text"
        maxlength="240"
        :placeholder="placeholder"
        class="min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-1.5 text-xs font-semibold text-white placeholder-slate-500 focus:border-[#00e5ff] focus:outline-none"
        @keydown.stop
      >
      <button
        type="submit"
        :disabled="!draft.trim()"
        class="flex shrink-0 cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#00e5ff] px-3 py-1.5 font-mono text-[11px] font-black tracking-wider text-[#090b1a] uppercase shadow-[2px_2px_0_#04060f] transition hover:bg-[#5ceeff] disabled:cursor-not-allowed disabled:opacity-45"
      >
        <UIcon
          name="i-lucide-send"
          class="size-3.5"
        />
        <span>Send</span>
      </button>
    </form>
  </section>
</template>
