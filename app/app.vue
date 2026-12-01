<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { Physics } from '@tresjs/rapier'
import { useGameState } from '~/composables/useGameState'
import { preloadAllGameModels } from '~/utils/modelLoader'

const {
  currentScreen,
  selectedTrack,
  isPaused,
  showPhysicsDebug,
  lookBackActive,
  playerInput,
  cycleCameraMode
} = useGameState()

const canvasClearColor = computed(() => {
  if (currentScreen.value === 'character-select' || currentScreen.value === 'track-select') {
    return '#090d16'
  }
  return selectedTrack.value.theme.skyBottom
})

function handleKeyDown(e: KeyboardEvent) {
  const code = e.code
  if (code === 'KeyW' || code === 'ArrowUp') {
    playerInput.forward = true
  } else if (code === 'KeyS' || code === 'ArrowDown') {
    playerInput.backward = true
  } else if (code === 'KeyA' || code === 'ArrowLeft') {
    playerInput.left = true
  } else if (code === 'KeyD' || code === 'ArrowRight') {
    playerInput.right = true
  } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
    playerInput.drift = true
  } else if (code === 'KeyE' || code === 'Enter' || code === 'KeyF') {
    if (currentScreen.value === 'race') {
      playerInput.useItem = true
    }
  } else if (code === 'KeyR') {
    if (currentScreen.value === 'race') {
      playerInput.resetKart = true
    }
  } else if (code === 'KeyC') {
    if (currentScreen.value === 'race') {
      cycleCameraMode()
    }
  } else if (code === 'KeyB') {
    lookBackActive.value = true
  } else if (code === 'Escape' || code === 'KeyP') {
    if (currentScreen.value === 'race') {
      isPaused.value = !isPaused.value
    }
  }
}

function handleKeyUp(e: KeyboardEvent) {
  const code = e.code
  if (code === 'KeyW' || code === 'ArrowUp') {
    playerInput.forward = false
  } else if (code === 'KeyS' || code === 'ArrowDown') {
    playerInput.backward = false
  } else if (code === 'KeyA' || code === 'ArrowLeft') {
    playerInput.left = false
  } else if (code === 'KeyD' || code === 'ArrowRight') {
    playerInput.right = false
  } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
    playerInput.drift = false
  } else if (code === 'KeyB') {
    lookBackActive.value = false
  }
}

onMounted(() => {
  preloadAllGameModels()
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('keyup', handleKeyUp)
})
</script>

<template>
  <div class="game-viewport">
    <!-- 3D TresJS Canvas -->
    <TresCanvas
      window-size
      shadows
      :clear-color="canvasClearColor"
    >
      <!-- Menu 3D Turntable / Track Diorama -->
      <MenuShowcase3D
        v-if="currentScreen === 'character-select' || currentScreen === 'track-select'"
      />

      <!-- Live 3D Race World powered by @tresjs/rapier -->
      <Suspense v-else>
        <Physics
          :key="selectedTrack.id"
          :gravity="[0, -28, 0]"
          :debug="showPhysicsDebug"
          :pause="isPaused"
        >
          <RaceWorld3D />
        </Physics>
      </Suspense>
    </TresCanvas>

    <!-- 2D Arcade UI Overlays -->
    <CharacterSelectOverlay v-if="currentScreen === 'character-select'" />
    <TrackSelectOverlay v-else-if="currentScreen === 'track-select'" />
    <RaceHudOverlay v-else-if="currentScreen === 'race'" />
    <RaceResultsOverlay v-else-if="currentScreen === 'results'" />
  </div>
</template>

<style>
*,
*::before,
*::after {
  box-sizing: border-box;
  user-select: none;
}

html,
body,
#__nuxt {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #090d16;
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  color: #f8fafc;
}

.game-viewport {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}
</style>
