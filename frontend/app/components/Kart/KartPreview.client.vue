<script setup lang="ts">
import { shallowRef, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTres, useLoop } from '@tresjs/core'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import { useGamepadStatus } from '~/composables/useGamepad'
import { useTouchControls } from '~/composables/useTouchControls'
import type { CarData } from '~/types/car'
import type { AvatarSelection } from '~/types/avatar'

export type ShowroomPreset = 'play' | 'garage' | 'compact'

/** Dynamic 3D pit-lane showroom stage for a kart + avatar. */
const props = withDefaults(
  defineProps<{
    car: CarData
    avatar: AvatarSelection
    accentColor?: string
    secondaryColor?: string
    preset?: ShowroomPreset
    cameraDistance?: number
  }>(),
  {
    accentColor: '#f5b700',
    secondaryColor: '#38bdf8',
    preset: 'play',
    cameraDistance: 1
  }
)

const { scene } = useTres()
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const turntableRef = shallowRef<THREE.Group | null>(null)
const kartBounceRef = shallowRef<THREE.Group | null>(null)
const rimLightRef = shallowRef<THREE.PointLight | null>(null)
const motesGroupRef = shallowRef<THREE.Group | null>(null)

const { rightStickPreviewX } = useGamepadStatus()
const { touchShowroomSpinDelta } = useTouchControls()

const motion: KartMotion = {
  speed: 1.0,
  steer: 0,
  hopOffset: 0,
  boostActive: false
}

let time = 0
let extraSpinVel = 0
let bounceTimer = 0
let boostFlashTimer = 0
let lightFlare = 0
let driverFocusTimer = 0

const currentCamPos = new THREE.Vector3(2.9, 2.05, 3.65)
const currentLookAt = new THREE.Vector3(0, 0.85, 0)
const targetCamPos = new THREE.Vector3()
const targetLookAt = new THREE.Vector3()

// Ambient floating showroom light motes
interface Mote {
  mesh: THREE.Mesh
  angle: number
  radius: number
  speed: number
  y: number
  vy: number
}
const motes: Mote[] = []
const disposableGeos: THREE.BufferGeometry[] = []
const disposableMats: THREE.Material[] = []
let moteMat: THREE.MeshBasicMaterial | null = null

function triggerSelectionFlourish(kind: 'kart' | 'face' | 'suit') {
  bounceTimer = 0.44
  lightFlare = 1.0
  if (kind === 'kart') {
    extraSpinVel = 4.6
    boostFlashTimer = 0.42
  } else if (kind === 'face') {
    extraSpinVel = 2.4
    driverFocusTimer = 1.15
  } else {
    extraSpinVel = 3.1
    boostFlashTimer = 0.18
  }
}

watch(() => props.car.meta.id, (next, prev) => {
  if (prev && next !== prev) triggerSelectionFlourish('kart')
})

watch(() => props.avatar.faceId, (next, prev) => {
  if (prev && next !== prev) triggerSelectionFlourish('face')
})

watch(() => props.avatar.suitComboId, (next, prev) => {
  if (prev && next !== prev) triggerSelectionFlourish('suit')
})

watch(() => props.accentColor, (hex) => {
  if (moteMat) {
    moteMat.color.set(hex)
  }
})

onMounted(() => {
  if (scene.value) {
    scene.value.background = new THREE.Color('#0f1116')
    scene.value.fog = new THREE.Fog('#0f1116', 7, 17)
  }

  const group = motesGroupRef.value
  if (group) {
    const geo = new THREE.OctahedronGeometry(0.032, 0)
    moteMat = new THREE.MeshBasicMaterial({
      color: props.accentColor,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    disposableGeos.push(geo)
    disposableMats.push(moteMat)

    for (let i = 0; i < 22; i++) {
      const mesh = new THREE.Mesh(geo, moteMat)
      const angle = Math.random() * Math.PI * 2
      const radius = 1.65 + Math.random() * 2.1
      const y = 0.1 + Math.random() * 2.4
      mesh.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius)
      group.add(mesh)
      motes.push({
        mesh,
        angle,
        radius,
        speed: 0.18 + Math.random() * 0.35,
        y,
        vy: 0.18 + Math.random() * 0.25
      })
    }
  }
})

onUnmounted(() => {
  for (const g of disposableGeos) g.dispose()
  for (const m of disposableMats) m.dispose()
  disposableGeos.length = 0
  disposableMats.length = 0
  motes.length = 0
})

const { onBeforeRender } = useLoop()
onBeforeRender(({ delta }) => {
  const dt = Math.min(delta, 0.05)
  time += dt

  // Turntable rotation + selection spin kick + Right Stick / touch swipe manual rotation
  if (turntableRef.value) {
    extraSpinVel *= Math.exp(-5.5 * dt)
    if (Math.abs(extraSpinVel) < 0.01) extraSpinVel = 0

    const swipeSpin = touchShowroomSpinDelta.value
    if (Math.abs(swipeSpin) > 0.001) {
      turntableRef.value.rotation.y += swipeSpin
      touchShowroomSpinDelta.value = 0
    } else {
      const manualSpin = rightStickPreviewX.value
      if (Math.abs(manualSpin) > 0.05) {
        turntableRef.value.rotation.y += manualSpin * dt * 2.9
      } else {
        turntableRef.value.rotation.y += (0.44 + extraSpinVel) * dt
      }
    }
  }

  // Playful elastic hop + squash/stretch when switching character/kart/suit
  if (bounceTimer > 0) {
    bounceTimer = Math.max(0, bounceTimer - dt)
    const p = 1 - bounceTimer / 0.44
    const hop = Math.sin(p * Math.PI) * 0.26
    const squash = 1 + Math.sin(p * Math.PI * 2) * 0.07 * (1 - p)
    motion.hopOffset = hop
    if (kartBounceRef.value) {
      kartBounceRef.value.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash))
    }
  } else {
    motion.hopOffset = 0
    if (kartBounceRef.value) {
      kartBounceRef.value.scale.set(1, 1, 1)
    }
  }

  if (boostFlashTimer > 0) {
    boostFlashTimer = Math.max(0, boostFlashTimer - dt)
    motion.boostActive = boostFlashTimer > 0
  } else {
    motion.boostActive = false
  }

  // Rim light pulse on selection
  if (lightFlare > 0) {
    lightFlare = Math.max(0, lightFlare - dt * 2.4)
  }
  if (rimLightRef.value) {
    rimLightRef.value.intensity = 2.6 + Math.sin(time * 2.4) * 0.35 + lightFlare * 5.2
  }

  // Subtle idle wheel & steering motion
  motion.speed = boostFlashTimer > 0 ? 14 : 1.35
  motion.steer = Math.sin(time * 0.85) * 0.65

  // Smoothly swoop camera between Play / Garage / Driver-Zoom presets
  if (driverFocusTimer > 0) {
    driverFocusTimer = Math.max(0, driverFocusTimer - dt)
  }

  const distScale = props.cameraDistance
  const swayX = Math.sin(time * 0.45) * 0.14
  const swayY = Math.cos(time * 0.6) * 0.06

  if (driverFocusTimer > 0 && props.preset !== 'compact') {
    targetCamPos.set((1.85 + swayX) * distScale, (1.68 + swayY) * distScale, 2.38 * distScale)
    targetLookAt.set(0, 1.05, 0)
  } else if (props.preset === 'garage') {
    targetCamPos.set((2.32 + swayX) * distScale, (1.58 + swayY) * distScale, 2.88 * distScale)
    targetLookAt.set(0, 0.86, 0)
  } else if (props.preset === 'compact') {
    targetCamPos.set(2.7 * distScale, 1.9 * distScale, 3.35 * distScale)
    targetLookAt.set(0, 0.85, 0)
  } else {
    targetCamPos.set((2.92 + swayX) * distScale, (1.98 + swayY) * distScale, 3.62 * distScale)
    targetLookAt.set(0, 0.78, 0)
  }

  const camBlend = 1 - Math.exp(-5.2 * dt)
  currentCamPos.lerp(targetCamPos, camBlend)
  currentLookAt.lerp(targetLookAt, camBlend)

  if (cameraRef.value) {
    cameraRef.value.position.copy(currentCamPos)
    cameraRef.value.lookAt(currentLookAt)
  }

  // Drift ambient light motes gently upward
  for (const m of motes) {
    m.angle += m.speed * dt
    m.y += m.vy * dt
    if (m.y > 2.8) m.y = 0.08
    m.mesh.position.set(
      Math.cos(m.angle) * m.radius,
      m.y,
      Math.sin(m.angle) * m.radius
    )
    m.mesh.rotation.y += dt * 1.6
    m.mesh.rotation.x += dt * 0.9
  }
})
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[2.92 * props.cameraDistance, 1.98 * props.cameraDistance, 3.62 * props.cameraDistance]"
    :look-at="[0, 0.78, 0]"
    :fov="38"
  />

  <!-- Pit-lane studio lighting -->
  <TresHemisphereLight
    :args="['#e0f2fe', '#1c1917', 0.9]"
  />
  <TresDirectionalLight
    :position="[4.5, 7, 5]"
    :intensity="2.15"
    color="#fff7ed"
    cast-shadow
  />
  <TresDirectionalLight
    :position="[-5, 3.5, -4]"
    :intensity="1.2"
    :color="props.secondaryColor"
  />
  <TresPointLight
    ref="rimLightRef"
    :position="[0, 2.7, -3.1]"
    :intensity="2.6"
    :color="props.accentColor"
    :distance="11"
  />

  <!-- Ambient floating showroom motes -->
  <TresGroup ref="motesGroupRef" />

  <!-- Dark asphalt garage floor -->
  <TresMesh
    :position="[0, -0.05, 0]"
    :rotation="[-Math.PI / 2, 0, 0]"
    receive-shadow
  >
    <TresCircleGeometry :args="[16, 48]" />
    <TresMeshStandardMaterial
      color="#13161d"
      :roughness="0.9"
      :metalness="0.1"
    />
  </TresMesh>

  <!-- Raised pit-lane turntable plinth -->
  <TresGroup ref="turntableRef">
    <TresMesh
      :position="[0, -0.02, 0]"
      receive-shadow
    >
      <TresCylinderGeometry :args="[2.18, 2.34, 0.08, 48]" />
      <TresMeshStandardMaterial
        color="#1d212a"
        :roughness="0.65"
        :metalness="0.3"
      />
    </TresMesh>

    <!-- Primary suit accent ring -->
    <TresMesh
      :position="[0, 0.025, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[2.04, 2.15, 64]" />
      <TresMeshBasicMaterial :color="props.accentColor" />
    </TresMesh>

    <!-- Inner secondary suit trim ring -->
    <TresMesh
      :position="[0, 0.024, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[1.68, 1.72, 64]" />
      <TresMeshBasicMaterial
        :color="props.secondaryColor"
        transparent
        :opacity="0.55"
      />
    </TresMesh>

    <TresGroup ref="kartBounceRef">
      <KartModel
        :car="props.car"
        :avatar="props.avatar"
        :motion="motion"
      />
    </TresGroup>
  </TresGroup>
</template>
