<!-- components/GameWorld.vue -->
<script setup lang="ts">
import { shallowRef, onMounted } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { Physics, RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import { useCarControls } from '~/composables/useCarControls'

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

let ws: WebSocket | null = null
let lastSync = 0

onMounted(() => {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  ws = new WebSocket(`${protocol}//${location.host}/_ws`)
})

// useLoop is safely inside the TresCanvas context
const { onBeforeRender } = useLoop()

// 1. Process local controls before the physics world steps (priority -1)
onBeforeRender(({ delta }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  drive(rawBody, delta)
}, -1)

// 2. Smoothly follow the car and broadcast transforms after physics & RigidBody sync (priority 1)
onBeforeRender(({ delta, camera }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const pos = rawBody.translation()
  const rot = rawBody.rotation()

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

  // Broadcast transforms (~30Hz)
  const now = performance.now()
  if (now - lastSync > 33 && ws?.readyState === WebSocket.OPEN) {
    ws.send(
      JSON.stringify({
        type: 'transform_sync',
        payload: {
          x: pos.x,
          y: pos.y,
          z: pos.z,
          qx: rot.x,
          qy: rot.y,
          qz: rot.z,
          qw: rot.w
        }
      })
    )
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
    :position="[15, 25, 10]"
    :intensity="1.5"
    cast-shadow
  />
  <TresAmbientLight :intensity="0.4" />

  <Physics
    :gravity="[0, -9.81, 0]"
    time-step="vary"
  >
    <!-- Player Car -->
    <RigidBody
      ref="carBodyRef"
      type="dynamic"
      :position="[0, 1, 0]"
      :linear-damping="0.5"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      collider="cuboid"
    >
      <TresMesh cast-shadow>
        <TresBoxGeometry :args="[1.8, 0.6, 3.5]" />
        <TresMeshStandardMaterial color="#e63946" />
      </TresMesh>
    </RigidBody>

    <!-- Ground Track -->
    <RigidBody
      type="fixed"
      :position="[0, 0, 0]"
      :friction="0"
      collider="cuboid"
    >
      <TresMesh receive-shadow>
        <TresBoxGeometry :args="[100, 0.2, 100]" />
        <TresMeshStandardMaterial color="#1d3557" />
      </TresMesh>
    </RigidBody>
  </Physics>
</template>
