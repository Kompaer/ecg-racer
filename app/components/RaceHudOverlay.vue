<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { ITEMS, type ItemType } from '~/utils/gameData'
import { useGameState } from '~/composables/useGameState'
import { soundFX } from '~/utils/sound'

const {
  currentScreen,
  selectedTrack,
  racePhase,
  countdownStage,
  raceElapsedMs,
  isPaused,
  showPhysicsDebug,
  cameraDistanceMode,
  racers,
  playerRacer,
  sortedRacers,
  feedMessages,
  lightningFlashTimer,
  playerInput,
  cycleCameraMode
} = useGameState()

const isMuted = ref(soundFX.muted)
const rouletteTick = ref(0)
let rouletteInterval: ReturnType<typeof setInterval> | null = null

const itemKeys = Object.keys(ITEMS) as ItemType[]

onMounted(() => {
  rouletteInterval = setInterval(() => {
    rouletteTick.value = (rouletteTick.value + 1) % itemKeys.length
  }, 95)
})

onUnmounted(() => {
  if (rouletteInterval) clearInterval(rouletteInterval)
})

const displayedItem = computed(() => {
  const pr = playerRacer.value
  if (!pr || !pr.currentItem) return null
  if (pr.itemRouletteTimer > 0) {
    const k = itemKeys[rouletteTick.value]!
    return ITEMS[k]
  }
  return ITEMS[pr.currentItem]
})

const formattedTime = computed(() => {
  const totalSec = Math.floor(raceElapsedMs.value / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  const centis = Math.floor((raceElapsedMs.value % 1000) / 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`
})

const speedKmh = computed(() => {
  const pr = playerRacer.value
  if (!pr) return 0
  return Math.round(Math.abs(pr.speed) * 3.2)
})

const speedPercent = computed(() => {
  return Math.min(100, (speedKmh.value / 210) * 100)
})

function getOrdinal(n: number): string {
  if (n === 1) return '1st'
  if (n === 2) return '2nd'
  if (n === 3) return '3rd'
  return `${n}th`
}

function getRankColor(n: number): string {
  if (n === 1) return '#facc15'
  if (n === 2) return '#e2e8f0'
  if (n === 3) return '#f97316'
  return '#94a3b8'
}

// Minimap coordinate bounds
const minimapBounds = computed(() => {
  const pts = selectedTrack.value.waypoints
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const [x, , z] of pts) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  const pad = 28
  return {
    minX: minX - pad,
    minZ: minZ - pad,
    width: Math.max(1, maxX - minX + pad * 2),
    height: Math.max(1, maxZ - minZ + pad * 2)
  }
})

const minimapSvgPath = computed(() => {
  const b = minimapBounds.value
  const pts = selectedTrack.value.waypoints.map(([x, , z]) => {
    const sx = ((x - b.minX) / b.width) * 160 + 10
    const sy = ((z - b.minZ) / b.height) * 140 + 10
    return `${sx.toFixed(1)},${sy.toFixed(1)}`
  })
  return `M ${pts.join(' L ')} Z`
})

function mapWorldToMinimap(pos: [number, number, number]) {
  const b = minimapBounds.value
  const sx = ((pos[0] - b.minX) / b.width) * 160 + 10
  const sy = ((pos[2] - b.minZ) / b.height) * 140 + 10
  return { x: sx, y: sy }
}

function toggleMuteBtn() {
  isMuted.value = soundFX.toggleMute()
}

function triggerItemClick() {
  playerInput.useItem = true
}

function quitToMenu() {
  isPaused.value = false
  soundFX.updateEngineSound(0, false, false)
  currentScreen.value = 'character-select'
}
</script>

<template>
  <div class="hud-layer">
    <!-- Lightning Strike Screen Flash -->
    <div v-if="lightningFlashTimer > 0" class="lightning-flash" />

    <!-- TOP ROW: Item Roulette (Left), Notifications (Center), Lap & Timer & Controls (Right) -->
    <div class="hud-top">
      <!-- Mario Kart Item Roulette Box -->
      <div class="item-slot-wrapper">
        <button
          type="button"
          class="item-box-frame"
          :class="{
            hasItem: !!displayedItem,
            spinning: (playerRacer?.itemRouletteTimer ?? 0) > 0
          }"
          @click="triggerItemClick"
        >
          <div v-if="displayedItem" class="item-content">
            <span class="item-emoji">{{ displayedItem.emoji }}</span>
            <span class="item-label">{{ displayedItem.name }}</span>
          </div>
          <div v-else class="item-empty">
            <span class="q-mark">?</span>
            <span class="item-label">ITEM BOX</span>
          </div>
        </button>
        <div v-if="displayedItem && (playerRacer?.itemRouletteTimer ?? 0) <= 0" class="use-item-hint">
          Press <kbd>E</kbd> or <kbd>Enter</kbd> to Use
        </div>
      </div>

      <!-- Center Notifications & Feed -->
      <div class="center-alerts">
        <div
          v-for="msg in feedMessages"
          :key="msg.id"
          class="feed-toast"
          :style="{ borderLeftColor: msg.color }"
        >
          {{ msg.text }}
        </div>

        <div v-if="playerRacer?.wrongWay" class="wrong-way-banner">
          ⚠️ WRONG WAY! TURN AROUND!
        </div>
      </div>

      <!-- Top Right Race Telemetry & Quick Actions -->
      <div class="top-right-cluster">
        <div class="telemetry-pills">
          <div class="telemetry-card">
            <span class="t-label">LAP</span>
            <span class="t-value">
              {{ Math.min(playerRacer?.lap ?? 1, selectedTrack.laps) }}<small>/{{ selectedTrack.laps }}</small>
            </span>
          </div>
          <div class="telemetry-card">
            <span class="t-label">TIME</span>
            <span class="t-value mono">{{ formattedTime }}</span>
          </div>
          <div class="telemetry-card rank-card">
            <span class="t-label">POS</span>
            <span class="t-value" :style="{ color: getRankColor(playerRacer?.rank ?? 1) }">
              {{ getOrdinal(playerRacer?.rank ?? 1) }}
            </span>
          </div>
        </div>

        <div class="quick-toggles">
          <button
            type="button"
            class="hud-icon-btn"
            :class="{ active: showPhysicsDebug }"
            title="Toggle Rapier Physics Colliders Debug Wireframe"
            @click="showPhysicsDebug = !showPhysicsDebug"
          >
            ⚛️ Rapier Debug: {{ showPhysicsDebug ? 'ON' : 'OFF' }}
          </button>
          <button
            type="button"
            class="hud-icon-btn"
            title="Cycle Camera Distance (C)"
            @click="cycleCameraMode"
          >
            🎥 Cam: {{ cameraDistanceMode.toUpperCase() }}
          </button>
          <button
            type="button"
            class="hud-icon-btn"
            title="Toggle Sound"
            @click="toggleMuteBtn"
          >
            {{ isMuted ? '🔇 Muted' : '🔊 Audio' }}
          </button>
          <button
            type="button"
            class="hud-icon-btn"
            @click="isPaused = !isPaused"
          >
            {{ isPaused ? '▶️ Resume' : '⏸️ Pause' }}
          </button>
        </div>
      </div>
    </div>

    <!-- CENTER 3-2-1-GO! COUNTDOWN BANNER -->
    <div v-if="countdownStage >= 0" class="countdown-center">
      <div
        :key="countdownStage"
        class="countdown-number"
        :class="{ go: countdownStage === 0 }"
      >
        {{ countdownStage === 0 ? 'GO!' : countdownStage }}
      </div>
    </div>

    <!-- PAUSE MODAL OVERLAY -->
    <div v-if="isPaused" class="pause-modal-backdrop">
      <div class="pause-card">
        <h2>RACE PAUSED</h2>
        <p>{{ selectedTrack.name }}</p>
        <div class="pause-actions">
          <button type="button" class="pause-btn primary" @click="isPaused = false">
            ▶️ Resume Race
          </button>
          <button
            type="button"
            class="pause-btn"
            @click="playerInput.resetKart = true; isPaused = false"
          >
            🔄 Reset Kart to Track (R)
          </button>
          <button type="button" class="pause-btn danger" @click="quitToMenu">
            🚪 Quit to Character Select
          </button>
        </div>
      </div>
    </div>

    <!-- BOTTOM ROW: Live Standings + Minimap (Left), Speedometer & Drift Meter & Touch Controls (Right) -->
    <div class="hud-bottom">
      <div class="bottom-left-cluster">
        <!-- Live 2D Track Minimap -->
        <div class="minimap-card">
          <svg viewBox="0 0 180 160" class="minimap-svg">
            <path
              :d="minimapSvgPath"
              fill="none"
              stroke="rgba(15,23,42,0.8)"
              stroke-width="12"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
            <path
              :d="minimapSvgPath"
              fill="none"
              stroke="rgba(255,255,255,0.45)"
              stroke-width="5"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
            <!-- Racer Dots -->
            <g v-for="r in racers" :key="r.id">
              <circle
                :cx="mapWorldToMinimap(r.position).x"
                :cy="mapWorldToMinimap(r.position).y"
                :r="r.isPlayer ? 6.5 : 4.5"
                :fill="r.character.color"
                stroke="#ffffff"
                :stroke-width="r.isPlayer ? 2.5 : 1.2"
              />
            </g>
          </svg>
        </div>

        <!-- Live Leaderboard Standings -->
        <div class="standings-card">
          <div
            v-for="r in sortedRacers"
            :key="r.id"
            class="standing-row"
            :class="{ isPlayer: r.isPlayer }"
          >
            <span class="s-rank" :style="{ color: getRankColor(r.rank) }">
              {{ getOrdinal(r.rank) }}
            </span>
            <span class="s-dot" :style="{ background: r.character.color }" />
            <span class="s-name">
              {{ r.character.name }} {{ r.isPlayer ? '(YOU)' : '' }}
            </span>
            <span v-if="r.currentItem" class="s-item">
              {{ ITEMS[r.currentItem]?.emoji }}
            </span>
          </div>
        </div>
      </div>

      <!-- Bottom Center Keyboard Controls Legend -->
      <div class="controls-bar">
        <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / <kbd>Arrows</kbd> Drive & Steer</span>
        <span><kbd>Space</kbd> / <kbd>Shift</kbd> Hop & Drift</span>
        <span><kbd>E</kbd> / <kbd>Enter</kbd> Item</span>
        <span><kbd>B</kbd> Look Back</span>
        <span><kbd>R</kbd> Reset</span>
      </div>

      <!-- Bottom Right Speedometer, Coins & Drift Charge Gauge -->
      <div class="bottom-right-cluster">
        <!-- Drift Charge Pill -->
        <div
          v-if="(playerRacer?.driftDirection ?? 0) !== 0"
          class="drift-gauge"
          :class="`level-${playerRacer?.driftLevel ?? 0}`"
        >
          <span class="drift-title">
            {{
              playerRacer?.driftLevel === 3
                ? '⚡ ULTRA MINI-TURBO!'
                : playerRacer?.driftLevel === 2
                  ? '🔥 SUPER MINI-TURBO!'
                  : playerRacer?.driftLevel === 1
                    ? '💨 MINI-TURBO READY!'
                    : 'DRIFTING...'
            }}
          </span>
          <div class="drift-bar-bg">
            <div
              class="drift-bar-fill"
              :style="{ width: `${Math.min(100, ((playerRacer?.driftCharge ?? 0) / 2.6) * 100)}%` }"
            />
          </div>
        </div>

        <div class="speed-and-coins">
          <!-- Coin Counter -->
          <div class="coin-pill">
            <span class="coin-icon">🪙</span>
            <span class="coin-count">{{ playerRacer?.coins ?? 0 }}<small>/10</small></span>
          </div>

          <!-- Digital Speedometer -->
          <div
            class="speedometer-card"
            :class="{ boosting: (playerRacer?.boostTimer ?? 0) > 0 || (playerRacer?.starTimer ?? 0) > 0 }"
          >
            <div class="speed-num">{{ speedKmh }}</div>
            <div class="speed-unit">KM/H</div>
            <div class="speed-bar">
              <div class="speed-bar-fill" :style="{ width: `${speedPercent}%` }" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hud-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 1.25rem 1.75rem;
  z-index: 20;
  overflow: hidden;
}

.lightning-flash {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle, rgba(254, 240, 138, 0.75), rgba(56, 189, 248, 0.45));
  pointer-events: none;
  animation: flashFade 0.65s ease-out forwards;
}

@keyframes flashFade {
  0% { opacity: 0.95; }
  100% { opacity: 0; }
}

.hud-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.item-slot-wrapper {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
  pointer-events: auto;
}

.item-box-frame {
  width: 96px;
  height: 96px;
  border-radius: 1.25rem;
  background: rgba(15, 23, 42, 0.85);
  border: 3px solid rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(12px);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  transition: all 0.18s ease;
}

.item-box-frame.hasItem {
  border-color: #facc15;
  box-shadow: 0 0 25px rgba(250, 204, 21, 0.45);
}

.item-box-frame.spinning {
  border-color: #ec4899;
  animation: pulseBox 0.25s infinite alternate;
}

@keyframes pulseBox {
  from { transform: scale(0.97); }
  to { transform: scale(1.04); }
}

.item-content,
.item-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2rem;
}

.item-emoji {
  font-size: 2.5rem;
  line-height: 1;
}

.q-mark {
  font-family: 'Orbitron', sans-serif;
  font-size: 2.3rem;
  font-weight: 900;
  color: rgba(255, 255, 255, 0.28);
}

.item-label {
  font-size: 0.62rem;
  font-weight: 800;
  color: #cbd5e1;
  text-transform: uppercase;
  text-align: center;
}

.use-item-hint {
  font-size: 0.7rem;
  font-weight: 700;
  color: #fde047;
  background: rgba(15, 23, 42, 0.82);
  padding: 0.2rem 0.55rem;
  border-radius: 0.45rem;
}

.center-alerts {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
}

.feed-toast {
  background: rgba(15, 23, 42, 0.84);
  backdrop-filter: blur(10px);
  border-left: 4px solid #38bdf8;
  padding: 0.4rem 0.9rem;
  border-radius: 0.55rem;
  color: #f8fafc;
  font-size: 0.8rem;
  font-weight: 700;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
}

.wrong-way-banner {
  background: rgba(220, 38, 38, 0.92);
  color: #ffffff;
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  font-size: 1.1rem;
  padding: 0.5rem 1.25rem;
  border-radius: 0.75rem;
  animation: blinkWarn 0.4s infinite alternate;
}

@keyframes blinkWarn {
  from { transform: scale(0.96); opacity: 0.85; }
  to { transform: scale(1.04); opacity: 1; }
}

.top-right-cluster {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.55rem;
  pointer-events: auto;
}

.telemetry-pills {
  display: flex;
  gap: 0.55rem;
}

.telemetry-card {
  background: rgba(15, 23, 42, 0.85);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 0.45rem 0.9rem;
  border-radius: 0.85rem;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}

.t-label {
  font-size: 0.62rem;
  font-weight: 800;
  color: #94a3b8;
  letter-spacing: 0.08em;
}

.t-value {
  font-family: 'Orbitron', sans-serif;
  font-size: 1.25rem;
  font-weight: 900;
  color: #f8fafc;
}

.t-value small {
  font-size: 0.8rem;
  color: #94a3b8;
}

.t-value.mono {
  font-variant-numeric: tabular-nums;
}

.quick-toggles {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.hud-icon-btn {
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #e2e8f0;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.38rem 0.7rem;
  border-radius: 0.55rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.hud-icon-btn.active {
  background: #a855f7;
  color: #ffffff;
  border-color: #c084fc;
}

.countdown-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.countdown-number {
  font-family: 'Orbitron', sans-serif;
  font-size: 7rem;
  font-weight: 900;
  color: #facc15;
  text-shadow: 0 10px 35px rgba(250, 204, 21, 0.65);
  animation: popCount 0.85s ease-out forwards;
}

.countdown-number.go {
  color: #22c55e;
  font-size: 7.5rem;
  text-shadow: 0 10px 40px rgba(34, 197, 94, 0.75);
}

@keyframes popCount {
  0% { transform: scale(1.7); opacity: 0; }
  30% { transform: scale(1.0); opacity: 1; }
  85% { transform: scale(0.95); opacity: 1; }
  100% { transform: scale(0.8); opacity: 0; }
}

.pause-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(2, 6, 23, 0.72);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  z-index: 40;
}

.pause-card {
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 1.35rem;
  padding: 2rem;
  width: 340px;
  text-align: center;
}

.pause-card h2 {
  margin: 0;
  font-family: 'Orbitron', sans-serif;
  color: #f8fafc;
}

.pause-card p {
  margin: 0.35rem 0 1.4rem;
  color: #94a3b8;
  font-size: 0.85rem;
}

.pause-actions {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.pause-btn {
  padding: 0.8rem 1rem;
  border-radius: 0.75rem;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(30, 41, 59, 0.9);
  color: #f8fafc;
  font-weight: 800;
  cursor: pointer;
}

.pause-btn.primary {
  background: #22c55e;
  color: #0f172a;
  border-color: transparent;
}

.pause-btn.danger {
  background: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.35);
}

.hud-bottom {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
}

.bottom-left-cluster {
  display: flex;
  align-items: flex-end;
  gap: 0.85rem;
}

.minimap-card {
  width: 145px;
  height: 130px;
  background: rgba(15, 23, 42, 0.82);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 1rem;
  padding: 0.35rem;
}

.minimap-svg {
  width: 100%;
  height: 100%;
}

.standings-card {
  background: rgba(15, 23, 42, 0.84);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 0.95rem;
  padding: 0.55rem 0.8rem;
  display: flex;
  flex-direction: column;
  gap: 0.32rem;
  min-width: 175px;
}

.standing-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.78rem;
  color: #cbd5e1;
  padding: 0.2rem 0.35rem;
  border-radius: 0.4rem;
}

.standing-row.isPlayer {
  background: rgba(56, 189, 248, 0.18);
  color: #ffffff;
  font-weight: 800;
}

.s-rank {
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  width: 28px;
}

.s-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.s-name {
  flex: 1;
}

.controls-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.85rem;
  background: rgba(15, 23, 42, 0.76);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  padding: 0.45rem 0.95rem;
  border-radius: 999px;
  font-size: 0.73rem;
  color: #cbd5e1;
}

kbd {
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 0.3rem;
  padding: 0.08rem 0.35rem;
  font-size: 0.68rem;
  font-weight: 800;
  color: #f8fafc;
}

.bottom-right-cluster {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.55rem;
}

.drift-gauge {
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 0.4rem 0.8rem;
  border-radius: 0.75rem;
  min-width: 170px;
}

.drift-title {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.68rem;
  font-weight: 900;
  color: #e2e8f0;
}

.drift-gauge.level-1 .drift-title { color: #38bdf8; }
.drift-gauge.level-2 .drift-title { color: #f97316; }
.drift-gauge.level-3 .drift-title { color: #e879f9; }

.drift-bar-bg {
  height: 6px;
  background: rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  margin-top: 0.25rem;
  overflow: hidden;
}

.drift-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #38bdf8, #f97316, #e879f9);
  transition: width 0.08s linear;
}

.speed-and-coins {
  display: flex;
  align-items: flex-end;
  gap: 0.6rem;
}

.coin-pill {
  background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(250, 204, 21, 0.35);
  padding: 0.5rem 0.85rem;
  border-radius: 0.85rem;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.coin-count {
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  font-size: 1.05rem;
  color: #facc15;
}

.coin-count small {
  font-size: 0.72rem;
  color: #94a3b8;
}

.speedometer-card {
  background: rgba(15, 23, 42, 0.88);
  backdrop-filter: blur(12px);
  border: 2px solid rgba(255, 255, 255, 0.16);
  border-radius: 1.1rem;
  padding: 0.65rem 1.1rem;
  min-width: 135px;
  text-align: right;
  transition: all 0.15s ease;
}

.speedometer-card.boosting {
  border-color: #f97316;
  box-shadow: 0 0 26px rgba(249, 115, 22, 0.55);
}

.speed-num {
  font-family: 'Orbitron', sans-serif;
  font-size: 2.1rem;
  font-weight: 900;
  line-height: 1;
  color: #ffffff;
}

.speed-unit {
  font-size: 0.65rem;
  font-weight: 800;
  color: #38bdf8;
  letter-spacing: 0.1em;
  margin-top: 0.15rem;
}

.speed-bar {
  height: 6px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 999px;
  margin-top: 0.35rem;
  overflow: hidden;
}

.speed-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #22c55e, #facc15, #ef4444);
}

@media (max-width: 900px) {
  .controls-bar {
    display: none;
  }
}
</style>
