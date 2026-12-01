<script setup lang="ts">
import { CHARACTERS, type CharacterConfig } from '~/utils/gameData'
import { useGameState, type BotDifficulty, type KartBodyStyle } from '~/composables/useGameState'
import { soundFX } from '~/utils/sound'

const {
  currentScreen,
  selectedCharacterId,
  selectedBodyStyle,
  botDifficulty,
  selectedCharacter
} = useGameState()

function pickCharacter(char: CharacterConfig) {
  selectedCharacterId.value = char.id
  soundFX.playUiSelect()
}

function pickBodyStyle(style: KartBodyStyle) {
  selectedBodyStyle.value = style
  soundFX.playUiClick()
}

function pickDifficulty(cc: BotDifficulty) {
  botDifficulty.value = cc
  soundFX.playUiClick()
}

function goToTrackSelect() {
  soundFX.playUiSelect()
  currentScreen.value = 'track-select'
}
</script>

<template>
  <div class="overlay-screen">
    <!-- Top Header -->
    <header class="top-bar">
      <div class="brand-badge">
        <span class="trophy-icon">🏆</span>
        <div>
          <h1 class="game-title">SUPER TRES KART <span class="accent-3d">3D</span></h1>
          <p class="game-subtitle">Nuxt 4 • TresJS • Rapier 3D Physics</p>
        </div>
      </div>

      <div class="step-pills">
        <div class="step-pill active">1. Select Racer & Kart</div>
        <div class="step-pill" @click="goToTrackSelect">2. Select Track</div>
        <div class="step-pill">3. Grand Prix Race</div>
      </div>
    </header>

    <!-- Main Content Grid (Left Panel: Character & Kart Picker, Right Side: 3D Turntable Viewport) -->
    <div class="content-grid">
      <div class="left-panel glass-card">
        <div class="section-header">
          <span class="section-tag">CHOOSE YOUR DRIVER</span>
          <h2>4 Arcade Champions</h2>
        </div>

        <!-- 4 Character Cards -->
        <div class="char-grid">
          <button
            v-for="char in CHARACTERS"
            :key="char.id"
            type="button"
            class="char-card"
            :class="{ selected: selectedCharacterId === char.id }"
            :style="{ '--char-color': char.color }"
            @click="pickCharacter(char)"
          >
            <div class="char-avatar" :style="{ background: char.color }">
              <span class="char-initial">{{ char.name[0] }}</span>
            </div>
            <div class="char-meta">
              <div class="char-name">{{ char.name }}</div>
              <div class="char-title">{{ char.title }}</div>
            </div>
            <div v-if="selectedCharacterId === char.id" class="selected-check">✓</div>
          </button>
        </div>

        <!-- Kart 3D Body Style Selector (Kenney GLB Models) -->
        <div class="sub-options-row">
          <div class="option-group">
            <label class="option-label">3D KART CHASSIS (.GLB)</label>
            <div class="segmented-buttons">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: selectedBodyStyle === 'racer' }"
                @click="pickBodyStyle('racer')"
              >
                🏎️ Formula Kart
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: selectedBodyStyle === 'truck' }"
                @click="pickBodyStyle('truck')"
              >
                🛻 Monster Kart
              </button>
            </div>
          </div>

          <div class="option-group">
            <label class="option-label">ENGINE CLASS (BOT AI)</label>
            <div class="segmented-buttons">
              <button
                v-for="cc in (['100cc', '150cc', '200cc'] as BotDifficulty[])"
                :key="cc"
                type="button"
                class="seg-btn"
                :class="{ active: botDifficulty === cc }"
                @click="pickDifficulty(cc)"
              >
                {{ cc }}
              </button>
            </div>
          </div>
        </div>

        <!-- Selected Character Stats Breakdown -->
        <div class="stats-box">
          <div class="stats-header">
            <div>
              <h3 :style="{ color: selectedCharacter.color }">{{ selectedCharacter.name }}</h3>
              <p class="char-tagline">{{ selectedCharacter.tagline }}</p>
            </div>
          </div>

          <div class="stat-bars">
            <div class="stat-row">
              <span class="stat-label">Top Speed</span>
              <div class="stat-track">
                <div
                  class="stat-fill"
                  :style="{ width: `${selectedCharacter.stats.speed * 10}%`, background: selectedCharacter.color }"
                />
              </div>
              <span class="stat-val">{{ selectedCharacter.stats.speed }}/10</span>
            </div>
            <div class="stat-row">
              <span class="stat-label">Acceleration</span>
              <div class="stat-track">
                <div
                  class="stat-fill"
                  :style="{ width: `${selectedCharacter.stats.acceleration * 10}%`, background: selectedCharacter.color }"
                />
              </div>
              <span class="stat-val">{{ selectedCharacter.stats.acceleration }}/10</span>
            </div>
            <div class="stat-row">
              <span class="stat-label">Handling</span>
              <div class="stat-track">
                <div
                  class="stat-fill"
                  :style="{ width: `${selectedCharacter.stats.handling * 10}%`, background: selectedCharacter.color }"
                />
              </div>
              <span class="stat-val">{{ selectedCharacter.stats.handling }}/10</span>
            </div>
            <div class="stat-row">
              <span class="stat-label">Mini-Turbo Drift</span>
              <div class="stat-track">
                <div
                  class="stat-fill"
                  :style="{ width: `${selectedCharacter.stats.drift * 10}%`, background: selectedCharacter.color }"
                />
              </div>
              <span class="stat-val">{{ selectedCharacter.stats.drift }}/10</span>
            </div>
            <div class="stat-row">
              <span class="stat-label">Weight / Bump</span>
              <div class="stat-track">
                <div
                  class="stat-fill"
                  :style="{ width: `${selectedCharacter.stats.weight * 10}%`, background: selectedCharacter.color }"
                />
              </div>
              <span class="stat-val">{{ selectedCharacter.stats.weight }}/10</span>
            </div>
          </div>
        </div>

        <!-- CTA Button -->
        <button type="button" class="primary-cta-btn" @click="goToTrackSelect">
          <span>NEXT: SELECT TRACK</span>
          <span class="arrow">→</span>
        </button>
      </div>

      <!-- Right Side Floating 3D Showcase Label -->
      <div class="right-showcase-badge">
        <div class="showcase-pill">
          <span class="live-dot" />
          LIVE 3D GLB TURNTABLE • {{ selectedCharacter.name.toUpperCase() }} ({{ selectedBodyStyle.toUpperCase() }})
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
  justify-content: space-between;
  padding: 1.5rem 2.25rem;
  pointer-events: none;
  z-index: 20;
}

.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: auto;
  flex-wrap: wrap;
  gap: 1rem;
}

.brand-badge {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  background: rgba(15, 23, 42, 0.82);
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 0.65rem 1.25rem;
  border-radius: 1rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
}

.trophy-icon {
  font-size: 2rem;
}

.game-title {
  font-family: 'Orbitron', sans-serif;
  font-size: 1.45rem;
  font-weight: 900;
  letter-spacing: 0.04em;
  color: #ffffff;
  margin: 0;
}

.accent-3d {
  color: #facc15;
  text-shadow: 0 0 14px rgba(250, 204, 21, 0.55);
}

.game-subtitle {
  margin: 0;
  font-size: 0.76rem;
  color: #94a3b8;
  font-weight: 600;
}

.step-pills {
  display: flex;
  gap: 0.5rem;
}

.step-pill {
  padding: 0.5rem 1rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 700;
  background: rgba(15, 23, 42, 0.72);
  color: #94a3b8;
  border: 1px solid rgba(255, 255, 255, 0.1);
  cursor: pointer;
}

.step-pill.active {
  background: linear-gradient(135deg, #f59e0b, #ef4444);
  color: #ffffff;
  border-color: transparent;
  box-shadow: 0 4px 15px rgba(239, 68, 68, 0.4);
}

.content-grid {
  display: grid;
  grid-template-columns: minmax(340px, 470px) 1fr;
  align-items: center;
  gap: 2rem;
  flex: 1;
  margin-top: 0.75rem;
}

.glass-card {
  pointer-events: auto;
  background: rgba(15, 23, 42, 0.84);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, 0.14);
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
  color: #38bdf8;
}

.section-header h2 {
  margin: 0.15rem 0 0;
  font-family: 'Fredoka', sans-serif;
  font-size: 1.45rem;
  color: #f8fafc;
}

.char-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.65rem;
}

.char-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem 0.85rem;
  border-radius: 0.9rem;
  background: rgba(30, 41, 59, 0.75);
  border: 2px solid rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  cursor: pointer;
  text-align: left;
  transition: all 0.18s ease;
}

.char-card:hover {
  transform: translateY(-2px);
  border-color: rgba(255, 255, 255, 0.25);
}

.char-card.selected {
  border-color: var(--char-color);
  background: rgba(30, 41, 59, 0.96);
  box-shadow: 0 0 20px -4px var(--char-color);
}

.char-avatar {
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.65rem;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  font-size: 1.15rem;
  color: #fff;
  flex-shrink: 0;
}

.char-name {
  font-weight: 800;
  font-size: 0.95rem;
}

.char-title {
  font-size: 0.72rem;
  color: #94a3b8;
}

.selected-check {
  margin-left: auto;
  font-weight: 900;
  color: #facc15;
}

.sub-options-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}

.option-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.option-label {
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #94a3b8;
}

.segmented-buttons {
  display: flex;
  background: rgba(15, 23, 42, 0.75);
  padding: 0.22rem;
  border-radius: 0.65rem;
  border: 1px solid rgba(255, 255, 255, 0.08);
  gap: 0.2rem;
}

.seg-btn {
  flex: 1;
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 0.73rem;
  font-weight: 700;
  padding: 0.42rem 0.35rem;
  border-radius: 0.45rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.seg-btn.active {
  background: #38bdf8;
  color: #0f172a;
}

.stats-box {
  background: rgba(15, 23, 42, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 0.95rem;
  padding: 0.9rem 1rem;
}

.stats-header h3 {
  margin: 0;
  font-family: 'Orbitron', sans-serif;
  font-size: 1.05rem;
}

.char-tagline {
  margin: 0.2rem 0 0.75rem;
  font-size: 0.76rem;
  color: #cbd5e1;
}

.stat-bars {
  display: flex;
  flex-direction: column;
  gap: 0.42rem;
}

.stat-row {
  display: grid;
  grid-template-columns: 112px 1fr 38px;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.75rem;
}

.stat-label {
  color: #94a3b8;
  font-weight: 600;
}

.stat-track {
  height: 0.5rem;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 999px;
  overflow: hidden;
}

.stat-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}

.stat-val {
  text-align: right;
  font-weight: 800;
  color: #e2e8f0;
}

.primary-cta-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 0.95rem 1.4rem;
  border-radius: 0.95rem;
  border: none;
  background: linear-gradient(135deg, #facc15 0%, #f97316 55%, #ef4444 100%);
  color: #0f172a;
  font-family: 'Orbitron', sans-serif;
  font-weight: 900;
  font-size: 1rem;
  letter-spacing: 0.04em;
  cursor: pointer;
  box-shadow: 0 10px 25px rgba(249, 115, 22, 0.45);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.primary-cta-btn:hover {
  transform: translateY(-2px) scale(1.01);
  box-shadow: 0 14px 32px rgba(249, 115, 22, 0.6);
}

.right-showcase-badge {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
  padding-bottom: 1.5rem;
}

.showcase-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.55rem 1.15rem;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #f8fafc;
  font-size: 0.76rem;
  font-weight: 800;
  letter-spacing: 0.08em;
}

.live-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 10px #22c55e;
}

@media (max-width: 900px) {
  .content-grid {
    grid-template-columns: 1fr;
  }
  .right-showcase-badge {
    display: none;
  }
}
</style>
