<script setup lang="ts">
import { onMounted, computed } from 'vue'
import confetti from 'canvas-confetti'
import { useGameState } from '~/composables/useGameState'
import { soundFX } from '~/utils/sound'

const {
  currentScreen,
  selectedTrack,
  playerRacer,
  sortedRacers,
  raceElapsedMs
} = useGameState()

const playerRank = computed(() => playerRacer.value?.rank ?? 1)

function formatMs(ms: number | null | undefined, rank: number): string {
  const effectiveMs = ms ?? raceElapsedMs.value + (rank - 1) * 1840
  const totalSec = Math.floor(effectiveMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  const centis = Math.floor((effectiveMs % 1000) / 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`
}

onMounted(() => {
  if (playerRank.value <= 3) {
    confetti({
      particleCount: 110,
      spread: 80,
      origin: { y: 0.55 }
    })
  }
})

function playAgain() {
  soundFX.playUiSelect()
  // Re-enter race screen cleanly
  currentScreen.value = 'track-select'
  setTimeout(() => {
    currentScreen.value = 'race'
  }, 20)
}

function chooseTrack() {
  soundFX.playUiClick()
  currentScreen.value = 'track-select'
}

function chooseCharacter() {
  soundFX.playUiClick()
  currentScreen.value = 'character-select'
}
</script>

<template>
  <div class="results-backdrop">
    <div class="results-card">
      <div class="trophy-banner">
        <span class="big-medal">
          {{ playerRank === 1 ? '🏆' : playerRank === 2 ? '🥈' : playerRank === 3 ? '🥉' : '🏁' }}
        </span>
        <div>
          <span class="cup-tag">{{ selectedTrack.cup }} • {{ selectedTrack.name }}</span>
          <h1>
            {{
              playerRank === 1
                ? '1ST PLACE VICTORY!'
                : playerRank === 2
                  ? '2ND PLACE PODIUM!'
                  : playerRank === 3
                    ? '3RD PLACE PODIUM!'
                    : 'RACE COMPLETE!'
            }}
          </h1>
        </div>
      </div>

      <div class="results-table">
        <div
          v-for="r in sortedRacers"
          :key="r.id"
          class="result-row"
          :class="{ highlightPlayer: r.isPlayer }"
        >
          <div class="r-pos">
            #{{ r.rank }}
          </div>
          <div class="r-avatar" :style="{ background: r.character.color }">
            {{ r.character.name[0] }}
          </div>
          <div class="r-info">
            <div class="r-name">
              {{ r.character.name }}
              <span v-if="r.isPlayer" class="you-pill">YOU</span>
            </div>
            <div class="r-sub">{{ r.character.title }} • 🪙 {{ r.coins }} Coins</div>
          </div>
          <div class="r-points">
            {{ r.rank === 1 ? '+15 PTS' : r.rank === 2 ? '+12 PTS' : r.rank === 3 ? '+10 PTS' : '+8 PTS' }}
          </div>
          <div class="r-time">
            {{ formatMs(r.finishTimeMs, r.rank) }}
          </div>
        </div>
      </div>

      <div class="results-actions">
        <button type="button" class="action-btn primary" @click="playAgain">
          🔄 Race Again
        </button>
        <button type="button" class="action-btn" @click="chooseTrack">
          🗺️ Change Track
        </button>
        <button type="button" class="action-btn" @click="chooseCharacter">
          🏎️ Change Racer
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.results-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(2, 6, 23, 0.76);
  backdrop-filter: blur(12px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  z-index: 30;
  pointer-events: auto;
}

.results-card {
  width: 100%;
  max-width: 600px;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 1.5rem;
  padding: 2rem;
  box-shadow: 0 28px 60px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.trophy-banner {
  display: flex;
  align-items: center;
  gap: 1.1rem;
}

.big-medal {
  font-size: 3.4rem;
}

.cup-tag {
  font-size: 0.75rem;
  font-weight: 800;
  color: #38bdf8;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.trophy-banner h1 {
  margin: 0.2rem 0 0;
  font-family: 'Orbitron', sans-serif;
  font-size: 1.7rem;
  font-weight: 900;
  color: #facc15;
}

.results-table {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.result-row {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  padding: 0.75rem 1rem;
  border-radius: 0.95rem;
  background: rgba(30, 41, 59, 0.75);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #f8fafc;
}

.result-row.highlightPlayer {
  border-color: #facc15;
  background: rgba(250, 204, 21, 0.14);
}

.r-pos {
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  font-size: 1.1rem;
  width: 36px;
  color: #facc15;
}

.r-avatar {
  width: 38px;
  height: 38px;
  border-radius: 0.65rem;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  color: #fff;
}

.r-info {
  flex: 1;
}

.r-name {
  font-weight: 800;
  font-size: 0.95rem;
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.you-pill {
  font-size: 0.62rem;
  background: #facc15;
  color: #0f172a;
  padding: 0.1rem 0.4rem;
  border-radius: 999px;
  font-weight: 900;
}

.r-sub {
  font-size: 0.74rem;
  color: #94a3b8;
}

.r-points {
  font-family: 'Orbitron', sans-serif;
  font-weight: 800;
  font-size: 0.85rem;
  color: #38bdf8;
}

.r-time {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.88rem;
  color: #e2e8f0;
  min-width: 78px;
  text-align: right;
}

.results-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.75rem;
}

.action-btn {
  padding: 0.9rem 1rem;
  border-radius: 0.85rem;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(30, 41, 59, 0.9);
  color: #f8fafc;
  font-family: 'Orbitron', sans-serif;
  font-weight: 800;
  font-size: 0.82rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.action-btn:hover {
  transform: translateY(-2px);
}

.action-btn.primary {
  background: linear-gradient(135deg, #22c55e, #10b981);
  color: #0f172a;
  border-color: transparent;
}
</style>
