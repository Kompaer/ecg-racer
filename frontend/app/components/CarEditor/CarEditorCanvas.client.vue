<script setup lang="ts">
import { shallowRef, ref, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { useTres, useLoop } from '@tresjs/core'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import type {
  CarData,
  CarEditorCategory,
  TransformData
} from '~/types/car'

const props = defineProps<{
  car: CarData
  selectedCategory: CarEditorCategory | null
  selectedId: string | null
  transformMode: 'translate' | 'rotate' | 'scale'
  transformSpace: 'world' | 'local'
  snapEnabled: boolean
  previewWheelSpin: boolean
  visibility: {
    models: boolean
    avatar: boolean
    wheels: boolean
    collider: boolean
  }
}>()

const emit = defineEmits<{
  select: [category: CarEditorCategory, id: string]
  transformUpdated: []
}>()

const { scene, camera, renderer } = useTres()
const { onBeforeRender } = useLoop()

const gizmoTarget = new THREE.Group()
gizmoTarget.name = 'CarEditorGizmoProxy'

const objectGroupMap = new Map<string, THREE.Object3D>()
const isDraggingGizmo = shallowRef(false)

// Animated wheel spin & steering angles when previewWheelSpin is active
const demoSpinAngle = ref(0)
const demoSteerAngle = ref(0)
let demoClock = 0

let orbitControls: OrbitControls | null = null
let transformControls: TransformControls | null = null
let transformHelper: THREE.Object3D | null = null
let attachedDomElement: HTMLElement | null = null

const focusAnim = {
  active: false,
  progress: 0,
  duration: 0.25,
  startTarget: new THREE.Vector3(),
  endTarget: new THREE.Vector3(),
  startCamPos: new THREE.Vector3(),
  endCamPos: new THREE.Vector3()
}

const makeKey = (category: CarEditorCategory, id: string) => `${category}:${id}`

const setObjectGroupRef = (
  category: CarEditorCategory,
  id: string,
  el: unknown
) => {
  const key = makeKey(category, id)
  if (!el) {
    objectGroupMap.delete(key)
    return
  }
  const candidate = (el as { instance?: THREE.Object3D })?.instance ?? (el as THREE.Object3D)
  if (candidate && candidate.isObject3D) {
    candidate.userData.editorCategory = category
    candidate.userData.editorId = id
    objectGroupMap.set(key, candidate)
  }
}

function getSelectedTransform(): TransformData | null {
  if (!props.selectedCategory || !props.selectedId) return null
  if (props.selectedCategory === 'avatar') {
    return props.car.avatar.transform
  }
  if (props.selectedCategory === 'models') {
    return props.car.models.find(m => m.id === props.selectedId)?.transform ?? null
  }
  if (props.selectedCategory === 'wheels') {
    return props.car.wheels.find(w => w.id === props.selectedId)?.transform ?? null
  }
  return null
}

function getSelectedObjectGroup(): THREE.Object3D | null {
  if (!props.selectedCategory || !props.selectedId) return null
  return objectGroupMap.get(makeKey(props.selectedCategory, props.selectedId)) ?? null
}

function syncGizmoFromSelected() {
  if (isDraggingGizmo.value) return
  const t = getSelectedTransform()
  if (!t) {
    transformControls?.detach()
    return
  }

  gizmoTarget.position.set(t.pos[0], t.pos[1], t.pos[2])
  gizmoTarget.quaternion.set(t.rot[0], t.rot[1], t.rot[2], t.rot[3])
  gizmoTarget.scale.set(t.scale[0], t.scale[1], t.scale[2])
  gizmoTarget.updateMatrixWorld()

  if (transformControls && transformControls.object !== gizmoTarget) {
    transformControls.attach(gizmoTarget)
  }
}

const round4 = (n: number) => Math.round(n * 10000) / 10000

function commitGizmoToSelectedData() {
  const t = getSelectedTransform()
  if (!t) return

  t.pos[0] = round4(gizmoTarget.position.x)
  t.pos[1] = round4(gizmoTarget.position.y)
  t.pos[2] = round4(gizmoTarget.position.z)

  t.rot[0] = round4(gizmoTarget.quaternion.x)
  t.rot[1] = round4(gizmoTarget.quaternion.y)
  t.rot[2] = round4(gizmoTarget.quaternion.z)
  t.rot[3] = round4(gizmoTarget.quaternion.w)

  t.scale[0] = Math.max(0.01, round4(gizmoTarget.scale.x))
  t.scale[1] = Math.max(0.01, round4(gizmoTarget.scale.y))
  t.scale[2] = Math.max(0.01, round4(gizmoTarget.scale.z))

  emit('transformUpdated')
}

const focusSelected = () => {
  const t = getSelectedTransform()
  const activeCam = camera.value
  if (!t || !activeCam || !orbitControls) return

  const targetPos = new THREE.Vector3(t.pos[0], t.pos[1], t.pos[2])
  let extraRadius = 1
  if (props.selectedCategory === 'wheels' && props.selectedId) {
    const w = props.car.wheels.find(item => item.id === props.selectedId)
    if (w) extraRadius = Math.max(w.radius * 2, w.width, 0.5)
  }

  const maxDim = Math.max(
    Math.abs(t.scale[0]) * extraRadius,
    Math.abs(t.scale[1]) * extraRadius,
    Math.abs(t.scale[2]) * extraRadius,
    1.2
  )
  const distance = Math.min(Math.max(maxDim * 2.4, 2.5), 40)

  const viewDir = activeCam.position.clone().sub(orbitControls.target)
  if (viewDir.lengthSq() < 0.001) {
    viewDir.set(1, 0.8, 1.5)
  }
  viewDir.normalize()

  focusAnim.startTarget.copy(orbitControls.target)
  focusAnim.endTarget.copy(targetPos)
  focusAnim.startCamPos.copy(activeCam.position)
  focusAnim.endCamPos.copy(targetPos).addScaledVector(viewDir, distance)
  focusAnim.progress = 0
  focusAnim.active = true
}

defineExpose({
  focusSelected
})

function setupControls() {
  const activeCam = camera.value
  const domElement = renderer?.domElement
  if (!activeCam || !domElement || orbitControls || transformControls) return

  scene.value.add(gizmoTarget)

  const tc = new TransformControls(activeCam, domElement)
  tc.setMode(props.transformMode)
  tc.setSpace(props.transformSpace)
  tc.setTranslationSnap(props.snapEnabled ? 0.05 : null)
  tc.setRotationSnap(props.snapEnabled ? Math.PI / 12 : null)
  tc.setScaleSnap(props.snapEnabled ? 0.1 : null)

  const helper = tc.getHelper()
  scene.value.add(helper)
  transformControls = tc
  transformHelper = helper

  const oc = new OrbitControls(activeCam, domElement)
  oc.target.set(0, 0.8, 0)
  oc.enableDamping = true
  oc.dampingFactor = 0.12
  oc.maxDistance = 120
  oc.minDistance = 0.4
  oc.update()
  orbitControls = oc

  oc.addEventListener('start', () => {
    focusAnim.active = false
  })

  tc.addEventListener('axis-changed', (event) => {
    if (!tc.dragging) {
      oc.enabled = event.value === null
    }
  })

  tc.addEventListener('dragging-changed', (event) => {
    const dragging = Boolean(event.value)
    isDraggingGizmo.value = dragging
    oc.enabled = !dragging
    if (!dragging) {
      commitGizmoToSelectedData()
      oc.enabled = tc.axis === null
    }
  })

  tc.addEventListener('objectChange', () => {
    const group = getSelectedObjectGroup()
    if (group) {
      group.position.copy(gizmoTarget.position)
      group.quaternion.copy(gizmoTarget.quaternion)
      group.scale.copy(gizmoTarget.scale)
      group.updateMatrixWorld()
    }
  })

  if (!attachedDomElement) {
    domElement.addEventListener('pointerdown', handleCanvasPointerDown)
    domElement.addEventListener('pointerup', handleCanvasPointerUp)
    attachedDomElement = domElement
  }

  syncGizmoFromSelected()
}

const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
let pointerDownPos = { x: 0, y: 0 }
let pointerDownOnGizmo = false

const handleCanvasPointerDown = (e: PointerEvent) => {
  if (e.button !== 0) return
  pointerDownPos = { x: e.clientX, y: e.clientY }
  pointerDownOnGizmo = Boolean(transformControls?.axis || transformControls?.dragging)
}

const handleCanvasPointerUp = (e: PointerEvent) => {
  if (e.button !== 0) return
  if (pointerDownOnGizmo || isDraggingGizmo.value || transformControls?.dragging) return

  const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y)
  if (moveDist > 6) return

  const domElement = renderer?.domElement
  const activeCam = camera.value
  if (!domElement || !activeCam) return

  const rect = domElement.getBoundingClientRect()
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1

  raycaster.setFromCamera(pointerNdc, activeCam)

  const candidates = Array.from(objectGroupMap.values())
  const intersects = raycaster.intersectObjects(candidates, true)
  if (intersects.length === 0) return

  for (const hit of intersects) {
    let curr: THREE.Object3D | null = hit.object
    while (curr) {
      if (curr.userData?.editorCategory && curr.userData?.editorId) {
        emit(
          'select',
          curr.userData.editorCategory as CarEditorCategory,
          curr.userData.editorId as string
        )
        return
      }
      curr = curr.parent
    }
  }
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (
    e.target instanceof HTMLInputElement
    || e.target instanceof HTMLTextAreaElement
    || e.target instanceof HTMLSelectElement
  ) {
    return
  }
  if (e.code === 'KeyF') {
    e.preventDefault()
    focusSelected()
  }
}

onBeforeRender(({ delta }) => {
  const dt = Math.min(delta, 0.05)

  if (props.previewWheelSpin) {
    demoClock += dt
    demoSpinAngle.value = (demoSpinAngle.value - dt * 8) % (Math.PI * 2)
    demoSteerAngle.value = Math.sin(demoClock * 2.2)
  } else {
    demoSpinAngle.value = 0
    demoSteerAngle.value = 0
  }

  if (focusAnim.active && orbitControls && camera.value) {
    focusAnim.progress = Math.min(1, focusAnim.progress + dt / focusAnim.duration)
    const t = 1 - Math.pow(1 - focusAnim.progress, 3)
    orbitControls.target.lerpVectors(focusAnim.startTarget, focusAnim.endTarget, t)
    camera.value.position.lerpVectors(focusAnim.startCamPos, focusAnim.endCamPos, t)
    if (focusAnim.progress >= 1) {
      focusAnim.active = false
    }
  }

  if (orbitControls?.enabled) {
    orbitControls.update()
  }
})

watch(
  [() => camera.value, () => renderer?.domElement],
  ([cam, dom]) => {
    if (cam && dom) {
      setupControls()
    }
  },
  { immediate: true }
)

watch(
  () => props.transformMode,
  (mode) => {
    transformControls?.setMode(mode)
  }
)

watch(
  () => props.transformSpace,
  (space) => {
    transformControls?.setSpace(space)
  }
)

watch(
  () => props.snapEnabled,
  (snap) => {
    if (!transformControls) return
    transformControls.setTranslationSnap(snap ? 0.05 : null)
    transformControls.setRotationSnap(snap ? Math.PI / 12 : null)
    transformControls.setScaleSnap(snap ? 0.1 : null)
  }
)

watch(
  [
    () => props.selectedCategory,
    () => props.selectedId,
    () => getSelectedTransform()?.pos[0],
    () => getSelectedTransform()?.pos[1],
    () => getSelectedTransform()?.pos[2],
    () => getSelectedTransform()?.rot[0],
    () => getSelectedTransform()?.rot[1],
    () => getSelectedTransform()?.rot[2],
    () => getSelectedTransform()?.rot[3],
    () => getSelectedTransform()?.scale[0],
    () => getSelectedTransform()?.scale[1],
    () => getSelectedTransform()?.scale[2]
  ],
  () => {
    syncGizmoFromSelected()
  }
)

onMounted(() => {
  setupControls()
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  if (attachedDomElement) {
    attachedDomElement.removeEventListener('pointerdown', handleCanvasPointerDown)
    attachedDomElement.removeEventListener('pointerup', handleCanvasPointerUp)
    attachedDomElement = null
  }
  window.removeEventListener('keydown', handleKeyDown)

  if (transformControls) {
    transformControls.detach()
    transformControls.dispose()
    transformControls = null
  }
  if (transformHelper) {
    scene.value.remove(transformHelper)
    transformHelper = null
  }
  scene.value.remove(gizmoTarget)
  if (orbitControls) {
    orbitControls.dispose()
    orbitControls = null
  }
})

const isSelected = (category: CarEditorCategory, id: string) => {
  return props.selectedCategory === category && props.selectedId === id
}
</script>

<template>
  <TresPerspectiveCamera
    :position="[2.8, 2.2, 3.4]"
    :look-at="[0, 0.8, 0]"
    :near="0.05"
    :far="500"
  />

  <TresDirectionalLight
    :position="[8, 14, 10]"
    :intensity="1.7"
    cast-shadow
  />
  <TresDirectionalLight
    :position="[-8, 6, -8]"
    :intensity="0.5"
  />
  <TresAmbientLight :intensity="0.65" />

  <!-- Garage Floor Grid -->
  <TresGridHelper
    :args="[24, 48, '#475569', '#1e293b']"
    :position="[0, 0.002, 0]"
  />

  <!-- Forward (-Z) Direction Reference Arrow on Floor -->
  <TresGroup :position="[0, 0.01, -1.9]">
    <TresMesh :rotation="[-Math.PI / 2, 0, 0]">
      <TresConeGeometry :args="[0.22, 0.55, 16]" />
      <TresMeshBasicMaterial
        color="#38bdf8"
        transparent
        :opacity="0.7"
      />
    </TresMesh>
    <TresMesh
      :position="[0, 0, 0.45]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresPlaneGeometry :args="[0.14, 0.5]" />
      <TresMeshBasicMaterial
        color="#38bdf8"
        transparent
        :opacity="0.5"
      />
    </TresMesh>
  </TresGroup>

  <!-- Optional Physics Bounding Collider Preview -->
  <TresMesh
    v-if="visibility.collider"
    :position="car.meta.collider.offset"
  >
    <TresBoxGeometry :args="car.meta.collider.size" />
    <TresMeshBasicMaterial
      color="#22c55e"
      wireframe
      transparent
      :opacity="0.4"
    />
  </TresMesh>

  <!-- 1. Car Body Models -->
  <template v-if="visibility.models">
    <TresGroup
      v-for="model in car.models"
      :key="model.id"
      :ref="(el: unknown) => setObjectGroupRef('models', model.id, el)"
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
        <TresMeshStandardMaterial
          :color="model.color || '#64748b'"
          :emissive="isSelected('models', model.id) ? '#38bdf8' : '#000000'"
          :emissive-intensity="isSelected('models', model.id) ? 0.3 : 0"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- 2. Player Avatar Spot (loads /models/TestAvatar.glb by default) -->
  <TresGroup
    v-if="visibility.avatar"
    :ref="(el: unknown) => setObjectGroupRef('avatar', car.avatar.id, el)"
    :position="car.avatar.transform.pos"
    :quaternion="car.avatar.transform.rot"
    :scale="car.avatar.transform.scale"
  >
    <CourseEditorGltfModel
      v-if="car.avatar.showPreview && car.avatar.file"
      :src="car.avatar.file"
      fallback-color="#f59e0b"
    />

    <!-- Seat Ring & Forward Direction Marker for Easy Selecting/Positioning -->
    <TresMesh
      :position="[0, 0.03, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[0.26, 0.36, 24]" />
      <TresMeshBasicMaterial
        :color="isSelected('avatar', car.avatar.id) ? '#fde047' : '#f59e0b'"
        :side="THREE.DoubleSide"
        transparent
        :opacity="isSelected('avatar', car.avatar.id) ? 0.95 : 0.6"
      />
    </TresMesh>

    <TresMesh
      :position="[0, 0.08, -0.42]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresConeGeometry :args="[0.1, 0.25, 12]" />
      <TresMeshStandardMaterial
        color="#f59e0b"
        emissive="#f59e0b"
        :emissive-intensity="isSelected('avatar', car.avatar.id) ? 0.6 : 0.2"
      />
    </TresMesh>
  </TresGroup>

  <!-- 3. Unlimited Wheels (any count, any radius/width, caster/standard/roller/sphere or custom GLB) -->
  <template v-if="visibility.wheels">
    <TresGroup
      v-for="wheel in car.wheels"
      :key="wheel.id"
      :ref="(el: unknown) => setObjectGroupRef('wheels', wheel.id, el)"
      :position="wheel.transform.pos"
      :quaternion="wheel.transform.rot"
      :scale="wheel.transform.scale"
    >
      <!-- Steer / Swivel Group -->
      <TresGroup
        :rotation="[
          0,
          wheel.steerable ? THREE.MathUtils.degToRad(wheel.maxSteerAngle) * demoSteerAngle : 0,
          0
        ]"
      >
        <!-- Caster Fork Mount (when style === 'caster') -->
        <TresGroup v-if="wheel.style === 'caster' && !wheel.file">
          <!-- Top Swivel Stem -->
          <TresMesh :position="[0, wheel.radius * 1.15, 0]">
            <TresCylinderGeometry :args="[wheel.width * 0.35, wheel.width * 0.45, wheel.radius * 0.5, 12]" />
            <TresMeshStandardMaterial
              :color="wheel.rimColor || '#94a3b8'"
              :emissive="isSelected('wheels', wheel.id) ? '#38bdf8' : '#000000'"
              :emissive-intensity="isSelected('wheels', wheel.id) ? 0.35 : 0"
            />
          </TresMesh>
          <!-- Angled Caster Bracket -->
          <TresMesh
            :position="[0, wheel.radius * 0.55, wheel.radius * 0.15]"
            :rotation="[0.35, 0, 0]"
          >
            <TresBoxGeometry :args="[wheel.width * 1.25, wheel.radius * 0.9, wheel.radius * 0.35]" />
            <TresMeshStandardMaterial
              :color="wheel.rimColor || '#94a3b8'"
              :emissive="isSelected('wheels', wheel.id) ? '#38bdf8' : '#000000'"
              :emissive-intensity="isSelected('wheels', wheel.id) ? 0.35 : 0"
            />
          </TresMesh>
        </TresGroup>

        <!-- Spinning Wheel Axle Group -->
        <TresGroup
          :position="[0, 0, wheel.style === 'caster' && !wheel.file ? wheel.radius * 0.22 : 0]"
          :rotation="[demoSpinAngle * (wheel.spinSpeedMultiplier || 1), 0, 0]"
        >
          <CourseEditorGltfModel
            v-if="wheel.file && wheel.file.trim().length > 0"
            :src="wheel.file"
            :fallback-color="wheel.color || '#1e293b'"
          />

          <template v-else-if="wheel.style === 'sphere'">
            <TresMesh cast-shadow>
              <TresSphereGeometry :args="[Math.max(0.01, wheel.radius), 20, 20]" />
              <TresMeshStandardMaterial
                :color="wheel.color || '#1e293b'"
                :emissive="isSelected('wheels', wheel.id) ? '#38bdf8' : '#000000'"
                :emissive-intensity="isSelected('wheels', wheel.id) ? 0.35 : 0"
              />
            </TresMesh>
            <!-- Equatorial Hub Band to show rotation -->
            <TresMesh :rotation="[0, 0, Math.PI / 2]">
              <TresCylinderGeometry :args="[wheel.radius * 1.02, wheel.radius * 1.02, wheel.radius * 0.25, 16]" />
              <TresMeshStandardMaterial :color="wheel.rimColor || '#94a3b8'" />
            </TresMesh>
          </template>

          <template v-else>
            <!-- Main Tire Cylinder (rotated so cylinder axis is along X) -->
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
              <TresMeshStandardMaterial
                :color="wheel.color || '#1e293b'"
                :emissive="isSelected('wheels', wheel.id) ? '#38bdf8' : '#000000'"
                :emissive-intensity="isSelected('wheels', wheel.id) ? 0.35 : 0"
              />
            </TresMesh>

            <!-- Inner Rim / Hubcap Cylinder -->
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

            <!-- Cross Spoke Bar so wheel spin is clearly visible -->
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
  </template>
</template>
