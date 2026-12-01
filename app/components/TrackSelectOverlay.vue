<script setup lang="ts">
import { TRACKS, type TrackConfig } from '~/utils/gameData'
import { useGameState } from '~/composables/useGameState'
import { soundFX } from '~/utils/sound'

const {
  currentScreen,
  selectedTrackId,
  selectedTrack,
  selectedCharacter,
  botDifficulty
} = useGameState()

function selectTrack(track: TrackConfig) {
  selectedTrackId.value = track.id
  soundFX.playUiSelect()
}

function goBack() {
  soundFX.playUiClick()
  currentScreen.value = 'character-select'
}

function startGrandPrix() {
  soundFX.playUiSelect()
  currentScreen.value = 'race'
}

function getSvgPathForTrack(track: TrackConfig): string {
  const pts = track.waypoints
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
  const pad = 25
  const w = Math.max(1, maxX - minX + pad * 2)
  const h = Math.max(1, maxZ - minZ + pad * 2)

  const mapped = pts.map(([x, , z]) => {
    const sx = ((x - minX + pad) / w) * 160 + 10
    const sy = ((z - minZ + pad) / h) * 100 + 10
    return `${sx.toFixed(1)},${sy.toFixed(1)}`
  })
  return `M ${mapped.join(' L ')} Z`
}
</script>

<template>
  <div class="overlay-screen">
    <!-- Top Bar -->
    <header class="top-bar">
      <button type="button" class="back-btn" @click="goBack">
        ← Back to Racer Select
      </button>

      <div class="driver-summary-pill">
        <span class="dot" :style="{ background: selectedCharacter.color }" />
        <span>Driver: <strong>{{ selectedCharacter.name }}</strong></span>
        <span class="sep">•</span>
        <span>Class: <strong>{{ botDifficulty }}</strong></span>
      </div>
    </header>

    <div class="track-select-layout">
      <div class="left-panel glass-card">
        <div class="section-header">
          <span class="section-tag">CHOOSE YOUR GRAND PRIX CIRCUIT</span>
          <h2>3 Iconic 3D Tracks</h2>
        </div>

        <div class="track-list">
          <button
            v-for="trk in TRACKS"
            :key="trk.id"
            type="button"
            class="track-card"
            :class="{ selected: selectedTrackId === trk.id }"
            @click="selectTrack(trk)"
          >
            <!-- Mini SVG Spline Preview -->
            <div class="track-svg-box" :style="{ background: trk.previewGradient }">
              <svg viewBox="0 0 180 120" class="track-svg">
                <path
                  :d="getSvgPathForTrack(trk)"
                  fill="none"
                  stroke="rgba(15,23,42,0.55)"
                  stroke-width="11"
                  stroke-linejoin="round"
                  stroke-linecap="round"
                />
                <path
                  :d="getSvgPathForTrack(trk)"
                  fill="none"
                  stroke="#ffffff"
                  stroke-width="5"
                  stroke-linejoin="round"
                  stroke-linecap="round"
                />
              </svg>
            </div>

            <div class="track-info">
              <div class="cup-row">
                <span class="cup-badge">{{ trk.cup }}</span>
                <span
                  class="diff-badge"
                  :style="{ color: trk.difficultyColor, borderColor: trk.difficultyColor }"
                >
                  {{ trk.difficulty }}
                </span>
              </div>
              <div class="track-name">{{ trk.name }}</div>
              <div class="track-meta">
                {{ trk.laps }} Laps • {{ trk.boostPads.length }} Boost Pads • {{ trk.ramps.length }} Jump Ramps
              </div>
            </div>
          </button>
        </div>

        <!-- Selected Track Details -->
        <div class="track-detail-box">
          <h3>{{ selectedTrack.name }}</h3>
          <p>{{ selectedTrack.description }}</p>
          <div class="feature-chips">
            <span class="chip">⚡ {{ selectedTrack.boostPads.length }} Speed Boosts</span>
            <span class="chip">🚀 {{ selectedTrack.ramps.length }} 3D Jump Ramps</span>
            <span class="chip">🎁 {{ selectedTrack.itemBoxClusters.length * 4 }} Item Boxes</span>
            <span class="chip">🤖 3 AI Bot Rivals</span>
          </div>
        </div>

        <button type="button" class="start-race-btn" @click="startGrandPrix">
          <span>🏁 START GRAND PRIX RACE</span>
        </button>
      </div>

      <div class="right-preview-label">
        <div class="preview-pill">
          3D TRACK HOLOGRAM • {{ selectedTrack.name.toUpperCase() }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay-screen {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  padding: 1.5rem 2.25rem;
  pointer-events: none;
  z-index: 20;
}

.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: auto;
}

.back-btn {
  padding: 0.6rem 1.15rem;
  border-radius: 0.8rem;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(15, 23, 42, 0.82);
  color: #f8fafc;
  font-weight: 700;
  font-size: 0.85rem;
  cursor: pointer;
  backdrop-filter: blur(12px);
  transition: all 0.15s ease;
}

.back-btn:hover {
  background: rgba(30, 41, 59, 0.95);
  transform: translateX(-2px);
}

.driver-summary-pill {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.55rem 1.1rem;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #e2e8f0;
  font-size: 0.82rem;
}

.driver-summary-pill .dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.driver-summary-pill .sep {
  color: #64748b;
}

.track-select-layout {
  display: grid;
  grid-template-columns: minmax(360px, 500px) 1fr;
  align-items: center;
  gap: 2rem;
  flex: 1;
  margin-top: 0.75rem;
}

.glass-card {
  pointer-events: auto;
  background: rgba(15, 23, 42, 0.86);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 1.35rem;
  padding: 1.35rem 1.5rem;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.section-tag {
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: #facc15;
}

.section-header h2 {
  margin: 0.15rem 0 0;
  font-family: 'Fredoka', sans-serif;
  font-size: 1.45rem;
  color: #f8fafc;
}

.track-list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.track-card {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  padding: 0.65rem 0.8rem;
  border-radius: 0.95rem;
  background: rgba(30, 41, 59, 0.72);
  border: 2px solid rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  cursor: pointer;
  text-align: left;
  transition: all 0.18s ease;
}

.track-card:hover {
  transform: translateY(-2px);
  border-color: rgba(255, 255, 255, 0.25);
}

.track-card.selected {
  border-color: #38bdf8;
  background: rgba(30, 41, 59, 0.95);
  box-shadow: 0 0 22px -4px rgba(56, 189, 248, 0.55);
}

.track-svg-box {
  width: 96px;
  height: 66px;
  border-radius: 0.65rem;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.track-svg {
  width: 100%;
  height: 100%;
}

.track-info {
  flex: 1;
}

.cup-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.2rem;
}

.cup-badge {
  font-size: 0.68rem;
  font-weight: 800;
  text-transform: uppercase;
  color: #94a3b8;
}

.diff-badge {
  font-size: 0.65rem;
  font-weight: 800;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  border: 1px solid;
}

.track-name {
  font-family: 'Orbitron', sans-serif;
  font-weight: 800;
  font-size: 0.95rem;
}

.track-meta {
  font-size: 0.73rem;
  color: #94a3b8;
  margin-top: 0.15rem;
}

.track-detail-box {
  background: rgba(15, 23, 42, 0.62);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 0.95rem;
  padding: 0.85rem 1rem;
}

.track-detail-box h3 {
  margin: 0;
  font-family: 'Orbitron', sans-serif;
  font-size: 1rem;
  color: #38bdf8;
}

.track-detail-box p {
  margin: 0.3rem 0 0.65rem;
  font-size: 0.78rem;
  color: #cbd5e1;
  line-height: 1.4;
}

.feature-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.chip {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.25rem 0.6rem;
  border-radius: 0.5rem;
  background: rgba(56, 189, 248, 0.14);
  color: #bae6fd;
}

.start-race-btn {
  padding: 1rem 1.4rem;
  border-radius: 0.95rem;
  border: none;
  background: linear-gradient(135deg, #22c55e 0%, #10b981 50%, #0ea5e9 100%);
  color: #0f172a;
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  font-size: 1.05rem;
  letter-spacing: 0.04em;
  cursor: pointer;
  box-shadow: 0 10px 28px rgba(16, 185, 129, 0.45);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.start-race-btn:hover {
  transform: translateY(-2px) scale(1.01);
  box-shadow: 0 14px 34px rgba(16, 185, 129, 0.65);
}

.right-preview-label {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  height: 100%;
  padding-bottom: 1.5rem;
}

.preview-pill {
  padding: 0.55rem 1.2rem;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #f8fafc;
  font-size: 0.76rem;
  font-weight: 800;
  letter-spacing: 0.08em;
}

@media (max-width: 900px) {
  .track-select-layout {
    grid-template-columns: 1fr;
  }
  .right-preview-label {
    display: none;
  }
}
</style>
