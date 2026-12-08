<script setup lang="ts">
import { shallowRef, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import AvatarModel from '~/components/Avatar/AvatarModel.client.vue'
import type { CarData } from '~/types/car'
import type { AvatarSelection } from '~/types/avatar'

export interface KartMotion {
  /** Signed forward speed in m/s (drives wheel spin). */
  speed: number
  /** Steering input -1 (right) .. +1 (left). */
  steer: number
  /** Longitudinal accel factor -1 (brake) .. +1 (accel/boost) for chassis pitch. */
  accel?: number
  /** Locked drift direction: +1 left, -1 right, 0 none. */
  driftDir?: -1 | 0 | 1
  /** Drift mini-turbo charge tier: 0 none, 1 blue, 2 orange, 3 ultra. */
  driftTier?: 0 | 1 | 2 | 3
  /** Visual parabolic hop height in meters. */
  hopOffset?: number
  /** True while boost pad / mushroom / mini-turbo is active. */
  boostActive?: boolean
  /** True while Drehstuhl-Rammbock protective knockback shield is active. */
  shieldActive?: boolean
  /** 0..1 spin-out progress (e.g. slipping on a Fanta-Flasche -> full 720° twirl!). */
  spinOutProgress?: number
  /** 0..1 brief chassis rattle on wall impact. */
  impactJolt?: number
  /** True when Big Head Chaos Rule is active (scales the driver dramatically!). */
  bigHead?: boolean
  /** True when this driver currently carries the burning MMS-Klausur tag bomb! */
  mmsBombActive?: boolean
}

/**
 * Pure visual representation of a kart (body models, wheels, avatar + arcade VFX).
 * Suspension lean, wheel animation, exhaust flames, and drift sparks are updated
 * imperatively from `motion` every frame with zero Vue reactivity overhead.
 */
const props = defineProps<{
  car: CarData
  avatar: AvatarSelection
  motion?: KartMotion
}>()

const chassisRef = shallowRef<THREE.Group | null>(null)
const vfxGroupRef = shallowRef<THREE.Group | null>(null)
const isBigHead = shallowRef(Boolean(props.motion?.bigHead))
const isMmsBomb = shallowRef(Boolean(props.motion?.mmsBombActive))
const steerGroups: Array<THREE.Object3D | null> = []
const spinGroups: Array<THREE.Object3D | null> = []

let spinDistance = 0
let smoothedSteer = 0
let smoothedRoll = 0
let smoothedPitch = 0
let smoothedDriftYaw = 0
let smoothedBoostFlame = 0
let vfxClock = 0

const setSteerRef = (idx: number, el: unknown) => {
  steerGroups[idx] = (el as THREE.Object3D | null) ?? null
}
const setSpinRef = (idx: number, el: unknown) => {
  spinGroups[idx] = (el as THREE.Object3D | null) ?? null
}

// Imperative 3D VFX: twin boost flames + rear-wheel drift sparks
interface SparkParticle {
  mesh: THREE.Mesh
  vx: number
  vy: number
  vz: number
  age: number
  life: number
  active: boolean
}

const flameMeshes: Array<{ outer: THREE.Mesh, inner: THREE.Mesh }> = []
const sparkPool: SparkParticle[] = []
let sparkSpawnAccumulator = 0
const disposableGeos: THREE.BufferGeometry[] = []
const disposableMats: THREE.Material[] = []
let sparkMat: THREE.MeshBasicMaterial | null = null
let flameOuterMat: THREE.MeshBasicMaterial | null = null
let flameInnerMat: THREE.MeshBasicMaterial | null = null
let shieldGroup: THREE.Group | null = null
let shieldRingMat: THREE.MeshBasicMaterial | null = null
let shieldOuterRingMat: THREE.MeshBasicMaterial | null = null
let smoothedShield = 0

const SPARK_COLORS = {
  0: new THREE.Color('#e2e8f0'),
  1: new THREE.Color('#38bdf8'),
  2: new THREE.Color('#fb923c'),
  3: new THREE.Color('#f43f5e')
} as const
const ULTRA_GOLD = new THREE.Color('#fde047')

onMounted(() => {
  const container = vfxGroupRef.value
  if (!container) return

  // 1. Twin Exhaust Boost Flames (pointed toward +Z behind the kart)
  const outerConeGeo = new THREE.ConeGeometry(0.18, 1.05, 8)
  outerConeGeo.rotateX(Math.PI / 2)
  outerConeGeo.translate(0, 0, 0.52)

  const innerConeGeo = new THREE.ConeGeometry(0.1, 0.72, 8)
  innerConeGeo.rotateX(Math.PI / 2)
  innerConeGeo.translate(0, 0, 0.36)

  flameOuterMat = new THREE.MeshBasicMaterial({
    color: '#ff7b00',
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  flameInnerMat = new THREE.MeshBasicMaterial({
    color: '#fff59d',
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })

  disposableGeos.push(outerConeGeo, innerConeGeo)
  disposableMats.push(flameOuterMat, flameInnerMat)

  for (const side of [-0.34, 0.34]) {
    const outer = new THREE.Mesh(outerConeGeo, flameOuterMat)
    outer.position.set(side, 0.42, 0.82)
    outer.visible = false
    const inner = new THREE.Mesh(innerConeGeo, flameInnerMat)
    inner.position.set(side, 0.42, 0.8)
    inner.visible = false
    container.add(outer)
    container.add(inner)
    flameMeshes.push({ outer, inner })
  }

  // 2. Rear-wheel Drift Spark Pool (18 elongated sparks)
  const sparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.32)
  sparkMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  disposableGeos.push(sparkGeo)
  disposableMats.push(sparkMat)

  for (let i = 0; i < 18; i++) {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat)
    mesh.visible = false
    container.add(mesh)
    sparkPool.push({
      mesh,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 0.25,
      active: false
    })
  }

  // 3. Drehstuhl-Rammbock Spinning Knockback Shield Ring + 4 Orbiting Bumper Pods
  shieldGroup = new THREE.Group()
  shieldGroup.visible = false
  shieldGroup.position.set(0, 0.72, 0)

  const innerTorusGeo = new THREE.TorusGeometry(1.42, 0.085, 10, 32)
  innerTorusGeo.rotateX(Math.PI / 2)
  shieldRingMat = new THREE.MeshBasicMaterial({
    color: '#c084fc',
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  const innerTorus = new THREE.Mesh(innerTorusGeo, shieldRingMat)
  shieldGroup.add(innerTorus)

  const outerTorusGeo = new THREE.TorusGeometry(1.62, 0.045, 8, 32)
  outerTorusGeo.rotateX(Math.PI / 2)
  shieldOuterRingMat = new THREE.MeshBasicMaterial({
    color: '#00e5ff',
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  const outerTorus = new THREE.Mesh(outerTorusGeo, shieldOuterRingMat)
  outerTorus.position.y = 0.24
  shieldGroup.add(outerTorus)

  const podGeo = new THREE.OctahedronGeometry(0.24, 0)
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2
    const pod = new THREE.Mesh(podGeo, i % 2 === 0 ? shieldRingMat : shieldOuterRingMat)
    pod.position.set(Math.cos(angle) * 1.52, 0.12, Math.sin(angle) * 1.52)
    shieldGroup.add(pod)
  }

  disposableGeos.push(innerTorusGeo, outerTorusGeo, podGeo)
  disposableMats.push(shieldRingMat, shieldOuterRingMat)
  container.add(shieldGroup)
})

onUnmounted(() => {
  for (const g of disposableGeos) g.dispose()
  for (const m of disposableMats) m.dispose()
  disposableGeos.length = 0
  disposableMats.length = 0
  flameMeshes.length = 0
  sparkPool.length = 0
})

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const motion = props.motion
  if (!motion) return
  const nextBigHead = Boolean(motion.bigHead)
  if (isBigHead.value !== nextBigHead) isBigHead.value = nextBigHead
  const nextMmsBomb = Boolean(motion.mmsBombActive)
  if (isMmsBomb.value !== nextMmsBomb) isMmsBomb.value = nextMmsBomb

  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  vfxClock += dt

  spinDistance -= motion.speed * dt
  smoothedSteer += (motion.steer - smoothedSteer) * Math.min(1, dt * 13)

  // Animate wheels
  props.car.wheels.forEach((wheel, idx) => {
    const steerGroup = steerGroups[idx]
    if (steerGroup) {
      steerGroup.rotation.y = wheel.steerable
        ? THREE.MathUtils.degToRad(wheel.maxSteerAngle) * smoothedSteer
        : 0
    }
    const spinGroup = spinGroups[idx]
    if (spinGroup) {
      spinGroup.rotation.x = (spinDistance / Math.max(0.02, wheel.radius)) * (wheel.spinSpeedMultiplier || 1)
    }
  })

  // Expressive arcade chassis suspension, body roll, pitch & drift slip yaw
  const chassis = chassisRef.value
  const driftDir = motion.driftDir ?? 0
  const driftTier = motion.driftTier ?? 0
  const boostActive = Boolean(motion.boostActive)
  const hopOffset = motion.hopOffset ?? 0
  const accel = motion.accel ?? 0
  const impactJolt = motion.impactJolt ?? 0
  const speedNorm = Math.min(1, Math.abs(motion.speed) / 22)

  if (chassis) {
    const targetDriftYaw = driftDir * 0.34
    const targetRoll = -smoothedSteer * speedNorm * 0.13 - driftDir * 0.11
    const targetPitch = accel * 0.065 + (boostActive ? 0.095 : 0)

    const blend = 1 - Math.exp(-12 * dt)
    smoothedDriftYaw += (targetDriftYaw - smoothedDriftYaw) * blend
    smoothedRoll += (targetRoll - smoothedRoll) * blend
    smoothedPitch += (targetPitch - smoothedPitch) * blend

    const engineBuzz = boostActive
      ? Math.sin(vfxClock * 58) * 0.018
      : speedNorm > 0.1
        ? Math.sin(vfxClock * 36) * 0.005 * speedNorm
        : 0
    const joltRoll = impactJolt > 0.01 ? Math.sin(vfxClock * 75) * impactJolt * 0.14 : 0
    const spinOut = motion.spinOutProgress ?? 0
    const spinOutYaw = spinOut > 0 ? spinOut * Math.PI * 4 : 0
    const spinOutHop = spinOut > 0 ? Math.sin(spinOut * Math.PI) * 0.45 : 0

    chassis.position.y = hopOffset + spinOutHop + engineBuzz
    chassis.rotation.y = smoothedDriftYaw + spinOutYaw
    chassis.rotation.z = smoothedRoll + joltRoll
    chassis.rotation.x = smoothedPitch
  }

  // Update Twin Boost Flames
  const targetFlame = boostActive ? 1 : 0
  smoothedBoostFlame += (targetFlame - smoothedBoostFlame) * Math.min(1, dt * 16)
  if (flameMeshes.length > 0) {
    const showFlames = smoothedBoostFlame > 0.04
    const flicker = 0.82 + Math.sin(vfxClock * 64) * 0.18 + Math.cos(vfxClock * 43) * 0.12
    for (let i = 0; i < flameMeshes.length; i++) {
      const pair = flameMeshes[i]!
      pair.outer.visible = showFlames
      pair.inner.visible = showFlames
      if (showFlames) {
        const s = smoothedBoostFlame * (flicker + (i === 0 ? 0.05 : -0.05))
        pair.outer.scale.set(0.85 + smoothedBoostFlame * 0.35, 0.85 + smoothedBoostFlame * 0.35, Math.max(0.2, s * 1.45))
        pair.inner.scale.set(0.75 + smoothedBoostFlame * 0.25, 0.75 + smoothedBoostFlame * 0.25, Math.max(0.2, s * 1.3))
      }
    }
  }

  // Update Drift Sparks
  if (sparkPool.length > 0 && sparkMat) {
    if (driftTier === 3) {
      // Ultra tier pulses between blazing gold and hot magenta
      const pulse = 0.5 + 0.5 * Math.sin(vfxClock * 26)
      sparkMat.color.copy(SPARK_COLORS[3]).lerp(ULTRA_GOLD, pulse)
    } else {
      sparkMat.color.copy(SPARK_COLORS[driftTier])
    }

    const isSpawningSparks = driftDir !== 0 && Math.abs(motion.speed) > 6
    if (isSpawningSparks) {
      const rate = 22 + driftTier * 14
      sparkSpawnAccumulator += dt * rate
      while (sparkSpawnAccumulator >= 1) {
        sparkSpawnAccumulator -= 1
        const slot = sparkPool.find(p => !p.active)
        if (!slot) break

        const side = Math.random() < 0.5 ? -0.58 : 0.58
        slot.active = true
        slot.age = 0
        slot.life = 0.16 + Math.random() * 0.14 + driftTier * 0.03
        slot.mesh.position.set(side + (Math.random() - 0.5) * 0.12, 0.12, 0.58)
        slot.vx = -driftDir * (1.8 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.4
        slot.vy = 1.4 + Math.random() * (1.8 + driftTier * 0.65)
        slot.vz = 3.2 + Math.random() * 3.4
        const sizeMult = 0.75 + driftTier * 0.32
        slot.mesh.scale.set(sizeMult, sizeMult, sizeMult * (1.1 + Math.random() * 0.6))
        slot.mesh.visible = true
      }
    } else {
      sparkSpawnAccumulator = 0
    }

    for (const p of sparkPool) {
      if (!p.active) continue
      p.age += dt
      if (p.age >= p.life) {
        p.active = false
        p.mesh.visible = false
        continue
      }
      p.vy -= 9.5 * dt
      p.mesh.position.x += p.vx * dt
      p.mesh.position.y = Math.max(0.04, p.mesh.position.y + p.vy * dt)
      p.mesh.position.z += p.vz * dt
      const fade = 1 - p.age / p.life
      p.mesh.scale.y = Math.max(0.1, fade * (0.75 + driftTier * 0.3))
      p.mesh.rotation.y = Math.atan2(p.vx, p.vz)
      p.mesh.rotation.x = -p.vy * 0.14
    }
  }

  // Update Drehstuhl-Rammbock Spinning Knockback Shield
  const targetShield = motion.shieldActive ? 1 : 0
  smoothedShield += (targetShield - smoothedShield) * Math.min(1, dt * 14)
  if (shieldGroup && shieldRingMat && shieldOuterRingMat) {
    const showShield = smoothedShield > 0.03
    shieldGroup.visible = showShield
    if (showShield) {
      shieldGroup.rotation.y = vfxClock * 7.5
      const pulse = 0.94 + Math.sin(vfxClock * 18) * 0.08
      const s = smoothedShield * pulse
      shieldGroup.scale.set(s, s, s)
      shieldRingMat.opacity = 0.88 * smoothedShield
      shieldOuterRingMat.opacity = 0.72 * smoothedShield
    }
  }
})
</script>

<template>
  <TresGroup ref="chassisRef">
    <!-- 1. Kart body models -->
    <TresGroup
      v-for="model in car.models"
      :key="`${car.meta.id}-${model.id}`"
      :position="model.transform.pos"
      :quaternion="model.transform.rot"
      :scale="model.transform.scale"
    >
      <CourseEditorGltfModel
        v-if="model.file && model.file.trim().length > 0"
        :src="model.file"
        :fallback-color="model.color || '#64748b'"
      />
      <TresMesh
        v-else
        cast-shadow
        receive-shadow
      >
        <TresCylinderGeometry
          v-if="model.primitive === 'cylinder'"
          :args="[0.5, 0.5, 1, 24]"
        />
        <TresSphereGeometry
          v-else-if="model.primitive === 'sphere'"
          :args="[0.5, 24, 24]"
        />
        <TresPlaneGeometry
          v-else-if="model.primitive === 'plane'"
          :args="[1, 1]"
        />
        <TresBoxGeometry
          v-else
          :args="[1, 1, 1]"
        />
        <TresMeshStandardMaterial :color="model.color || '#64748b'" />
      </TresMesh>
    </TresGroup>

    <!-- 2. Customised player avatar in the kart's avatar slot (scales ONLY the head bone in Big Head Mode!) -->
    <TresGroup
      :position="car.avatar.transform.pos"
      :quaternion="car.avatar.transform.rot"
      :scale="car.avatar.transform.scale"
    >
      <AvatarModel
        :avatar="avatar"
        :big-head="isBigHead"
      />
    </TresGroup>

    <!-- 2b. MMS-Klausur Glowing Floating Exam-Bomb Beacon above the tagged carrier -->
    <TresGroup
      v-if="isMmsBomb"
      :position="[0, 2.35, 0]"
    >
      <TresMesh :rotation="[0.35, 0.7, 0.2]">
        <TresBoxGeometry :args="[0.62, 0.78, 0.16]" />
        <TresMeshStandardMaterial
          color="#fffef5"
          emissive="#ff2e63"
          :emissive-intensity="1.4"
          :roughness="0.3"
        />
      </TresMesh>
      <TresMesh :rotation="[Math.PI / 2, 0, 0]">
        <TresTorusGeometry :args="[0.72, 0.08, 10, 28]" />
        <TresMeshBasicMaterial color="#ff2e63" />
      </TresMesh>
      <TresMesh :position="[0, 0.55, 0]">
        <TresOctahedronGeometry :args="[0.22, 0]" />
        <TresMeshBasicMaterial color="#ffd60a" />
      </TresMesh>
    </TresGroup>

    <!-- 3. Wheels -->
    <TresGroup
      v-for="(wheel, idx) in car.wheels"
      :key="`${car.meta.id}-${wheel.id}`"
      :position="wheel.transform.pos"
      :quaternion="wheel.transform.rot"
      :scale="wheel.transform.scale"
    >
      <TresGroup :ref="(el: unknown) => setSteerRef(idx, el)">
        <!-- Caster Fork -->
        <TresGroup v-if="wheel.style === 'caster' && !wheel.file">
          <TresMesh :position="[0, wheel.radius * 1.15, 0]">
            <TresCylinderGeometry :args="[wheel.width * 0.35, wheel.width * 0.45, wheel.radius * 0.5, 12]" />
            <TresMeshStandardMaterial :color="wheel.rimColor || '#94a3b8'" />
          </TresMesh>
          <TresMesh
            :position="[0, wheel.radius * 0.55, wheel.radius * 0.15]"
            :rotation="[0.35, 0, 0]"
          >
            <TresBoxGeometry :args="[wheel.width * 1.25, wheel.radius * 0.9, wheel.radius * 0.35]" />
            <TresMeshStandardMaterial :color="wheel.rimColor || '#94a3b8'" />
          </TresMesh>
        </TresGroup>

        <!-- Spinning Axle -->
        <TresGroup
          :ref="(el: unknown) => setSpinRef(idx, el)"
          :position="[0, 0, wheel.style === 'caster' && !wheel.file ? wheel.radius * 0.22 : 0]"
        >
          <CourseEditorGltfModel
            v-if="wheel.file && wheel.file.trim().length > 0"
            :src="wheel.file"
            :fallback-color="wheel.color || '#1e293b'"
          />

          <template v-else-if="wheel.style === 'sphere'">
            <TresMesh cast-shadow>
              <TresSphereGeometry :args="[Math.max(0.01, wheel.radius), 20, 20]" />
              <TresMeshStandardMaterial :color="wheel.color || '#1e293b'" />
            </TresMesh>
            <TresMesh :rotation="[0, 0, Math.PI / 2]">
              <TresCylinderGeometry :args="[wheel.radius * 1.02, wheel.radius * 1.02, wheel.radius * 0.25, 16]" />
              <TresMeshStandardMaterial :color="wheel.rimColor || '#94a3b8'" />
            </TresMesh>
          </template>

          <template v-else>
            <TresMesh
              :rotation="[0, 0, Math.PI / 2]"
              cast-shadow
            >
              <TresCylinderGeometry
                :args="[
                  Math.max(0.01, wheel.radius),
                  Math.max(0.01, wheel.radius),
                  Math.max(0.01, wheel.width),
                  24
                ]"
              />
              <TresMeshStandardMaterial :color="wheel.color || '#1e293b'" />
            </TresMesh>
            <TresMesh :rotation="[0, 0, Math.PI / 2]">
              <TresCylinderGeometry
                :args="[
                  Math.max(0.005, wheel.radius * 0.55),
                  Math.max(0.005, wheel.radius * 0.55),
                  Math.max(0.012, wheel.width * 1.04),
                  16
                ]"
              />
              <TresMeshStandardMaterial :color="wheel.rimColor || '#94a3b8'" />
            </TresMesh>
            <TresMesh>
              <TresBoxGeometry
                :args="[
                  Math.max(0.014, wheel.width * 1.08),
                  Math.max(0.008, wheel.radius * 0.22),
                  Math.max(0.01, wheel.radius * 1.5)
                ]"
              />
              <TresMeshStandardMaterial :color="wheel.rimColor || '#e2e8f0'" />
            </TresMesh>
          </template>
        </TresGroup>
      </TresGroup>
    </TresGroup>

    <!-- 4. Imperative 3D VFX container (exhaust flames & drift sparks) -->
    <TresGroup ref="vfxGroupRef" />
  </TresGroup>
</template>
