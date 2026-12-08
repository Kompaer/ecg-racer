import { ref, onUnmounted } from 'vue'
import type { RaceFeedEvent } from '~/types/items'

const MAX_VISIBLE_EVENTS = 3
const DEFAULT_TTL_MS = 4300

export function useRaceEventFeed() {
  const events = ref<RaceFeedEvent[]>([])
  const timers = new Map<string, number>()

  function pushEvent(
    ev: Omit<RaceFeedEvent, 'id' | 'createdAt'> & { id?: string },
    ttlMs = DEFAULT_TTL_MS
  ) {
    const id = ev.id || `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    if (events.value.some(e => e.id === id)) return

    const item: RaceFeedEvent = {
      ...ev,
      id,
      createdAt: Date.now()
    }

    const next = [...events.value, item]
    while (next.length > MAX_VISIBLE_EVENTS) {
      const removed = next.shift()
      if (removed) {
        const t = timers.get(removed.id)
        if (t !== undefined) {
          window.clearTimeout(t)
          timers.delete(removed.id)
        }
      }
    }
    events.value = next

    if (typeof window !== 'undefined') {
      const handle = window.setTimeout(() => {
        timers.delete(id)
        events.value = events.value.filter(e => e.id !== id)
      }, ttlMs)
      timers.set(id, handle)
    }
  }

  function clearEvents() {
    for (const handle of timers.values()) {
      window.clearTimeout(handle)
    }
    timers.clear()
    events.value = []
  }

  onUnmounted(() => {
    clearEvents()
  })

  return {
    events,
    pushEvent,
    clearEvents
  }
}
