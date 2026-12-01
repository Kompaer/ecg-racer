<script setup lang="ts">
import { shallowRef, ref } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { Physics, RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import { useCarControls } from '~/composables/useCarControls'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import type { CarData } from '~/types/car'

const props = defineProps<{
  car: CarData
}>()

const emit = defineEmits<{
  speedUpdate: [speedKmh: number]
}>()

const carBodyRef = shallowRef<ExposedRigidBody | null>(null)
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const { drive, getSteerInput } = useCarControls()

// Wheel animation state driven by actual car physics velocity & steering
const wheelSpinBase = ref(0)
const currentSteerInput = ref(0)

const cameraOffset = new THREE.Vector3(0, 4.5, 9.5)
const lookAtOffset = new THREE.Vector3(0, 1.0, -3)
const currentCameraPos = new THREE.Vector3(0, 8, 12)
const currentLookAt = new THREE.Vector3(0, 0.8, 0)
const desiredCameraPos = new THREE.Vector3()
const desiredLookAt = new THREE.Vector3()
const carPosition = new THREE.Vector3()
const carQuaternion = new THREE.Quaternion()
const forwardVector = new THREE.Vector3()
let isCameraInitialized = false

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const stats = props.car.meta.stats
  drive(rawBody, delta, {
    maxSpeed: stats.maxSpeed || 22,
    acceleration: stats.acceleration || 35,
    turnSpeed: stats.turnSpeed || 2.8
  })
}, -1)

onBeforeRender(({ delta, camera }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  const pos = rawBody.translation()
  const rot = rawBody.rotation()
  const linvel = rawBody.linvel()

  // Respawn if driven off the test platform
  if (pos.y < -6) {
    rawBody.setTranslation({ x: 0, y: 2, z: 0 }, true)
    rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
    rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
    return
  }

  carPosition.set(pos.x, pos.y, pos.z)
  carQuaternion.set(rot.x, rot.y, rot.z, rot.w)
  forwardVector.set(0, 0, -1).applyQuaternion(carQuaternion).normalize()

  const forwardSpeed
    = linvel.x * forwardVector.x
      + linvel.y * forwardVector.y
      + linvel.z * forwardVector.z
  const totalSpeed = Math.hypot(linvel.x, linvel.z)

  // Advance wheel rotation distance
  wheelSpinBase.value -= forwardSpeed * dt

  // Smooth steering visual angle (-1 to +1)
  const targetSteer = getSteerInput()
  currentSteerInput.value += (targetSteer - currentSteerInput.value) * Math.min(1, dt * 12)

  emit('speedUpdate', Math.round(totalSpeed * 3.6))

  desiredCameraPos.copy(cameraOffset).applyQuaternion(carQuaternion).add(carPosition)
  desiredLookAt.copy(lookAtOffset).applyQuaternion(carQuaternion).add(carPosition)

  const activeCamera = cameraRef.value ?? camera.value
  if (activeCamera) {
    if (!isCameraInitialized) {
      currentCameraPos.copy(desiredCameraPos)
      currentLookAt.copy(desiredLookAt)
      isCameraInitialized = true
    } else {
      const posSmoothing = 1 - Math.exp(-7 * dt)
      const lookSmoothing = 1 - Math.exp(-14 * dt)
      currentCameraPos.lerp(desiredCameraPos, posSmoothing)
      currentLookAt.lerp(desiredLookAt, lookSmoothing)
    }

    activeCamera.position.copy(currentCameraPos)
    activeCamera.lookAt(currentLookAt)
  }
}, 1)
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[0, 8, 12]"
    :look-at="[0, 1, 0]"
    :far="1000"
  />
  <TresDirectionalLight
    :position="[25, 40, 20]"
    :intensity="1.6"
    cast-shadow
  />
  <TresAmbientLight :intensity="0.6" />

  <TresGridHelper
    :args="[160, 40, '#475569', '#1e293b']"
    :position="[0, 0.02, 0]"
  />

  <Physics
    :gravity="[0, -9.81, 0]"
    time-step="vary"
  >
    <!-- Ground Floor -->
    <RigidBody
      type="fixed"
      :position="[0, -0.2, 0]"
      :friction="0"
      collider="cuboid"
    >
      <TresMesh receive-shadow>
        <TresBoxGeometry :args="[160, 0.4, 160]" />
        <TresMeshStandardMaterial color="#1e293b" />
      </TresMesh>
    </RigidBody>

    <!-- Practice Cones / Pillars -->
    <RigidBody
      v-for="(pillarPos, idx) in ([
        [-10, 1.5, -18],
        [10, 1.5, -18],
        [-14, 1.5, -36],
        [14, 1.5, -36],
        [0, 1.5, -52]
      ] as Array<[number, number, number]>)"
      :key="idx"
      type="fixed"
      :position="pillarPos"
      collider="cuboid"
    >
      <TresMesh cast-shadow>
        <TresCylinderGeometry :args="[1.2, 1.2, 3, 20]" />
        <TresMeshStandardMaterial color="#f97316" />
      </TresMesh>
    </RigidBody>

    <!-- Custom Assembled Vehicle -->
    <RigidBody
      ref="carBodyRef"
      type="dynamic"
      :position="[0, 0.5, 0]"
      :linear-damping="0.5"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      collider="cuboid"
    >
      <!-- Invisible Collider Box that dictates physics footprint -->
      <TresMesh
        :position="car.meta.collider.offset"
        :visible="false"
      >
        <TresBoxGeometry :args="car.meta.collider.size" />
        <TresMeshBasicMaterial />
      </TresMesh>

      <!-- 1. Car Visual Models -->
      <TresGroup
        v-for="model in car.models"
        :key="model.id"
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

      <!-- 2. Player Avatar -->
      <TresGroup
        v-if="car.avatar.showPreview && car.avatar.file"
        :position="car.avatar.transform.pos"
        :quaternion="car.avatar.transform.rot"
        :scale="car.avatar.transform.scale"
      >
        <CourseEditorGltfModel
          :src="car.avatar.file"
          fallback-color="#f59e0b"
        />
      </TresGroup>

      <!-- 3. All Custom Wheels (spinning & steering dynamically) -->
      <TresGroup
        v-for="wheel in car.wheels"
        :key="wheel.id"
        :position="wheel.transform.pos"
        :quaternion="wheel.transform.rot"
        :scale="wheel.transform.scale"
      >
        <TresGroup
          :rotation="[
            0,
            wheel.steerable ? THREE.MathUtils.degToRad(wheel.maxSteerAngle) * currentSteerInput : 0,
            0
          ]"
        >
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
            :position="[0, 0, wheel.style === 'caster' && !wheel.file ? wheel.radius * 0.22 : 0]"
            :rotation="[
              (wheelSpinBase / Math.max(0.02, wheel.radius)) * (wheel.spinSpeedMultiplier || 1),
              0,
              0
            ]"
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
    </RigidBody>
  </Physics>
</template>
