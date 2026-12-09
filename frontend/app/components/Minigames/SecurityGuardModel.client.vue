<script setup lang="ts">
import { shallowRef, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { useLoop } from '#imports'
import { loadGltf } from '~/utils/gltfCache'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'

/**
 * Animated Security Guard (`/models/security-dude.glb`) supporting BOTH:
 *  1. Skinned Mixamo skeletons (`mixamorig:*` bones), AND
 *  2. Unskinned multi-part Blender exports (`Arme`, `Hand.001`, `Body`, `Kopf`, `Cube.003`, `Cube.001`, `Füße`)
 *
 * Drives 3 unmistakable animations every frame:
 *  - IDLE: gentle breathing bob + alert left/right head scan looking for suspicious chairs
 *  - WALK: energetic stride bounce, left/right waddle roll, torso twist, foot/leg swing & arm pump
 *  - GRAB: dramatic forward lunge + arms & hands shooting forward when `grabProgress > 0`
 *
 * Speed is read imperatively from `motion.speed` AND world-position delta so animations
 * always respond instantaneously for local players, AI bots, AND remote online players!
 */
const props = withDefaults(
  defineProps<{
    /** Optional fallback speed prop. */
    speed?: number
    /** Imperative mutable motion object (reads `motion.speed` every frame with zero Vue overhead). */
    motion?: KartMotion | null
    /** 0..1 Grab animation intensity (> 0 triggers forward lunge & reach animation). */
    grabProgress?: number
    /** Hide 3rd-person body for the local 1st-person guard camera (renders animated FPS hands instead). */
    firstPersonLocal?: boolean
  }>(),
  {
    speed: 0,
    motion: null,
    grabProgress: 0,
    firstPersonLocal: false
  }
)

const rootRef = shallowRef<THREE.Group | null>(null)
const animPivotRef = shallowRef<THREE.Group | null>(null)
const fpsHandsRef = shallowRef<THREE.Group | null>(null)
const modelObj = shallowRef<THREE.Object3D | null>(null)

interface RigBone {
  bone: THREE.Object3D
  restQuat: THREE.Quaternion
  restPos: THREE.Vector3
}

interface RigidPart {
  obj: THREE.Object3D
  restPos: THREE.Vector3
  restQuat: THREE.Quaternion
}

const rig = new Map<string, RigBone>()
const parts = new Map<string, RigidPart>()
let hasSkinnedMesh = false

let animClock = 0
let smoothedWalk = 0
let baseModelY = 0
let hasPrevWorldPos = false
const prevWorldPos = new THREE.Vector3()
const currWorldPos = new THREE.Vector3()
const tmpEuler = new THREE.Euler()
const tmpQuat = new THREE.Quaternion()

function findBone(name: string): RigBone | undefined {
  return rig.get(name) ?? rig.get(`mixamorig:${name}`)
}

function applyBoneOffset(name: string, rx: number, ry: number, rz: number) {
  const entry = findBone(name)
  if (!entry) return
  tmpEuler.set(rx, ry, rz, 'XYZ')
  tmpQuat.setFromEuler(tmpEuler)
  entry.bone.quaternion.copy(entry.restQuat).multiply(tmpQuat)
}

function applyPartOffset(
  name: string,
  rx: number,
  ry: number,
  rz: number,
  dx = 0,
  dy = 0,
  dz = 0
) {
  const entry = parts.get(name)
  if (!entry) return
  tmpEuler.set(rx, ry, rz, 'XYZ')
  tmpQuat.setFromEuler(tmpEuler)
  entry.obj.quaternion.copy(entry.restQuat).multiply(tmpQuat)
  entry.obj.position.set(
    entry.restPos.x + dx,
    entry.restPos.y + dy,
    entry.restPos.z + dz
  )
}

onMounted(async () => {
  try {
    const gltf = await loadGltf('/models/security-dude.glb')
    const cloned = cloneSkinned(gltf.scene)

    // Normalize scale so Security Guard stands ~1.88m tall with feet cleanly at y = 0
    cloned.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(cloned)
    const size = new THREE.Vector3()
    box.getSize(size)
    const height = size.y > 0.01 ? size.y : 1.85
    const targetScale = 1.88 / height
    cloned.scale.multiplyScalar(targetScale)

    // security-dude.glb already faces -Z natively (matching our controller forward -Z)
    cloned.rotation.y = 0
    cloned.updateMatrixWorld(true)
    const scaledBox = new THREE.Box3().setFromObject(cloned)
    baseModelY = -scaledBox.min.y
    cloned.position.y = baseModelY

    hasSkinnedMesh = false
    rig.clear()
    parts.clear()

    cloned.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        hasSkinnedMesh = true
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        parts.set(obj.name, {
          obj,
          restPos: obj.position.clone(),
          restQuat: obj.quaternion.clone()
        })
      }
      if (obj.name.startsWith('mixamorig:') || (obj as THREE.Bone).isBone) {
        rig.set(obj.name, {
          bone: obj,
          restQuat: obj.quaternion.clone(),
          restPos: obj.position.clone()
        })
      }
    })

    modelObj.value = cloned
  } catch (err) {
    console.warn('[SecurityGuardModel] Failed to load /models/security-dude.glb:', err)
  }
})

onUnmounted(() => {
  rig.clear()
  parts.clear()
  modelObj.value = null
})

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  animClock += dt

  // Measure actual speed from imperative motion object OR real 3D world-position delta!
  let measuredSpeed = Math.abs(props.motion?.speed ?? props.speed ?? 0)
  if (rootRef.value) {
    rootRef.value.getWorldPosition(currWorldPos)
    if (hasPrevWorldPos && dt > 0.0001) {
      const dx = currWorldPos.x - prevWorldPos.x
      const dz = currWorldPos.z - prevWorldPos.z
      const worldSpd = Math.hypot(dx, dz) / dt
      // Ignore sudden respawn teleports (> 35 m/s)
      if (worldSpd < 35) {
        measuredSpeed = Math.max(measuredSpeed, worldSpd)
      }
    }
    prevWorldPos.copy(currWorldPos)
    hasPrevWorldPos = true
  }

  const targetWalk = Math.min(1, Math.max(0, measuredSpeed / 5.2))
  smoothedWalk += (targetWalk - smoothedWalk) * Math.min(1, dt * 11)

  const grab = Math.min(1, Math.max(0, props.grabProgress ?? 0))
  const grabWave = Math.sin(grab * Math.PI)

  const walkFreq = 10.2
  const stride = Math.sin(animClock * walkFreq)
  const strideBounce = Math.abs(Math.cos(animClock * walkFreq))
  const idleBreath = Math.sin(animClock * 2.4)
  const idleScan = Math.sin(animClock * 1.15) * (1 - smoothedWalk)

  // 1. Animate First-Person Guard Arms/Hands (walk bob + dramatic grab lunge!)
  if (props.firstPersonLocal && fpsHandsRef.value) {
    const bobX = stride * 0.035 * smoothedWalk
    const bobY = strideBounce * 0.03 * smoothedWalk + idleBreath * 0.008
    const lungeZ = -grabWave * 0.58
    const lungeY = grabWave * 0.12
    fpsHandsRef.value.position.set(bobX, 1.18 + bobY + lungeY, -0.44 + lungeZ)
    fpsHandsRef.value.rotation.set(grabWave * 0.35, 0, -stride * 0.04 * smoothedWalk)
  }

  // 2. Animate Whole-Body Pivot (works cleanly on BOTH skinned & unskinned models!)
  if (animPivotRef.value && !props.firstPersonLocal) {
    const hopY = strideBounce * 0.11 * smoothedWalk + idleBreath * 0.018 * (1 - smoothedWalk)
    const lungeZ = -grabWave * 0.32
    animPivotRef.value.position.set(0, hopY, lungeZ)
    // Energetic walk waddle roll + subtle forward walk lean + big Grab forward lunge!
    const pitchX = -(0.09 * smoothedWalk + 0.34 * grabWave)
    const yawY = stride * 0.13 * smoothedWalk
    const rollZ = stride * 0.10 * smoothedWalk
    animPivotRef.value.rotation.set(pitchX, yawY, rollZ)
  }

  if (!modelObj.value || props.firstPersonLocal) return

  if (hasSkinnedMesh) {
    // Path A: True Skinned Mixamo Skeleton
    applyBoneOffset('Spine', idleBreath * 0.03 + grabWave * 0.28, stride * 0.08 * smoothedWalk, 0)
    applyBoneOffset('Spine1', idleBreath * 0.02 + grabWave * 0.18, stride * 0.06 * smoothedWalk, 0)
    applyBoneOffset('Head', -grabWave * 0.16, idleScan * 0.25, 0)

    applyBoneOffset('LeftUpLeg', stride * 0.65 * smoothedWalk, 0, 0)
    applyBoneOffset('RightUpLeg', -stride * 0.65 * smoothedWalk, 0, 0)
    applyBoneOffset('LeftLeg', Math.max(0, -stride * 0.72) * smoothedWalk, 0, 0)
    applyBoneOffset('RightLeg', Math.max(0, stride * 0.72) * smoothedWalk, 0, 0)

    const grabReachX = -1.15 * grabWave
    const idleDropZ = 0.92 * (1 - grabWave * 0.75)
    applyBoneOffset('LeftArm', -stride * 0.55 * smoothedWalk * (1 - grabWave) + grabReachX, 0, idleDropZ)
    applyBoneOffset('RightArm', stride * 0.55 * smoothedWalk * (1 - grabWave) + grabReachX, 0, -idleDropZ)
    applyBoneOffset('LeftForeArm', -0.25 - 0.25 * smoothedWalk - 0.35 * grabWave, 0, 0)
    applyBoneOffset('RightForeArm', -0.25 - 0.25 * smoothedWalk - 0.35 * grabWave, 0, 0)
  } else {
    // Path B: Unskinned Rigid Sub-Meshes in security-dude.glb (Armature is Z-up, 100cm scale!)
    // Local Armature axes: X = left/right, Y = forward/back, Z = up/down (negative Z is UP!)
    const breathZ = -idleBreath * 2.2
    const walkBobZ = -strideBounce * 4.5 * smoothedWalk

    // Head + Cap/Visor: alert idle scanning + slight walk counter-stabilization
    // (In Armature local coords, -Y is forward -> world -Z, and -Z is up -> world +Y!)
    const headScanRot = idleScan * 0.32
    applyPartOffset('Kopf', grabWave * 0.22, headScanRot, 0, 0, -grabWave * 8, breathZ + walkBobZ)
    applyPartOffset('Cube.003', grabWave * 0.22, headScanRot, 0, 0, -grabWave * 8, breathZ + walkBobZ)

    // Torso: rhythmic breathing & step sway
    applyPartOffset('Body', -grabWave * 0.16, stride * 0.08 * smoothedWalk, 0, 0, -grabWave * 5, breathZ)

    // Arms & Hands: swing briskly during walk & shoot forward dramatically on GRAB!
    const armWalkPitch = stride * 0.22 * smoothedWalk
    const armGrabPitch = 0.82 * grabWave
    applyPartOffset('Arme', armWalkPitch + armGrabPitch, 0, stride * 0.08 * smoothedWalk, 0, -grabWave * 36 - stride * 8 * smoothedWalk, breathZ - grabWave * 14)
    applyPartOffset('Hand.001', armWalkPitch + armGrabPitch * 1.1, 0, 0, 0, -grabWave * 48 - stride * 12 * smoothedWalk, breathZ - grabWave * 18)

    // Legs & Feet: crisp alternating march tilt!
    applyPartOffset('Cube.001', stride * 0.14 * smoothedWalk, 0, stride * 0.09 * smoothedWalk, 0, -stride * 6 * smoothedWalk, 0)
    applyPartOffset('Füße', -stride * 0.24 * smoothedWalk, 0, -stride * 0.12 * smoothedWalk, 0, stride * 10 * smoothedWalk, -strideBounce * 6 * smoothedWalk)
  }
})
</script>

<template>
  <TresGroup ref="rootRef">
    <!-- Animated 3rd-Person Security Guard Body (visible to all hiders, bots & spectators!) -->
    <TresGroup ref="animPivotRef">
      <primitive
        v-if="modelObj && !firstPersonLocal"
        :object="modelObj"
      />
    </TresGroup>

    <!-- Security Flashlight Glow Beam -->
    <TresPointLight
      :position="[0, 1.55, -1.2]"
      color="#fef08a"
      :intensity="firstPersonLocal ? 3.2 : 2.2"
      :distance="11"
      :decay="2"
    />

    <!-- Animated First-Person Guard Sleeves & Gloves (always visible in FPS view — bobs on walk & lunges on GRAB!) -->
    <TresGroup
      v-if="firstPersonLocal"
      ref="fpsHandsRef"
      :position="[0, 1.18, -0.44]"
    >
      <!-- Left Security Sleeve + Glove -->
      <TresGroup :position="[-0.3, 0, 0]">
        <TresMesh :position="[0, -0.02, 0.16]">
          <TresBoxGeometry :args="[0.12, 0.12, 0.36]" />
          <TresMeshStandardMaterial color="#1e293b" />
        </TresMesh>
        <TresMesh :position="[0, 0, -0.06]">
          <TresBoxGeometry :args="[0.13, 0.11, 0.14]" />
          <TresMeshStandardMaterial color="#0f172a" />
        </TresMesh>
      </TresGroup>
      <!-- Right Security Sleeve + Glove + Flashlight -->
      <TresGroup :position="[0.3, 0, 0]">
        <TresMesh :position="[0, -0.02, 0.16]">
          <TresBoxGeometry :args="[0.12, 0.12, 0.36]" />
          <TresMeshStandardMaterial color="#1e293b" />
        </TresMesh>
        <TresMesh :position="[0, 0, -0.06]">
          <TresBoxGeometry :args="[0.13, 0.11, 0.14]" />
          <TresMeshStandardMaterial color="#0f172a" />
        </TresMesh>
        <!-- Mini Security Flashlight -->
        <TresMesh
          :position="[0, 0.05, -0.14]"
          :rotation="[Math.PI / 2, 0, 0]"
        >
          <TresCylinderGeometry :args="[0.032, 0.026, 0.22, 12]" />
          <TresMeshStandardMaterial
            color="#334155"
            emissive="#fef08a"
            :emissive-intensity="0.45"
          />
        </TresMesh>
      </TresGroup>
    </TresGroup>
  </TresGroup>
</template>
