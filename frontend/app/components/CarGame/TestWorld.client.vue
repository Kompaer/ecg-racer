<script setup lang="ts">
import { shallowRef, computed } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { Physics, RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import { useCarControls } from '~/composables/useCarControls'
import type {
  RoomPlayer,
  RemotePlayerEntry,
  CarTransformState
} from '~/composables/useMultiplayerSession'

const props = defineProps<{
  localPlayer: RoomPlayer | null
  remotePlayers: RemotePlayerEntry[]
}>()

const emit = defineEmits<{
  syncTransform: [payload: Omit<CarTransformState, 'timestamp'>]
}>()

interface ScatteredCube {
  id: string
  position: [number, number, number]
  size: [number, number, number]
  color: string
}

const SCATTERED_CUBES: ScatteredCube[] = [
  { id: 'c1', position: [-14, 1.25, -12], size: [2.5, 2.5, 2.5], color: '#f59e0b' },
  { id: 'c2', position: [14, 1.5, -14], size: [3, 3, 3], color: '#10b981' },
  { id: 'c3', position: [0, 1, -22], size: [4, 2, 2], color: '#3b82f6' },
  { id: 'c4', position: [-22, 2, -26], size: [3.5, 4, 3.5], color: '#8b5cf6' },
  { id: 'c5', position: [20, 1.25, -28], size: [2.5, 2.5, 2.5], color: '#ec4899' },
  { id: 'c6', position: [-10, 1, -36], size: [2, 2, 2], color: '#06b6d4' },
  { id: 'c7', position: [12, 1.75, -38], size: [3.5, 3.5, 3.5], color: '#f97316' },
  { id: 'c8', position: [-28, 1.5, -8], size: [3, 3, 3], color: '#14b8a6' },
  { id: 'c9', position: [26, 1, -6], size: [2, 2, 4], color: '#eab308' },
  { id: 'c10', position: [-18, 1.25, 14], size: [2.5, 2.5, 2.5], color: '#6366f1' },
  { id: 'c11', position: [18, 1.5, 16], size: [3, 3, 3], color: '#ec4899' },
  { id: 'c12', position: [0, 1.5, 24], size: [5, 3, 2.5], color: '#f59e0b' },
  { id: 'c13', position: [-26, 2, 28], size: [4, 4, 4], color: '#10b981' },
  { id: 'c14', position: [28, 1.25, 30], size: [2.5, 2.5, 2.5], color: '#3b82f6' },
  { id: 'c15', position: [-8, 1, 38], size: [2, 2, 2], color: '#8b5cf6' },
  { id: 'c16', position: [10, 1.5, 42], size: [3, 3, 3], color: '#06b6d4' },
  { id: 'c17', position: [-38, 1.75, -22], size: [3.5, 3.5, 3.5], color: '#f43f5e' },
  { id: 'c18', position: [38, 1.75, -20], size: [3.5, 3.5, 3.5], color: '#a855f7' },
  { id: 'c19', position: [-36, 1.25, 18], size: [2.5, 2.5, 2.5], color: '#eab308' },
  { id: 'c20', position: [36, 1.5, 20], size: [3, 3, 3], color: '#14b8a6' },
  { id: 'c21', position: [-16, 1.5, -52], size: [4, 3, 2], color: '#f97316' },
  { id: 'c22', position: [16, 1.5, -52], size: [4, 3, 2], color: '#3b82f6' },
  { id: 'c23', position: [0, 2, -62], size: [6, 4, 3], color: '#10b981' },
  { id: 'c24', position: [0, 1.25, 55], size: [4, 2.5, 4], color: '#ec4899' }
]

const spawnPosition = computed<[number, number, number]>(() => {
  const s = props.localPlayer?.state
  if (s) {
    return [s.x, s.y, s.z]
  }
  return [0, 1, 0]
})

const carColor = computed(() => props.localPlayer?.color || '#e63946')

const carBodyRef = shallowRef<ExposedRigidBody | null>(null)
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const { drive } = useCarControls()

const cameraOffset = new THREE.Vector3(0, 6, 12)
const lookAtOffset = new THREE.Vector3(0, 1, -4)
const currentCameraPos = new THREE.Vector3(0, 10, 15)
const currentLookAt = new THREE.Vector3(0, 0, 0)
const desiredCameraPos = new THREE.Vector3()
const desiredLookAt = new THREE.Vector3()
const carPosition = new THREE.Vector3()
const carQuaternion = new THREE.Quaternion()
let isCameraInitialized = false
let lastSync = 0

const { onBeforeRender } = useLoop()

// 1. Process local driving controls before the physics world steps (priority -1)
onBeforeRender(({ delta }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const pos = rawBody.translation()
  if (pos.y < -15) {
    rawBody.setTranslation({ x: 0, y: 1.5, z: 0 }, true)
    rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
    rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
    return
  }

  drive(rawBody, delta)
}, -1)

// 2. Smoothly follow the local car and broadcast state at ~30Hz after physics step (priority 1)
onBeforeRender(({ delta, camera }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const pos = rawBody.translation()
  const rot = rawBody.rotation()
  const vel = rawBody.linvel()
  const ang = rawBody.angvel()

  carPosition.set(pos.x, pos.y, pos.z)
  carQuaternion.set(rot.x, rot.y, rot.z, rot.w)

  desiredCameraPos.copy(cameraOffset).applyQuaternion(carQuaternion).add(carPosition)
  desiredLookAt.copy(lookAtOffset).applyQuaternion(carQuaternion).add(carPosition)

  const activeCamera = cameraRef.value ?? camera.value
  if (activeCamera) {
    if (!isCameraInitialized) {
      currentCameraPos.copy(desiredCameraPos)
      currentLookAt.copy(desiredLookAt)
      isCameraInitialized = true
    } else {
      const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
      const posSmoothing = 1 - Math.exp(-7 * dt)
      const lookSmoothing = 1 - Math.exp(-14 * dt)
      currentCameraPos.lerp(desiredCameraPos, posSmoothing)
      currentLookAt.lerp(desiredLookAt, lookSmoothing)
    }

    activeCamera.position.copy(currentCameraPos)
    activeCamera.lookAt(currentLookAt)
  }

  const now = performance.now()
  if (now - lastSync > 33) {
    emit('syncTransform', {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      qx: rot.x,
      qy: rot.y,
      qz: rot.z,
      qw: rot.w,
      vx: vel.x,
      vy: vel.y,
      vz: vel.z,
      angY: ang.y
    })
    lastSync = now
  }
}, 1)
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[0, 10, 15]"
    :look-at="[0, 0, 0]"
  />
  <TresDirectionalLight
    :position="[25, 35, 20]"
    :intensity="1.6"
    cast-shadow
  />
  <TresAmbientLight :intensity="0.5" />

  <TresGridHelper
    :args="[200, 50, '#334155', '#243b55']"
    :position="[0, 0.11, 0]"
  />

  <Physics
    :gravity="[0, -9.81, 0]"
    time-step="vary"
  >
    <!-- Local Player Car -->
    <RigidBody
      ref="carBodyRef"
      type="dynamic"
      :position="spawnPosition"
      :linear-damping="0.5"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      collider="cuboid"
    >
      <TresMesh cast-shadow>
        <TresBoxGeometry :args="[1.8, 0.6, 3.5]" />
        <TresMeshStandardMaterial :color="carColor" />
      </TresMesh>
    </RigidBody>

    <!-- Remote Players' Cars (smoothly interpolated) -->
    <CarGameRemoteCar
      v-for="peer in remotePlayers"
      :key="peer.id"
      :player="peer"
    />

    <!-- Ground Plane -->
    <RigidBody
      type="fixed"
      :position="[0, -0.1, 0]"
      :friction="0"
      collider="cuboid"
    >
      <TresMesh receive-shadow>
        <TresBoxGeometry :args="[200, 0.4, 200]" />
        <TresMeshStandardMaterial color="#1d3557" />
      </TresMesh>
    </RigidBody>

    <!-- Scattered Cubes with Colliders -->
    <RigidBody
      v-for="cube in SCATTERED_CUBES"
      :key="cube.id"
      type="fixed"
      :position="cube.position"
      collider="cuboid"
    >
      <TresMesh
        cast-shadow
        receive-shadow
      >
        <TresBoxGeometry :args="cube.size" />
        <TresMeshStandardMaterial :color="cube.color" />
      </TresMesh>
    </RigidBody>
  </Physics>
</template>
