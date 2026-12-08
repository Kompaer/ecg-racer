<script setup lang="ts">
import { shallowRef, computed, watch } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import CampusItemBox from '~/components/CourseEditor/CampusItemBox.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import VrTeleportBeam3D from '~/components/Race/VrTeleportBeam3D.client.vue'
import FantaBottleHazard3D from '~/components/Race/FantaBottleHazard3D.client.vue'
import type { MinimapRacerMarker } from '~/components/Race/RaceMinimap.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { DEFAULT_AVATAR, getSuitCombo, sanitizeAvatarSelection } from '~/types/avatar'
import type { CourseData } from '~/types/course'
import type { TrackHazardEntry, VrTeleportBeamEffect } from '~/types/items'
import type { RemotePlayerEntry } from '~/composables/useMultiplayerSession'

export type SpectatorCameraMode = 'chase' | 'heli' | 'facecam'

export interface SpectatorTelemetry {
  watchedId: string | null
  speedKmh: number
  minimapRacers: MinimapRacerMarker[]
}

/**
 * Lightweight, physics-free 3D Broadcast Spectator Scene.
 * Interpolates all racing RemotePlayers, tracks the chosen driver with 3 TV camera modes
 * (Chase, Heli Drone, Face-Cam), and renders live VR Teleport beams & Fanta hazards.
 */
const props = withDefaults(
  defineProps<{
    course: CourseData
    racers: RemotePlayerEntry[]
    carsById?: Record<string, CarData>
    watchedPlayerId: string | null
    cameraMode?: SpectatorCameraMode
    hazards?: TrackHazardEntry[]
    vrBeams?: VrTeleportBeamEffect[]
  }>(),
  {
    carsById: () => ({}),
    cameraMode: 'chase',
    hazards: () => [],
    vrBeams: () => []
  }
)

const emit = defineEmits<{
  telemetry: [data: SpectatorTelemetry]
}>()

const fallbackCar = createDefaultOfficeChairCar()
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const kartGroups = new Map<string, THREE.Group>()

interface SmoothRacerPose {
  pos: THREE.Vector3
  quat: THREE.Quaternion
  targetPos: THREE.Vector3
  targetQuat: THREE.Quaternion
  motion: KartMotion
  speedMs: number
  initialized: boolean
}

const smoothPoses = new Map<string, SmoothRacerPose>()

function getOrCreatePose(r: RemotePlayerEntry): SmoothRacerPose {
  let pose = smoothPoses.get(r.id)
  if (!pose) {
    pose = {
      pos: new THREE.Vector3(r.state.x, r.state.y, r.state.z),
      quat: new THREE.Quaternion(r.state.qx, r.state.qy, r.state.qz, r.state.qw),
      targetPos: new THREE.Vector3(r.state.x, r.state.y, r.state.z),
      targetQuat: new THREE.Quaternion(r.state.qx, r.state.qy, r.state.qz, r.state.qw),
      motion: { speed: 0, steer: 0, shieldActive: false },
      speedMs: 0,
      initialized: false
    }
    smoothPoses.set(r.id, pose)
  }
  return pose
}

function setKartGroupRef(id: string, el: unknown) {
  const obj = el as THREE.Group | null
  if (obj) kartGroups.set(id, obj)
  else kartGroups.delete(id)
}

function getCar(kartId: string): CarData {
  return props.carsById?.[kartId] ?? fallbackCar
}

const racingPlayers = computed(() => props.racers.filter(r => r.status === 'racing'))

watch(racingPlayers, (list) => {
  const ids = new Set(list.map(r => r.id))
  for (const id of smoothPoses.keys()) {
    if (!ids.has(id)) smoothPoses.delete(id)
  }
})

// Camera smoothing vectors
const camPos = new THREE.Vector3(0, 14, 24)
const camLook = new THREE.Vector3(0, 1, 0)
const desiredPos = new THREE.Vector3()
const desiredLook = new THREE.Vector3()
const forwardVec = new THREE.Vector3()
const yawDeltaQuat = new THREE.Quaternion()
const upAxis = new THREE.Vector3(0, 1, 0)
let camInitialized = false
let orbitClock = 0
let lastTelemetryEmit = 0

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta, camera }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  orbitClock += dt
  const now = performance.now()

  // 1. Interpolate every live racing kart
  for (const r of racingPlayers.value) {
    const pose = getOrCreatePose(r)
    const s = r.state
    const predDt = Math.min(Math.max((now - r.lastReceivedAt) / 1000, 0), 0.1)

    pose.targetPos.set(
      s.x + (s.vx || 0) * predDt,
      s.y,
      s.z + (s.vz || 0) * predDt
    )
    pose.targetQuat.set(s.qx, s.qy, s.qz, s.qw)
    if (s.angY) {
      yawDeltaQuat.setFromAxisAngle(upAxis, s.angY * predDt)
      pose.targetQuat.premultiply(yawDeltaQuat).normalize()
    }

    if (!pose.initialized || pose.pos.distanceToSquared(pose.targetPos) > 400) {
      pose.pos.copy(pose.targetPos)
      pose.quat.copy(pose.targetQuat)
      pose.initialized = true
    } else {
      const posAlpha = 1 - Math.exp(-15 * dt)
      const rotAlpha = 1 - Math.exp(-18 * dt)
      pose.pos.lerp(pose.targetPos, posAlpha)
      pose.quat.slerp(pose.targetQuat, rotAlpha)
    }

    forwardVec.set(0, 0, -1).applyQuaternion(pose.quat).normalize()
    const fwdSpeed = (s.vx || 0) * forwardVec.x + (s.vz || 0) * forwardVec.z
    pose.speedMs = Math.hypot(s.vx || 0, s.vz || 0)
    pose.motion.speed = fwdSpeed
    pose.motion.steer = typeof s.steer === 'number' ? s.steer : Math.max(-1, Math.min(1, (s.angY || 0) / 2.2))
    pose.motion.shieldActive = Boolean(s.shieldActive)
    pose.motion.boostActive = pose.speedMs > 26

    const grp = kartGroups.get(r.id)
    if (grp) {
      grp.position.copy(pose.pos)
      grp.quaternion.copy(pose.quat)
    }
  }

  // 2. Drive the TV Broadcast Camera onto the watched racer
  const activeCam = cameraRef.value ?? camera.value
  const targetRacer = racingPlayers.value.find(r => r.id === props.watchedPlayerId) ?? racingPlayers.value[0] ?? null
  const targetPose = targetRacer ? smoothPoses.get(targetRacer.id) ?? null : null

  if (activeCam && targetPose) {
    forwardVec.set(0, 0, -1).applyQuaternion(targetPose.quat).normalize()

    if (props.cameraMode === 'heli') {
      const angle = orbitClock * 0.42
      desiredPos.set(
        targetPose.pos.x + Math.cos(angle) * 16 - forwardVec.x * 6,
        targetPose.pos.y + 13.5,
        targetPose.pos.z + Math.sin(angle) * 16 - forwardVec.z * 6
      )
      desiredLook.set(
        targetPose.pos.x + forwardVec.x * 3,
        targetPose.pos.y + 1.0,
        targetPose.pos.z + forwardVec.z * 3
      )
    } else if (props.cameraMode === 'facecam') {
      // Dramatic front-hood broadcast camera looking right back at the driver's face!
      desiredPos.set(
        targetPose.pos.x + forwardVec.x * 4.4,
        targetPose.pos.y + 2.15,
        targetPose.pos.z + forwardVec.z * 4.4
      )
      desiredLook.set(
        targetPose.pos.x - forwardVec.x * 1.2,
        targetPose.pos.y + 1.3,
        targetPose.pos.z - forwardVec.z * 1.2
      )
    } else {
      // Classic smooth broadcast Chase Cam
      desiredPos.set(
        targetPose.pos.x - forwardVec.x * 7.8,
        targetPose.pos.y + 4.0,
        targetPose.pos.z - forwardVec.z * 7.8
      )
      desiredLook.set(
        targetPose.pos.x + forwardVec.x * 4.5,
        targetPose.pos.y + 1.4,
        targetPose.pos.z + forwardVec.z * 4.5
      )
    }

    if (!camInitialized || camPos.distanceToSquared(desiredPos) > 1600) {
      camPos.copy(desiredPos)
      camLook.copy(desiredLook)
      camInitialized = true
    } else {
      const lerpAlpha = 1 - Math.exp(-(props.cameraMode === 'facecam' ? 14 : 7.5) * dt)
      camPos.lerp(desiredPos, lerpAlpha)
      camLook.lerp(desiredLook, 1 - Math.exp(-10 * dt))
    }

    activeCam.position.copy(camPos)
    activeCam.lookAt(camLook)

    if (activeCam instanceof THREE.PerspectiveCamera) {
      const targetFov = props.cameraMode === 'heli'
        ? 52
        : props.cameraMode === 'facecam'
          ? 54
          : Math.min(72, 58 + (targetPose.speedMs / 30) * 11)
      if (Math.abs(activeCam.fov - targetFov) > 0.05) {
        activeCam.fov += (targetFov - activeCam.fov) * Math.min(1, dt * 6)
        activeCam.updateProjectionMatrix()
      }
    }
  } else if (activeCam) {
    // Fallback sweeping aerial shot over track origin if no racers yet
    desiredPos.set(Math.cos(orbitClock * 0.25) * 42, 26, Math.sin(orbitClock * 0.25) * 42)
    activeCam.position.lerp(desiredPos, Math.min(1, dt * 3))
    activeCam.lookAt(0, 2, 0)
  }

  // 3. Emit live telemetry & minimap markers at ~20Hz
  if (now - lastTelemetryEmit > 50) {
    lastTelemetryEmit = now
    const minimapRacers: MinimapRacerMarker[] = racingPlayers.value.map((r) => {
      const p = smoothPoses.get(r.id)
      return {
        id: r.id,
        name: r.name,
        faceId: r.avatar?.faceId || DEFAULT_AVATAR.faceId,
        color: r.id === targetRacer?.id
          ? '#ffd60a'
          : (r.color || getSuitCombo(r.avatar?.suitComboId).suit1 || '#00e5ff'),
        x: p ? p.pos.x : r.state.x,
        z: p ? p.pos.z : r.state.z,
        isLocal: r.id === targetRacer?.id
      }
    })
    emit('telemetry', {
      watchedId: targetRacer?.id ?? null,
      speedKmh: targetPose ? Math.round(targetPose.speedMs * 3.6) : 0,
      minimapRacers
    })
  }
})
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[0, 18, 28]"
    :look-at="[0, 0, 0]"
    :far="2000"
  />
  <TresDirectionalLight
    :position="[35, 55, 25]"
    :intensity="1.6"
    cast-shadow
  />
  <TresAmbientLight :intensity="0.58" />

  <!-- 1. Course Visual Meshes -->
  <TresGroup
    v-for="mesh in course.meshes"
    :key="mesh.id"
    :position="mesh.transform.pos"
    :quaternion="mesh.transform.rot"
    :scale="mesh.transform.scale"
  >
    <CourseEditorGltfModel
      v-if="mesh.file && mesh.file.trim().length > 0"
      :src="mesh.file"
      :fallback-color="mesh.color || '#64748b'"
    />
    <TresMesh
      v-else
      cast-shadow
      receive-shadow
    >
      <TresCylinderGeometry
        v-if="mesh.primitive === 'cylinder'"
        :args="[0.5, 0.5, 1, 24]"
      />
      <TresSphereGeometry
        v-else-if="mesh.primitive === 'sphere'"
        :args="[0.5, 24, 24]"
      />
      <TresPlaneGeometry
        v-else-if="mesh.primitive === 'plane'"
        :args="[1, 1]"
      />
      <TresBoxGeometry
        v-else
        :args="[1, 1, 1]"
      />
      <TresMeshStandardMaterial :color="mesh.color || '#64748b'" />
    </TresMesh>
  </TresGroup>

  <!-- 2. Prismatic Campus Mystery Item Boxes -->
  <CampusItemBox
    v-for="(item, idx) in course.items"
    :key="item.id"
    :position="item.transform.pos"
    :scale="item.transform.scale"
    :phase-offset="idx * 0.85"
  />

  <!-- 3. Active Fanta Bottles & VR Teleport Beams -->
  <FantaBottleHazard3D
    v-for="hazard in hazards"
    :key="hazard.id"
    :hazard="hazard"
  />
  <VrTeleportBeam3D :beams="vrBeams" />

  <!-- 4. Live Interpolated Racing Karts -->
  <TresGroup
    v-for="racer in racingPlayers"
    :key="`spec-${racer.id}`"
    :ref="(el: unknown) => setKartGroupRef(racer.id, el)"
    :position="[racer.state.x, racer.state.y, racer.state.z]"
  >
    <KartModel
      :car="getCar(racer.kartId)"
      :avatar="sanitizeAvatarSelection(racer.avatar)"
      :motion="getOrCreatePose(racer).motion"
    />
  </TresGroup>
</template>
