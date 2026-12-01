<script setup lang="ts">
import { shallowRef, computed, watch } from 'vue'
import * as THREE from 'three'
import { useLoop } from '@tresjs/core'
import { useGameState } from '~/composables/useGameState'
import { buildTrackGeometry } from '~/utils/gameData'

const {
  currentScreen,
  selectedCharacter,
  selectedBodyStyle,
  selectedTrack
} = useGameState()

const platformRef = shallowRef<THREE.Group | null>(null)
const trackDioramaRef = shallowRef<THREE.Group | null>(null)

const builtPreviewTrack = computed(() => buildTrackGeometry(selectedTrack.value))

const { onBeforeRender } = useLoop()
onBeforeRender(({ delta }) => {
  if (platformRef.value) {
    platformRef.value.rotation.y += delta * 0.45
  }
  if (trackDioramaRef.value) {
    trackDioramaRef.value.rotation.y += delta * 0.28
  }
})

// Clean up geometries on track change
watch(builtPreviewTrack, (_newVal, oldVal) => {
  if (oldVal) {
    oldVal.roadGeometry.dispose()
    oldVal.curbLeftGeometry.dispose()
    oldVal.curbRightGeometry.dispose()
  }
})
</script>

<template>
  <TresGroup>
    <!-- Perspective Camera positioned for Character or Track showcase -->
    <TresPerspectiveCamera
      :position="currentScreen === 'character-select' ? [0, 2.35, 5.2] : [0, 85, 135]"
      :look-at="currentScreen === 'character-select' ? [0, 0.75, 0] : [60, 0, -10]"
      :fov="45"
    />

    <TresAmbientLight :intensity="1.5" />
    <TresDirectionalLight
      :position="[12, 24, 16]"
      :intensity="2.2"
      color="#ffffff"
    />
    <TresPointLight
      :position="[-5, 4, 4]"
      :intensity="3.5"
      :color="selectedCharacter.color"
    />

    <!-- CHARACTER SELECT 3D TURNTABLE -->
    <TresGroup
      v-if="currentScreen === 'character-select'"
      :position="[1.45, -0.35, 0]"
    >
      <!-- Rotating Podium Ring -->
      <TresGroup ref="platformRef">
        <TresMesh :position="[0, -0.18, 0]">
          <TresCylinderGeometry :args="[2.25, 2.45, 0.32, 48]" />
          <TresMeshStandardMaterial color="#0f172a" :metalness="0.7" :roughness="0.2" />
        </TresMesh>

        <!-- Glowing Neon Rim -->
        <TresMesh :position="[0, 0.01, 0]" :rotation="[Math.PI / 2, 0, 0]">
          <TresTorusGeometry :args="[2.22, 0.06, 16, 64]" />
          <TresMeshBasicMaterial :color="selectedCharacter.color" />
        </TresMesh>

        <TresMesh :position="[0, 0.01, 0]" :rotation="[Math.PI / 2, 0, 0]">
          <TresTorusGeometry :args="[1.65, 0.03, 12, 48]" />
          <TresMeshBasicMaterial :color="selectedCharacter.accentColor" />
        </TresMesh>
      </TresGroup>

      <!-- Live 3D Kart + Driver Model -->
      <KartVisual3D
        :character="selectedCharacter"
        :body-style="selectedBodyStyle"
        :auto-rotate="true"
        :is-boosting="true"
        :drift-level="2"
      />
    </TresGroup>

    <!-- TRACK SELECT 3D DIORAMA -->
    <TresGroup
      v-else-if="currentScreen === 'track-select'"
      ref="trackDioramaRef"
      :position="[65, -8, -10]"
      :scale="[0.42, 0.42, 0.42]"
    >
      <TresMesh :geometry="builtPreviewTrack.roadGeometry">
        <TresMeshStandardMaterial :vertex-colors="true" :roughness="0.6" />
      </TresMesh>
      <TresMesh :geometry="builtPreviewTrack.curbLeftGeometry">
        <TresMeshStandardMaterial :vertex-colors="true" :roughness="0.4" />
      </TresMesh>
      <TresMesh :geometry="builtPreviewTrack.curbRightGeometry">
        <TresMeshStandardMaterial :vertex-colors="true" :roughness="0.4" />
      </TresMesh>
    </TresGroup>
  </TresGroup>
</template>
