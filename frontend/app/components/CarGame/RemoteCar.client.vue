<script setup lang="ts">
import { shallowRef, computed } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import KartBallCollider from '~/components/Kart/KartBallCollider.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { DEFAULT_AVATAR, sanitizeAvatarSelection } from '~/types/avatar'
import type { RemotePlayerEntry } from '~/composables/useMultiplayerSession'

const props = defineProps<{
  player: RemotePlayerEntry
  car?: CarData | null
  bigHead?: boolean
  mmsBombActive?: boolean
}>()

const fallbackCar = createDefaultOfficeChairCar()
const resolvedCar = computed<CarData>(() => props.car ?? fallbackCar)
const resolvedAvatar = computed(() =>
  sanitizeAvatarSelection(props.player.avatar ?? DEFAULT_AVATAR)
)
const colliderRadius = computed(() =>
  Math.max(0.45, (resolvedCar.value.meta.collider.size[1] || 1.3) * 0.45)
)

const remoteBodyRef = shallowRef<ExposedRigidBody | null>(null)
const motion: KartMotion = { speed: 0, steer: 0 }

const currentPos = new THREE.Vector3(
  props.player.state.x,
  props.player.state.y,
  props.player.state.z
)
const targetPos = new THREE.Vector3(
  props.player.state.x,
  props.player.state.y,
  props.player.state.z
)
const currentQuat = new THREE.Quaternion(
  props.player.state.qx,
  props.player.state.qy,
  props.player.state.qz,
  props.player.state.qw
)
const targetQuat = new THREE.Quaternion(
  props.player.state.qx,
  props.player.state.qy,
  props.player.state.qz,
  props.player.state.qw
)
const yawDeltaQuat = new THREE.Quaternion()
const upAxis = new THREE.Vector3(0, 1, 0)
const forwardVec = new THREE.Vector3()
let initialized = false

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const s = props.player.state
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)

  // Short dead-reckoning prediction between ~30Hz network snapshots
  const predictionDt = Math.min(
    Math.max((performance.now() - props.player.lastReceivedAt) / 1000, 0),
    0.1
  )

  targetPos.set(
    s.x + (s.vx || 0) * predictionDt,
    s.y,
    s.z + (s.vz || 0) * predictionDt
  )
  targetQuat.set(s.qx, s.qy, s.qz, s.qw)

  if (s.angY) {
    yawDeltaQuat.setFromAxisAngle(upAxis, s.angY * predictionDt)
    targetQuat.premultiply(yawDeltaQuat).normalize()
  }

  if (!initialized || currentPos.distanceToSquared(targetPos) > 400) {
    currentPos.copy(targetPos)
    currentQuat.copy(targetQuat)
    initialized = true
  } else {
    const posAlpha = 1 - Math.exp(-15 * dt)
    const rotAlpha = 1 - Math.exp(-18 * dt)
    currentPos.lerp(targetPos, posAlpha)
    currentQuat.slerp(targetQuat, rotAlpha)
  }

  // Update wheel spin & steering from synced velocity
  forwardVec.set(0, 0, -1).applyQuaternion(currentQuat).normalize()
  motion.speed = (s.vx || 0) * forwardVec.x + (s.vz || 0) * forwardVec.z
  motion.steer = typeof s.steer === 'number'
    ? s.steer
    : Math.max(-1, Math.min(1, (s.angY || 0) / 2.2))
  motion.shieldActive = Boolean(s.shieldActive)
  motion.bigHead = Boolean(props.bigHead)
  motion.mmsBombActive = Boolean(props.mmsBombActive)

  const rawBody = remoteBodyRef.value?.instance
  if (rawBody) {
    rawBody.setNextKinematicTranslation(currentPos)
    rawBody.setNextKinematicRotation(currentQuat)
  }

  const group = remoteBodyRef.value?.group
  if (group) {
    group.position.copy(currentPos)
    group.quaternion.copy(currentQuat)
  }
}, -1)
</script>

<template>
  <RigidBody
    ref="remoteBodyRef"
    type="kinematic"
    :position="[player.state.x, player.state.y, player.state.z]"
    :friction="0"
    :collider="false"
  >
    <KartBallCollider
      :radius="colliderRadius"
      :friction="0"
    />

    <KartModel
      :car="resolvedCar"
      :avatar="resolvedAvatar"
      :motion="motion"
    />
  </RigidBody>
</template>
