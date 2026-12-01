<script setup lang="ts">
import { shallowRef, onMounted } from 'vue'
import * as THREE from 'three'
import { useTres, useLoop } from '@tresjs/core'
import KartModel from '~/components/Kart/KartModel.client.vue'
import { useGamepadStatus } from '~/composables/useGamepad'
import type { CarData } from '~/types/car'
import type { AvatarSelection } from '~/types/avatar'

/** Garage turntable stage for a kart + avatar (place inside a TresCanvas). */
const props = withDefaults(
  defineProps<{
    car: CarData
    avatar: AvatarSelection
    accentColor?: string
    cameraDistance?: number
  }>(),
  {
    accentColor: '#f5b700',
    cameraDistance: 1
  }
)

const { scene } = useTres()
const turntableRef = shallowRef<THREE.Group | null>(null)
const { rightStickPreviewX } = useGamepadStatus()
const motion = { speed: 0, steer: 0 }
let time = 0

onMounted(() => {
  if (scene.value) {
    scene.value.background = new THREE.Color('#111317')
    scene.value.fog = new THREE.Fog('#111317', 7, 18)
  }
})

const { onBeforeRender } = useLoop()
onBeforeRender(({ delta }) => {
  const dt = Math.min(delta, 0.05)
  time += dt
  if (turntableRef.value) {
    const manualSpin = rightStickPreviewX.value
    if (Math.abs(manualSpin) > 0.05) {
      turntableRef.value.rotation.y += manualSpin * dt * 2.6
    } else {
      turntableRef.value.rotation.y += dt * 0.42
    }
  }
  motion.speed = 1.0
  motion.steer = Math.sin(time * 0.7) * 0.65
})
</script>

<template>
  <TresPerspectiveCamera
    :position="[2.75 * props.cameraDistance, 1.95 * props.cameraDistance, 3.45 * props.cameraDistance]"
    :look-at="[0, 0.85, 0]"
    :fov="38"
  />

  <!-- Studio pit-lane lighting: crisp warm key, cool sky fill, rim backlight -->
  <TresHemisphereLight
    :args="['#dbeafe', '#1e1b18', 0.85]"
  />
  <TresDirectionalLight
    :position="[4.5, 7, 5]"
    :intensity="2.1"
    color="#fff7ed"
    cast-shadow
  />
  <TresDirectionalLight
    :position="[-5, 3.5, -4]"
    :intensity="1.15"
    color="#93c5fd"
  />
  <TresPointLight
    :position="[0, 2.8, -3.2]"
    :intensity="2.5"
    :color="props.accentColor"
    :distance="10"
  />

  <!-- Asphalt garage floor -->
  <TresMesh
    :position="[0, -0.04, 0]"
    :rotation="[-Math.PI / 2, 0, 0]"
    receive-shadow
  >
    <TresCircleGeometry :args="[16, 48]" />
    <TresMeshStandardMaterial
      color="#15181e"
      :roughness="0.92"
      :metalness="0.08"
    />
  </TresMesh>

  <!-- Raised pit-lane turntable plinth -->
  <TresGroup ref="turntableRef">
    <TresMesh
      :position="[0, -0.02, 0]"
      receive-shadow
    >
      <TresCylinderGeometry :args="[2.15, 2.28, 0.08, 48]" />
      <TresMeshStandardMaterial
        color="#20242d"
        :roughness="0.7"
        :metalness="0.25"
      />
    </TresMesh>

    <!-- Accent racing trim ring around plinth -->
    <TresMesh
      :position="[0, 0.024, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[2.04, 2.13, 64]" />
      <TresMeshBasicMaterial :color="props.accentColor" />
    </TresMesh>

    <KartModel
      :car="props.car"
      :avatar="props.avatar"
      :motion="motion"
    />
  </TresGroup>
</template>
