<script setup lang="ts">
import { shallowRef, computed, watch } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { DEFAULT_AVATAR, sanitizeAvatarSelection } from '~/types/avatar'
import { sampleGhostAtTime } from '~/types/ghost'
import type { GhostRecording } from '~/types/ghost'

/**
 * Translucent holographic 3D Ghost Racer that replays a saved record run
 * with zero physics collisions (you drive right through it).
 */
const props = defineProps<{
  ghost: GhostRecording
  car?: CarData | null
  /** Live elapsed race clock in ms (0 before GO). */
  getElapsedMs: () => number
}>()

const fallbackCar = createDefaultOfficeChairCar()
const resolvedCar = computed<CarData>(() => props.car ?? fallbackCar)
const resolvedAvatar = computed(() =>
  sanitizeAvatarSelection(props.ghost.avatar ?? DEFAULT_AVATAR)
)

const ghostGroupRef = shallowRef<THREE.Group | null>(null)
const motion: KartMotion = { speed: 0, steer: 0, boostActive: false }

const styledMeshes = new WeakSet<THREE.Mesh>()
const ghostTint = new THREE.Color('#00f5ff')
let tintCheckTimer = 0

function applyGhostMaterialPass(root: THREE.Object3D | null) {
  if (!root) return
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || styledMeshes.has(obj)) return
    styledMeshes.add(obj)
    obj.castShadow = false
    obj.receiveShadow = false

    const applyToMat = (mat: THREE.Material): THREE.Material => {
      const cloned = mat.clone()
      cloned.transparent = true
      cloned.opacity = 0.42
      cloned.depthWrite = false
      if ('emissive' in cloned && cloned.emissive instanceof THREE.Color) {
        cloned.emissive.copy(ghostTint)
        if ('emissiveIntensity' in cloned && typeof cloned.emissiveIntensity === 'number') {
          cloned.emissiveIntensity = 0.45
        }
      }
      return cloned
    }

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(applyToMat)
    } else if (obj.material) {
      obj.material = applyToMat(obj.material)
    }
  })
}

watch(() => props.ghost.id, () => {
  tintCheckTimer = 0
})

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const group = ghostGroupRef.value
  if (!group) return

  // Re-apply holographic transparency once GLTF submeshes finish async mounting
  tintCheckTimer += delta
  if (tintCheckTimer < 4) {
    applyGhostMaterialPass(group)
  }

  const elapsed = props.getElapsedMs()
  const pose = sampleGhostAtTime(props.ghost.frames, Math.max(0, elapsed))
  if (!pose) {
    group.visible = false
    return
  }

  group.visible = !pose.finished || elapsed < props.ghost.timeMs + 3000
  group.position.set(pose.x, pose.y + 0.06, pose.z)
  group.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw)

  motion.speed = pose.speed
  motion.steer = pose.steer
})
</script>

<template>
  <TresGroup ref="ghostGroupRef">
    <KartModel
      :car="resolvedCar"
      :avatar="resolvedAvatar"
      :motion="motion"
    />

    <!-- Translucent glowing cyan floor aura ring so the ghost is easy to read ahead -->
    <TresMesh
      :position="[0, 0.14, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[1.1, 1.42, 28]" />
      <TresMeshBasicMaterial
        color="#00f5ff"
        transparent
        :opacity="0.65"
        :depth-write="false"
      />
    </TresMesh>
  </TresGroup>
</template>
