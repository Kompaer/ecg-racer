<script setup lang="ts">
import { shallowRef, watch, onMounted } from 'vue'
import * as THREE from 'three'
import { useLoop } from '@tresjs/core'
import type { CharacterConfig } from '~/utils/gameData'
import type { KartBodyStyle } from '~/composables/useGameState'
import { getClonedModel } from '~/utils/modelLoader'

const props = withDefaults(
  defineProps<{
    character: CharacterConfig
    bodyStyle?: KartBodyStyle
    speed?: number
    steerInput?: number
    driftLevel?: 0 | 1 | 2 | 3
    driftDirection?: -1 | 0 | 1
    isBoosting?: boolean
    isStarred?: boolean
    isShrunk?: boolean
    spinAngle?: number
    autoRotate?: boolean
  }>(),
  {
    bodyStyle: 'racer',
    speed: 0,
    steerInput: 0,
    driftLevel: 0,
    driftDirection: 0,
    isBoosting: false,
    isStarred: false,
    isShrunk: false,
    spinAngle: 0,
    autoRotate: false
  }
)

const rootGroupRef = shallowRef<THREE.Group | null>(null)
const vehicleContainerRef = shallowRef<THREE.Group | null>(null)
const driverContainerRef = shallowRef<THREE.Group | null>(null)
const loadedVehicleGroup = shallowRef<THREE.Group | null>(null)
const loadedDriverGroup = shallowRef<THREE.Group | null>(null)

const frontWheels = shallowRef<THREE.Object3D[]>([])
const allWheels = shallowRef<THREE.Object3D[]>([])
const flameScale = shallowRef(1)
const sparkPulse = shallowRef(1)

async function loadModels() {
  const modelUrl = props.bodyStyle === 'truck' ? props.character.altModel : props.character.kartModel
  try {
    const vGroup = await getClonedModel(modelUrl, {
      targetSize: props.bodyStyle === 'truck' ? 2.65 : 2.8,
      castShadow: true,
      receiveShadow: true,
      tintColor: props.character.id === 'titan' && props.bodyStyle === 'racer' ? props.character.color : undefined
    })

    const fWheels: THREE.Object3D[] = []
    const wheels: THREE.Object3D[] = []
    vGroup.traverse((obj) => {
      const name = obj.name.toLowerCase()
      if (name.includes('wheel')) {
        wheels.push(obj)
        if (name.includes('front')) {
          fWheels.push(obj)
        }
      }
    })
    frontWheels.value = fWheels
    allWheels.value = wheels
    loadedVehicleGroup.value = vGroup
  } catch (e) {
    console.warn('Fallback kart geometry active:', e)
  }

  try {
    const dGroup = await getClonedModel('/models/platformer/character.glb', {
      targetSize: 1.15,
      castShadow: true,
      receiveShadow: true
    })
    loadedDriverGroup.value = dGroup
  } catch {
    // Fallback driver head handles it
  }
}

onMounted(() => {
  loadModels()
})

watch(
  () => [props.character.id, props.bodyStyle],
  () => {
    loadModels()
  }
)

const { onBeforeRender } = useLoop()
onBeforeRender(({ delta, elapsed }) => {
  if (props.autoRotate && rootGroupRef.value) {
    rootGroupRef.value.rotation.y += delta * 0.85
  }

  // Spin wheels based on speed
  const wheelSpin = (props.speed || (props.autoRotate ? 14 : 0)) * delta * 0.45
  for (const w of allWheels.value) {
    w.rotation.x += wheelSpin
  }
  for (const fw of frontWheels.value) {
    fw.rotation.y = THREE.MathUtils.lerp(fw.rotation.y, props.steerInput * 0.45, 0.2)
  }

  // Driver lean into turn
  if (driverContainerRef.value) {
    const targetRoll = -props.steerInput * 0.25
    driverContainerRef.value.rotation.z = THREE.MathUtils.lerp(
      driverContainerRef.value.rotation.z,
      targetRoll,
      0.15
    )
  }

  flameScale.value = 0.85 + Math.sin(elapsed * 38) * 0.28
  sparkPulse.value = 0.75 + Math.abs(Math.sin(elapsed * 28)) * 0.55
})

function getSparkColor(level: 0 | 1 | 2 | 3): string {
  if (level === 1) return '#38bdf8' // Blue Mini-Turbo
  if (level === 2) return '#f97316' // Orange Super Mini-Turbo
  if (level === 3) return '#e879f9' // Purple Ultra Mini-Turbo
  return '#ffffff'
}
</script>

<template>
  <TresGroup
    ref="rootGroupRef"
    :scale="isShrunk ? [0.62, 0.62, 0.62] : [1, 1, 1]"
  >
    <TresGroup
      ref="vehicleContainerRef"
      :rotation="[0, spinAngle, 0]"
    >
      <!-- Loaded Kenney 3D Vehicle GLB -->
      <primitive
        v-if="loadedVehicleGroup"
        :object="loadedVehicleGroup"
      />

      <!-- Instant fallback low-poly kart while GLB resolves -->
      <TresGroup v-else>
        <TresMesh :position="[0, 0.4, 0]" cast-shadow>
          <TresBoxGeometry :args="[1.5, 0.45, 2.4]" />
          <TresMeshStandardMaterial :color="character.color" :roughness="0.3" :metalness="0.2" />
        </TresMesh>
      </TresGroup>

      <!-- Loaded Kenney 3D Character Driver Sitting in Cockpit -->
      <TresGroup
        ref="driverContainerRef"
        :position="bodyStyle === 'truck' ? [0, 0.68, -0.05] : [0, 0.42, -0.1]"
      >
        <primitive
          v-if="loadedDriverGroup"
          :object="loadedDriverGroup"
        />
        <!-- Character Racing Helmet / Emblem Accent -->
        <TresMesh
          :position="[0, 0.92, 0.02]"
          cast-shadow
        >
          <TresSphereGeometry :args="[0.28, 16, 16]" />
          <TresMeshStandardMaterial
            :color="character.driverHatColor"
            :roughness="0.25"
            :metalness="0.3"
          />
        </TresMesh>
        <!-- Racing Visor -->
        <TresMesh :position="[0, 0.88, 0.22]">
          <TresBoxGeometry :args="[0.36, 0.14, 0.16]" />
          <TresMeshStandardMaterial color="#0f172a" :roughness="0.1" :metalness="0.8" />
        </TresMesh>
      </TresGroup>

      <!-- Dual Rear Turbo Exhaust Pipes -->
      <TresGroup :position="[0, 0.38, -1.25]">
        <TresMesh :position="[-0.36, 0, 0]" :rotation="[Math.PI / 2, 0, 0]">
          <TresCylinderGeometry :args="[0.11, 0.14, 0.45, 12]" />
          <TresMeshStandardMaterial color="#334155" :metalness="0.8" :roughness="0.2" />
        </TresMesh>
        <TresMesh :position="[0.36, 0, 0]" :rotation="[Math.PI / 2, 0, 0]">
          <TresCylinderGeometry :args="[0.11, 0.14, 0.45, 12]" />
          <TresMeshStandardMaterial color="#334155" :metalness="0.8" :roughness="0.2" />
        </TresMesh>

        <!-- Boost Flames -->
        <TresGroup v-if="isBoosting || isStarred" :position="[0, 0, -0.45]">
          <TresMesh
            :position="[-0.36, 0, 0]"
            :rotation="[-Math.PI / 2, 0, 0]"
            :scale="[flameScale, flameScale * 1.4, flameScale]"
          >
            <TresConeGeometry :args="[0.22, 0.95, 12]" />
            <TresMeshBasicMaterial :color="isStarred ? '#facc15' : '#f97316'" />
          </TresMesh>
          <TresMesh
            :position="[0.36, 0, 0]"
            :rotation="[-Math.PI / 2, 0, 0]"
            :scale="[flameScale, flameScale * 1.4, flameScale]"
          >
            <TresConeGeometry :args="[0.22, 0.95, 12]" />
            <TresMeshBasicMaterial :color="isStarred ? '#facc15' : '#f97316'" />
          </TresMesh>
        </TresGroup>
      </TresGroup>

      <!-- Drift Mini-Turbo Sparks at Rear Wheels -->
      <TresGroup v-if="driftLevel > 0" :position="[0, 0.22, -1.05]">
        <TresMesh
          :position="[-0.68, 0, 0]"
          :scale="[sparkPulse, sparkPulse, sparkPulse]"
        >
          <TresOctahedronGeometry :args="[0.22 + driftLevel * 0.07, 1]" />
          <TresMeshBasicMaterial :color="getSparkColor(driftLevel)" />
        </TresMesh>
        <TresMesh
          :position="[0.68, 0, 0]"
          :scale="[sparkPulse, sparkPulse, sparkPulse]"
        >
          <TresOctahedronGeometry :args="[0.22 + driftLevel * 0.07, 1]" />
          <TresMeshBasicMaterial :color="getSparkColor(driftLevel)" />
        </TresMesh>
      </TresGroup>

      <!-- Super Star Golden Invincibility Ring -->
      <TresMesh
        v-if="isStarred"
        :position="[0, 0.65, 0]"
        :rotation="[Math.PI / 2, 0, 0]"
      >
        <TresTorusGeometry :args="[1.55, 0.08, 12, 32]" />
        <TresMeshBasicMaterial color="#fde047" />
      </TresMesh>

      <!-- Soft Ground Contact Shadow Blob -->
      <TresMesh :position="[0, 0.02, 0]" :rotation="[-Math.PI / 2, 0, 0]">
        <TresCircleGeometry :args="[1.35, 24]" />
        <TresMeshBasicMaterial color="#000000" :transparent="true" :opacity="0.32" />
      </TresMesh>
    </TresGroup>
  </TresGroup>
</template>
