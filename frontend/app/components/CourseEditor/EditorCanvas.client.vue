<script setup lang="ts">
import { shallowRef, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { useTres, useLoop } from '@tresjs/core'
import CourseEditorGltfModel from './GltfModel.client.vue'
import CourseEnvironment from './CourseEnvironment.client.vue'
import type {
  CourseData,
  EditorCategory,
  TransformData,
  CourseColliderEntry
} from '~/types/course'

const props = defineProps<{
  course: CourseData
  selectedCategory: EditorCategory | null
  selectedId: string | null
  transformMode: 'translate' | 'rotate' | 'scale'
  transformSpace: 'world' | 'local'
  snapEnabled: boolean
  visibility: {
    meshes: boolean
    colliders: boolean
    outOfBounds: boolean
    items: boolean
    checkpoints: boolean
    start_pos: boolean
    effects: boolean
  }
}>()

const emit = defineEmits<{
  select: [category: EditorCategory, id: string]
  transformUpdated: []
}>()

const { scene, camera, renderer } = useTres()
const { onBeforeRender } = useLoop()

const gizmoTarget = new THREE.Group()
gizmoTarget.name = 'EditorGizmoProxy'

const objectGroupMap = new Map<string, THREE.Object3D>()
const isDraggingGizmo = shallowRef(false)

let orbitControls: OrbitControls | null = null
let transformControls: TransformControls | null = null
let transformHelper: THREE.Object3D | null = null
let attachedDomElement: HTMLElement | null = null

// Smooth Unity-style "F" camera focus animation state
const focusAnim = {
  active: false,
  progress: 0,
  duration: 0.25,
  startTarget: new THREE.Vector3(),
  endTarget: new THREE.Vector3(),
  startCamPos: new THREE.Vector3(),
  endCamPos: new THREE.Vector3()
}

const makeKey = (category: EditorCategory, id: string) => `${category}:${id}`

const setObjectGroupRef = (
  category: EditorCategory,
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
  const list = (props.course[props.selectedCategory] ?? []) as Array<{ id: string, transform: TransformData }>
  const found = list.find(item => item.id === props.selectedId)
  return found?.transform ?? null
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

  t.scale[0] = Math.max(0.05, round4(gizmoTarget.scale.x))
  t.scale[1] = Math.max(0.05, round4(gizmoTarget.scale.y))
  t.scale[2] = Math.max(0.05, round4(gizmoTarget.scale.z))

  emit('transformUpdated')
}

// Focus ("F" key like Unity) on currently selected object
const focusSelected = () => {
  const t = getSelectedTransform()
  const activeCam = camera.value
  if (!t || !activeCam || !orbitControls) return

  const targetPos = new THREE.Vector3(t.pos[0], t.pos[1], t.pos[2])
  const maxDim = Math.max(
    Math.abs(t.scale[0]),
    Math.abs(t.scale[1]),
    Math.abs(t.scale[2]),
    2
  )
  // Frame distance proportional to object size (clamped so huge ground planes remain viewable)
  const distance = Math.min(Math.max(maxDim * 1.65, 9), 95)

  const viewDir = activeCam.position.clone().sub(orbitControls.target)
  if (viewDir.lengthSq() < 0.001) {
    viewDir.set(0, 0.6, 1)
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

// Setup native Three.js TransformControls BEFORE OrbitControls so gizmo drags strictly block OrbitControls
function setupControls() {
  const activeCam = camera.value
  const domElement = renderer?.domElement
  if (!activeCam || !domElement || orbitControls || transformControls) return

  scene.value.add(gizmoTarget)

  // 1. Register TransformControls FIRST so its pointerdown listener runs before OrbitControls
  const tc = new TransformControls(activeCam, domElement)
  tc.setMode(props.transformMode)
  tc.setSpace(props.transformSpace)
  tc.setTranslationSnap(props.snapEnabled ? 0.5 : null)
  tc.setRotationSnap(props.snapEnabled ? Math.PI / 12 : null)
  tc.setScaleSnap(props.snapEnabled ? 0.5 : null)

  const helper = tc.getHelper()
  scene.value.add(helper)
  transformControls = tc
  transformHelper = helper

  // 2. Register OrbitControls SECOND
  const oc = new OrbitControls(activeCam, domElement)
  oc.enableDamping = true
  oc.dampingFactor = 0.12
  oc.maxDistance = 800
  oc.minDistance = 1.5
  orbitControls = oc

  // Cancel focus animation if user manually orbits/zooms
  oc.addEventListener('start', () => {
    focusAnim.active = false
  })

  // Strictly disable OrbitControls when hovering a gizmo axis OR dragging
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
      // Restore orbit controls only if pointer is no longer over a gizmo axis
      oc.enabled = tc.axis === null
    }
  })

  // Fast direct Three.js update during drag (zero Vue reactivity overhead per mousemove)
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

// Fast single-raycast object selection on click (without per-frame raycasting overhead)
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

  // Find editor group for each hit
  const resolvedHits: Array<{ category: EditorCategory, id: string, distance: number }> = []
  for (const hit of intersects) {
    let curr: THREE.Object3D | null = hit.object
    while (curr) {
      if (curr.userData?.editorCategory && curr.userData?.editorId) {
        resolvedHits.push({
          category: curr.userData.editorCategory as EditorCategory,
          id: curr.userData.editorId as string,
          distance: hit.distance
        })
        break
      }
      curr = curr.parent
    }
  }

  if (resolvedHits.length === 0) return

  // Prefer non-out-of-bounds object if an out-of-bounds volume overlaps
  const nonOobHit = resolvedHits.find((h) => {
    if (h.category !== 'colliders') return true
    const col = props.course.colliders.find(c => c.id === h.id)
    return !col?.outOfBounds && col?.physics.surface !== 'out_of_bounds'
  })

  const chosen = nonOobHit ?? resolvedHits[0]!
  emit('select', chosen.category, chosen.id)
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

  if (focusAnim.active && orbitControls && camera.value) {
    focusAnim.progress = Math.min(1, focusAnim.progress + dt / focusAnim.duration)
    // Cubic ease-out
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
    transformControls.setTranslationSnap(snap ? 0.5 : null)
    transformControls.setRotationSnap(snap ? Math.PI / 12 : null)
    transformControls.setScaleSnap(snap ? 0.5 : null)
  }
)

// Sync gizmo when selection changes or when Inspector inputs are edited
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

const isSelected = (category: EditorCategory, id: string) => {
  return props.selectedCategory === category && props.selectedId === id
}

const getColliderColor = (col: CourseColliderEntry): string => {
  if (col.outOfBounds || col.physics.surface === 'out_of_bounds') return '#ef4444'
  if (col.boost?.enabled) return '#f97316'
  switch (col.physics.surface) {
    case 'offroad':
      return '#eab308'
    case 'ice':
      return '#06b6d4'
    case 'wall':
      return '#a855f7'
    default:
      return '#22c55e'
  }
}

const shouldShowCollider = (col: CourseColliderEntry): boolean => {
  const isOob = Boolean(col.outOfBounds || col.physics.surface === 'out_of_bounds')
  if (isOob) return props.visibility.outOfBounds
  return props.visibility.colliders
}
</script>

<template>
  <TresPerspectiveCamera
    :position="[0, 45, 75]"
    :look-at="[0, 0, 0]"
    :far="2000"
  />

  <CourseEnvironment
    :course="course"
    is-editor-mode
    :show-effects="visibility.effects"
    :selected-effect-id="selectedCategory === 'effects' ? selectedId : null"
    :on-register-effect-ref="setObjectGroupRef"
  />

  <TresGridHelper
    :args="[240, 60, '#475569', '#1e293b']"
    :position="[0, 0.01, 0]"
  />

  <!-- 1. Visual Meshes -->
  <template v-if="visibility.meshes">
    <TresGroup
      v-for="mesh in course.meshes"
      :key="mesh.id"
      :ref="(el: unknown) => setObjectGroupRef('meshes', mesh.id, el)"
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
        <TresMeshStandardMaterial
          :color="mesh.color || '#64748b'"
          :emissive="isSelected('meshes', mesh.id) ? '#38bdf8' : '#000000'"
          :emissive-intensity="isSelected('meshes', mesh.id) ? 0.25 : 0"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- 2. Colliders (including Out-of-Bounds & Boost Zones) -->
  <template
    v-for="col in course.colliders"
    :key="col.id"
  >
    <TresGroup
      v-if="shouldShowCollider(col)"
      :ref="(el: unknown) => setObjectGroupRef('colliders', col.id, el)"
      :position="col.transform.pos"
      :quaternion="col.transform.rot"
      :scale="col.transform.scale"
    >
      <CourseEditorGltfModel
        v-if="col.type === 'mesh' && col.file"
        :src="col.file"
        :fallback-color="getColliderColor(col)"
        wireframe
      />
      <TresMesh v-else>
        <TresSphereGeometry
          v-if="col.type === 'sphere'"
          :args="[0.5, 16, 16]"
        />
        <TresCylinderGeometry
          v-else-if="col.type === 'cylinder'"
          :args="[0.5, 0.5, 1, 16]"
        />
        <TresCapsuleGeometry
          v-else-if="col.type === 'capsule'"
          :args="[0.35, 0.5, 8, 16]"
        />
        <TresBoxGeometry
          v-else
          :args="[1, 1, 1]"
        />
        <TresMeshBasicMaterial
          :color="getColliderColor(col)"
          :wireframe="!isSelected('colliders', col.id)"
          transparent
          :opacity="isSelected('colliders', col.id) ? 0.45 : 0.65"
        />
      </TresMesh>

      <!-- Boost Direction Indicator Arrow -->
      <TresMesh
        v-if="col.boost?.enabled"
        :position="[0, 0.6, -0.35]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresConeGeometry :args="[0.25, 0.6, 12]" />
        <TresMeshStandardMaterial
          color="#f97316"
          emissive="#f97316"
          :emissive-intensity="0.5"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- 3. Item Box Spawnpoints -->
  <template v-if="visibility.items">
    <TresGroup
      v-for="item in course.items"
      :key="item.id"
      :ref="(el: unknown) => setObjectGroupRef('items', item.id, el)"
      :position="item.transform.pos"
      :quaternion="item.transform.rot"
      :scale="item.transform.scale"
    >
      <TresMesh
        :rotation="[Math.PI / 4, Math.PI / 4, 0]"
        cast-shadow
      >
        <TresBoxGeometry :args="[1, 1, 1]" />
        <TresMeshStandardMaterial
          :color="isSelected('items', item.id) ? '#fde047' : '#f59e0b'"
          emissive="#f59e0b"
          :emissive-intensity="isSelected('items', item.id) ? 0.6 : 0.25"
          transparent
          :opacity="0.85"
        />
      </TresMesh>

      <!-- Ground Placement Reference Ring (matches CampusItemBox hologram ring at y = -0.78) -->
      <TresMesh
        :position="[0, -0.78, 0]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresRingGeometry :args="[0.58, 0.86, 28]" />
        <TresMeshBasicMaterial
          :color="isSelected('items', item.id) ? '#00e5ff' : '#ffd60a'"
          :side="THREE.DoubleSide"
          transparent
          :opacity="isSelected('items', item.id) ? 0.95 : 0.72"
        />
      </TresMesh>
      <!-- Outer 3D Torus Rim + Vertical Plumb Stem so exact floor height is readable from side angles -->
      <TresMesh
        :position="[0, -0.78, 0]"
        :rotation="[Math.PI / 2, 0, 0]"
      >
        <TresTorusGeometry :args="[0.72, 0.035, 8, 28]" />
        <TresMeshBasicMaterial :color="isSelected('items', item.id) ? '#00e5ff' : '#ffd60a'" />
      </TresMesh>
      <TresMesh :position="[0, -0.39, 0]">
        <TresCylinderGeometry :args="[0.02, 0.02, 0.78, 8]" />
        <TresMeshBasicMaterial
          :color="isSelected('items', item.id) ? '#00e5ff' : '#ffd60a'"
          transparent
          :opacity="0.6"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- 4. Checkpoints (in order) -->
  <template v-if="visibility.checkpoints">
    <TresGroup
      v-for="cp in course.checkpoints"
      :key="cp.id"
      :ref="(el: unknown) => setObjectGroupRef('checkpoints', cp.id, el)"
      :position="cp.transform.pos"
      :quaternion="cp.transform.rot"
      :scale="cp.transform.scale"
    >
      <TresMesh>
        <TresBoxGeometry :args="[1, 1, 1]" />
        <TresMeshStandardMaterial
          :color="cp.isFinishLine ? '#10b981' : '#3b82f6'"
          :emissive="cp.isFinishLine ? '#10b981' : '#3b82f6'"
          :emissive-intensity="isSelected('checkpoints', cp.id) ? 0.6 : 0.2"
          transparent
          :opacity="isSelected('checkpoints', cp.id) ? 0.55 : 0.3"
        />
      </TresMesh>

      <!-- Forward Direction Cone (-Z) -->
      <TresMesh
        :position="[0, 0, -0.7]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresConeGeometry :args="[0.15, 0.5, 12]" />
        <TresMeshStandardMaterial :color="cp.isFinishLine ? '#34d399' : '#60a5fa'" />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- 5. Starting Grid Positions (start_pos) -->
  <template v-if="visibility.start_pos">
    <TresGroup
      v-for="sp in course.start_pos"
      :key="sp.id"
      :ref="(el: unknown) => setObjectGroupRef('start_pos', sp.id, el)"
      :position="sp.transform.pos"
      :quaternion="sp.transform.rot"
      :scale="sp.transform.scale"
    >
      <!-- Kart Footprint Preview -->
      <TresMesh cast-shadow>
        <TresBoxGeometry :args="[1.8, 0.6, 3.5]" />
        <TresMeshStandardMaterial
          :color="isSelected('start_pos', sp.id) ? '#f43f5e' : '#e11d48'"
          :emissive="isSelected('start_pos', sp.id) ? '#f43f5e' : '#000000'"
          :emissive-intensity="isSelected('start_pos', sp.id) ? 0.4 : 0"
          transparent
          :opacity="0.85"
        />
      </TresMesh>

      <!-- Forward Nose Arrow (-Z) -->
      <TresMesh
        :position="[0, 0.5, -1.8]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresConeGeometry :args="[0.45, 1.1, 12]" />
        <TresMeshStandardMaterial color="#facc15" />
      </TresMesh>
    </TresGroup>
  </template>
</template>
