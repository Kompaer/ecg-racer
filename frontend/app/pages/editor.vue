<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { TresCanvas } from '@tresjs/core'
import {
  COURSE_ENVIRONMENT_PRESETS,
  createDefaultCourse,
  createDefaultEnvironment,
  createIdentityTransform,
  getCourseSupportedModes,
  resolveCourseEnvironment
} from '~/types/course'
import { GAME_MODES } from '~/types/gameModes'
import type { GameModeId } from '~/types/gameModes'
import type {
  CourseData,
  CourseEffectEntry,
  CourseEffectKind,
  CourseEnvironmentPreset,
  CourseEnvironmentSettings,
  EditorCategory,
  CourseMeshEntry,
  CourseColliderEntry,
  CourseItemEntry,
  CourseCheckpointEntry,
  CourseStartPosEntry,
  QuatTuple
} from '~/types/course'
import CourseEditorCanvas from '~/components/CourseEditor/EditorCanvas.client.vue'
import CourseEditorCoursePlaytest from '~/components/CourseEditor/CoursePlaytest.client.vue'
import type { PlaytestHudState } from '~/components/CourseEditor/CoursePlaytest.client.vue'
import RaceJuiceOverlay from '~/components/Race/RaceJuiceOverlay.client.vue'
import TouchControlsOverlay from '~/components/Race/TouchControlsOverlay.client.vue'
import { useTouchControls } from '~/composables/useTouchControls'

interface CourseListSummary {
  id: string
  name: string
  laps: number
  updatedAt: string
  counts: {
    meshes: number
    colliders: number
    items: number
    checkpoints: number
    start_pos: number
  }
}

const course = ref<CourseData>(createDefaultCourse())
const activeTab = ref<EditorCategory>('colliders')
const selectedCategory = ref<EditorCategory | null>('colliders')
const selectedId = ref<string | null>('col_boost_pad_1')

const isPlaytesting = ref(false)
const { showTouchControls } = useTouchControls()
const showTriggerWireframesInPlaytest = ref(true)
const showJsonModal = ref(false)
const showLoadModal = ref(false)
const showEnvironmentPanel = ref(false)

const transformMode = ref<'translate' | 'rotate' | 'scale'>('translate')
const transformSpace = ref<'world' | 'local'>('local')
const snapEnabled = ref(true)

const visibility = reactive({
  meshes: true,
  colliders: true,
  outOfBounds: true,
  items: true,
  checkpoints: true,
  start_pos: true,
  effects: true
})

// Ensure `course.meta.environment` and `course.effects` always exist for live two-way binding
const ensureCourseAtmosphere = () => {
  if (!course.value.meta.environment) {
    course.value.meta.environment = createDefaultEnvironment()
  } else {
    course.value.meta.environment = resolveCourseEnvironment(course.value.meta)
  }
  if (!Array.isArray(course.value.effects)) {
    course.value.effects = []
  }
}
ensureCourseAtmosphere()

const courseEnv = computed<CourseEnvironmentSettings>(() => {
  if (!course.value.meta.environment) {
    course.value.meta.environment = createDefaultEnvironment()
  }
  return course.value.meta.environment
})

const applyEnvironmentPreset = (preset: CourseEnvironmentPreset) => {
  course.value.meta.environment = JSON.parse(JSON.stringify(preset.settings)) as CourseEnvironmentSettings
  showNotice(`Atmosphere set to "${preset.name}"`)
}

const savedCourses = ref<CourseListSummary[]>([])
const isSaving = ref(false)
const statusNotice = ref<string | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const editorCanvasRef = ref<{ focusSelected: () => void } | null>(null)

const focusSelectedObject = () => {
  editorCanvasRef.value?.focusSelected()
}

const playtestHud = ref<PlaytestHudState>({
  lap: 1,
  totalLaps: 3,
  checkpointIndex: 0,
  totalCheckpoints: 3,
  surface: 'road',
  boostActive: false,
  heldItem: null,
  statusBanner: null,
  speedKmh: 0
})

const showNotice = (msg: string) => {
  statusNotice.value = msg
  setTimeout(() => {
    if (statusNotice.value === msg) {
      statusNotice.value = null
    }
  }, 3000)
}

// Selected entry getters
const selectedMesh = computed<CourseMeshEntry | null>(() => {
  if (selectedCategory.value !== 'meshes' || !selectedId.value) return null
  return course.value.meshes.find(m => m.id === selectedId.value) ?? null
})

const selectedCollider = computed<CourseColliderEntry | null>(() => {
  if (selectedCategory.value !== 'colliders' || !selectedId.value) return null
  return course.value.colliders.find(c => c.id === selectedId.value) ?? null
})

const selectedItem = computed<CourseItemEntry | null>(() => {
  if (selectedCategory.value !== 'items' || !selectedId.value) return null
  return course.value.items.find(i => i.id === selectedId.value) ?? null
})

const selectedCheckpoint = computed<CourseCheckpointEntry | null>(() => {
  if (selectedCategory.value !== 'checkpoints' || !selectedId.value) return null
  return course.value.checkpoints.find(c => c.id === selectedId.value) ?? null
})

const selectedStartPos = computed<CourseStartPosEntry | null>(() => {
  if (selectedCategory.value !== 'start_pos' || !selectedId.value) return null
  return course.value.start_pos.find(s => s.id === selectedId.value) ?? null
})

const selectedEffect = computed<CourseEffectEntry | null>(() => {
  if (selectedCategory.value !== 'effects' || !selectedId.value) return null
  return (course.value.effects ?? []).find(e => e.id === selectedId.value) ?? null
})

const selectedEntry = computed(() => {
  return (
    selectedMesh.value
    || selectedCollider.value
    || selectedItem.value
    || selectedCheckpoint.value
    || selectedStartPos.value
    || selectedEffect.value
  )
})

// Euler degree helper for the inspector
const eulerDegrees = reactive({ x: 0, y: 0, z: 0 })
const tmpQuat = new THREE.Quaternion()
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ')

const syncEulerFromSelected = () => {
  const entry = selectedEntry.value
  if (!entry) return
  const r = entry.transform.rot
  tmpQuat.set(r[0], r[1], r[2], r[3])
  tmpEuler.setFromQuaternion(tmpQuat, 'YXZ')
  eulerDegrees.x = Math.round(THREE.MathUtils.radToDeg(tmpEuler.x) * 10) / 10
  eulerDegrees.y = Math.round(THREE.MathUtils.radToDeg(tmpEuler.y) * 10) / 10
  eulerDegrees.z = Math.round(THREE.MathUtils.radToDeg(tmpEuler.z) * 10) / 10
}

const applyEulerToSelected = () => {
  const entry = selectedEntry.value
  if (!entry) return
  tmpEuler.set(
    THREE.MathUtils.degToRad(Number(eulerDegrees.x) || 0),
    THREE.MathUtils.degToRad(Number(eulerDegrees.y) || 0),
    THREE.MathUtils.degToRad(Number(eulerDegrees.z) || 0),
    'YXZ'
  )
  tmpQuat.setFromEuler(tmpEuler)
  const round4 = (n: number) => Math.round(n * 10000) / 10000
  entry.transform.rot = [
    round4(tmpQuat.x),
    round4(tmpQuat.y),
    round4(tmpQuat.z),
    round4(tmpQuat.w)
  ]
}

watch(
  [selectedCategory, selectedId],
  () => {
    syncEulerFromSelected()
  },
  { immediate: true }
)

const selectObject = (category: EditorCategory, id: string) => {
  activeTab.value = category
  selectedCategory.value = category
  selectedId.value = id
  syncEulerFromSelected()
}

const makeId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`

// Quick-add actions
const addMesh = (preset: 'box' | 'cylinder' | 'glb') => {
  const id = makeId('mesh')
  const newMesh: CourseMeshEntry = {
    id,
    name: preset === 'glb' ? 'Custom GLB Mesh' : `Track ${preset === 'cylinder' ? 'Pillar' : 'Block'}`,
    file: preset === 'glb' ? '/models/track_piece.glb' : '',
    primitive: preset === 'cylinder' ? 'cylinder' : 'box',
    color: preset === 'cylinder' ? '#e63946' : '#475569',
    transform: createIdentityTransform([0, 1, 0], preset === 'cylinder' ? [2, 4, 2] : [8, 1, 8])
  }
  course.value.meshes.push(newMesh)
  selectObject('meshes', id)
}

const addCollider = (
  preset: 'road' | 'wall' | 'offroad' | 'ice' | 'boost' | 'out_of_bounds'
) => {
  const id = makeId('col')
  const isOob = preset === 'out_of_bounds'
  const isBoost = preset === 'boost'
  const isTrigger = isOob || isBoost || preset === 'offroad' || preset === 'ice'

  const newCol: CourseColliderEntry = {
    id,
    name:
      preset === 'out_of_bounds'
        ? 'Out of Bounds Zone'
        : preset === 'boost'
          ? 'Boost Pad'
          : `${preset.charAt(0).toUpperCase() + preset.slice(1)} Collider`,
    type: 'cube',
    file: '',
    isSensor: isTrigger,
    outOfBounds: isOob,
    transform: createIdentityTransform(
      isOob ? [0, -5, 0] : [0, 1, 0],
      isOob ? [100, 2, 100] : preset === 'wall' ? [12, 3, 1.5] : [8, 1.5, 8]
    ),
    physics: {
      surface: isOob ? 'out_of_bounds' : preset === 'boost' ? 'road' : preset,
      slippiness: preset === 'ice' ? 0.9 : preset === 'offroad' ? 0.2 : 0,
      speedMultiplier: preset === 'offroad' ? 0.55 : preset === 'ice' ? 1.05 : 1.0,
      restitution: preset === 'wall' ? 0.4 : 0
    },
    boost: {
      enabled: isBoost,
      direction: [0, 0, -1],
      strength: isBoost ? 34 : 0,
      duration: isBoost ? 1.2 : 0,
      useLocalForward: true
    }
  }

  course.value.colliders.push(newCol)
  selectObject('colliders', id)
}

const addItemBox = () => {
  const id = makeId('item')
  const count = course.value.items.length + 1
  const newItem: CourseItemEntry = {
    id,
    name: `Item Box #${count}`,
    respawnTime: 5.0,
    transform: createIdentityTransform([0, 1.2, 0], [1.5, 1.5, 1.5])
  }
  course.value.items.push(newItem)
  selectObject('items', id)
}

const addCheckpoint = () => {
  const id = makeId('cp')
  const order = course.value.checkpoints.length
  const newCp: CourseCheckpointEntry = {
    id,
    name: order === 0 ? 'Finish Line (CP 0)' : `Checkpoint ${order}`,
    order,
    isFinishLine: order === 0,
    transform: createIdentityTransform([0, 2.5, -order * 12], [16, 5, 2])
  }
  course.value.checkpoints.push(newCp)
  selectObject('checkpoints', id)
}

const addStartPos = () => {
  const id = makeId('start')
  const idx = course.value.start_pos.length
  const col = idx % 2
  const row = Math.floor(idx / 2)
  const newSp: CourseStartPosEntry = {
    id,
    name: `Grid ${idx + 1}`,
    gridIndex: idx,
    transform: createIdentityTransform([col === 0 ? -2.5 : 2.5, 1, row * 5], [1, 1, 1])
  }
  course.value.start_pos.push(newSp)
  selectObject('start_pos', id)
}

const addEffect = (kind: CourseEffectKind) => {
  ensureCourseAtmosphere()
  const id = makeId('fx')
  const defaults: Record<CourseEffectKind, { name: string, color: string, density: number, strength?: number, pos: [number, number, number], scale: [number, number, number] }> = {
    fog_zone: { name: 'Fog Volume', color: '#cbd5e1', density: 1.0, pos: [0, 2.2, 0], scale: [12, 4.5, 12] },
    puddle: { name: 'Water Puddle', color: '#38bdf8', density: 1.0, strength: 0.72, pos: [0, 0.05, 0], scale: [5.5, 1, 4.5] },
    steam_vent: { name: 'Steam Vent', color: '#f1f5f9', density: 1.0, pos: [0, 0.05, 0], scale: [2.2, 2.6, 2.2] },
    spotlight: { name: 'Campus Spotlight', color: '#fef08a', density: 1.1, pos: [0, 5.2, 0], scale: [2.4, 3.6, 2.4] },
    wind_zone: { name: 'Crosswind Gust', color: '#7dd3fc', density: 1.0, strength: 16, pos: [0, 2.2, 0], scale: [8, 4.2, 12] },
    confetti_zone: { name: 'Party Confetti', color: '#ffd60a', density: 1.0, pos: [0, 4.0, 0], scale: [8, 5, 6] }
  }
  const d = defaults[kind]
  const entry: CourseEffectEntry = {
    id,
    name: d.name,
    kind,
    color: d.color,
    density: d.density,
    strength: d.strength,
    transform: createIdentityTransform(d.pos, d.scale)
  }
  course.value.effects!.push(entry)
  visibility.effects = true
  selectObject('effects', id)
}

const duplicateSelected = () => {
  const cat = selectedCategory.value
  const entry = selectedEntry.value
  if (!cat || !entry) return

  const cloned = JSON.parse(JSON.stringify(entry))
  cloned.id = makeId(cat.slice(0, 3))
  cloned.name = `${entry.name} (Copy)`
  cloned.transform.pos = [
    cloned.transform.pos[0] + 2,
    cloned.transform.pos[1],
    cloned.transform.pos[2] + 2
  ]

  if (cat === 'checkpoints') {
    cloned.order = course.value.checkpoints.length
    cloned.isFinishLine = false
  } else if (cat === 'start_pos') {
    cloned.gridIndex = course.value.start_pos.length
  }

  if (!Array.isArray(course.value[cat])) {
    ;(course.value as Record<string, unknown>)[cat] = []
  }
  ;(course.value[cat] as unknown[]).push(cloned)
  selectObject(cat, cloned.id)
}

const deleteSelected = () => {
  const cat = selectedCategory.value
  const id = selectedId.value
  if (!cat || !id) return

  const list = (course.value[cat] ?? []) as Array<{ id: string }>
  const idx = list.findIndex(item => item.id === id)
  if (idx !== -1) {
    list.splice(idx, 1)
  }

  if (cat === 'checkpoints') {
    course.value.checkpoints
      .sort((a, b) => a.order - b.order)
      .forEach((cp, index) => {
        cp.order = index
      })
  }

  const remaining = (course.value[cat] ?? []) as Array<{ id: string }>
  selectedId.value = remaining[0]?.id ?? null
}

const moveCheckpointOrder = (cp: CourseCheckpointEntry, delta: -1 | 1) => {
  const sorted = [...course.value.checkpoints].sort((a, b) => a.order - b.order)
  const idx = sorted.findIndex(item => item.id === cp.id)
  const swapIdx = idx + delta
  if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return

  const other = sorted[swapIdx]
  if (!other) return
  const tmpOrder = cp.order
  cp.order = other.order
  other.order = tmpOrder
  course.value.checkpoints.sort((a, b) => a.order - b.order)
}

// Server Persistence & File Import/Export
const fetchCoursesList = async () => {
  try {
    const res = await $fetch<{ courses: CourseListSummary[] }>('/api/courses')
    savedCourses.value = res.courses
  } catch {
    // Ignore error on initial fetch
  }
}

const toggleCourseSupportedMode = (modeId: GameModeId) => {
  const current = getCourseSupportedModes(course.value.meta)
  if (current.includes(modeId)) {
    if (current.length <= 1) {
      showNotice('A track must support at least one game mode.')
      return
    }
    course.value.meta.supportedModes = current.filter(m => m !== modeId)
  } else {
    course.value.meta.supportedModes = [...current, modeId]
  }
}

const saveCourseToServer = async () => {
  isSaving.value = true
  try {
    const res = await $fetch<{ course: CourseData }>('/api/courses', {
      method: 'POST',
      body: course.value
    })
    course.value.meta = res.course.meta
    await fetchCoursesList()
    showNotice(`Saved "${course.value.meta.name}" to server!`)
  } catch {
    showNotice('Failed to save course to server.')
  } finally {
    isSaving.value = false
  }
}

const loadCourseFromServer = async (id: string) => {
  try {
    const res = await $fetch<{ course: CourseData }>(`/api/courses/${id}`)
    course.value = res.course
    ensureCourseAtmosphere()
    selectedCategory.value = null
    selectedId.value = null
    showLoadModal.value = false
    showNotice(`Loaded "${res.course.meta.name}"`)
  } catch {
    showNotice('Could not load the selected course.')
  }
}

const exportCourseJson = () => {
  const json = JSON.stringify(course.value, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${course.value.meta.id || 'course'}.json`
  a.click()
  URL.revokeObjectURL(url)
}

const triggerImportJson = () => {
  fileInputRef.value?.click()
}

const handleImportFile = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  try {
    const text = await file.text()
    const parsed = JSON.parse(text) as CourseData
    if (!Array.isArray(parsed.meshes) || !Array.isArray(parsed.colliders)) {
      throw new Error('Invalid course JSON schema')
    }
    course.value = parsed
    ensureCourseAtmosphere()
    selectedCategory.value = null
    selectedId.value = null
    showNotice(`Imported "${parsed.meta?.name || file.name}"`)
  } catch {
    showNotice('Invalid course JSON file.')
  } finally {
    input.value = ''
  }
}

const createBlankCourse = () => {
  const id = `course-${Date.now().toString(36)}`
  const rotIdent: QuatTuple = [0, 0, 0, 1]
  course.value = {
    version: 1,
    meta: {
      id,
      name: 'New Custom Course',
      laps: 3,
      gravity: [0, -9.81, 0],
      updatedAt: new Date().toISOString(),
      environment: createDefaultEnvironment()
    },
    meshes: [
      {
        id: 'mesh_base',
        name: 'Road Surface Mesh',
        file: '',
        primitive: 'box',
        color: '#334155',
        transform: createIdentityTransform([0, -0.1, 0], [100, 0.2, 100], rotIdent)
      }
    ],
    colliders: [
      {
        id: 'col_base',
        name: 'Road Surface Collider',
        type: 'cube',
        isSensor: false,
        outOfBounds: false,
        transform: createIdentityTransform([0, -0.1, 0], [100, 0.2, 100], rotIdent),
        physics: {
          surface: 'road',
          slippiness: 0,
          speedMultiplier: 1,
          restitution: 0
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      },
      {
        id: 'col_oob',
        name: 'Out of Bounds Plane',
        type: 'cube',
        isSensor: true,
        outOfBounds: true,
        transform: createIdentityTransform([0, -6, 0], [300, 2, 300], rotIdent),
        physics: {
          surface: 'out_of_bounds',
          slippiness: 0,
          speedMultiplier: 1,
          restitution: 0
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      }
    ],
    items: [],
    checkpoints: [
      {
        id: 'cp_0',
        name: 'Finish Line (CP 0)',
        order: 0,
        isFinishLine: true,
        transform: createIdentityTransform([0, 2.5, -10], [16, 5, 2], rotIdent)
      }
    ],
    start_pos: [
      {
        id: 'start_0',
        name: 'Grid 1',
        gridIndex: 0,
        transform: createIdentityTransform([0, 1, 0], [1, 1, 1], rotIdent)
      }
    ],
    effects: []
  }
  selectObject('meshes', 'mesh_base')
}

// Editor keyboard shortcuts (W/E/R for gizmo modes, Delete to remove)
const handleEditorKeyDown = (e: KeyboardEvent) => {
  if (isPlaytesting.value) return
  if (
    e.target instanceof HTMLInputElement
    || e.target instanceof HTMLTextAreaElement
    || e.target instanceof HTMLSelectElement
  ) {
    return
  }

  if (e.code === 'KeyW') transformMode.value = 'translate'
  else if (e.code === 'KeyE') transformMode.value = 'rotate'
  else if (e.code === 'KeyR') transformMode.value = 'scale'
  else if (e.code === 'Delete' || e.code === 'Backspace') {
    deleteSelected()
  }
}

onMounted(() => {
  fetchCoursesList()
  window.addEventListener('keydown', handleEditorKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleEditorKeyDown)
})

const formattedJson = computed(() => JSON.stringify(course.value, null, 2))
</script>

<template>
  <div class="flex h-[calc(100vh-4rem)] w-full flex-col overflow-hidden bg-default">
    <!-- Top Editor Toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-default bg-elevated/60 px-4 py-2.5">
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-map"
            class="size-5 text-primary"
          />
          <UInput
            v-model="course.meta.name"
            placeholder="Course Name"
            size="sm"
            class="w-48 font-semibold"
          />
        </div>

        <div class="flex items-center gap-1.5 text-xs">
          <span class="text-muted">Laps:</span>
          <UInput
            v-model.number="course.meta.laps"
            type="number"
            size="xs"
            class="w-14"
          />
        </div>

        <div class="flex items-center gap-1 border-l border-default pl-3 text-xs">
          <span class="text-muted">Modes:</span>
          <UButton
            v-for="m in GAME_MODES"
            :key="m.id"
            size="xs"
            :color="getCourseSupportedModes(course.meta).includes(m.id) ? 'primary' : 'neutral'"
            :variant="getCourseSupportedModes(course.meta).includes(m.id) ? 'solid' : 'outline'"
            :icon="m.icon"
            @click="toggleCourseSupportedMode(m.id)"
          >
            {{ m.shortName }}
          </UButton>
        </div>

        <!-- Gizmo Controls (only when editing) -->
        <div
          v-if="!isPlaytesting"
          class="flex items-center gap-1 border-l border-default pl-3"
        >
          <UButton
            size="xs"
            :color="transformMode === 'translate' ? 'primary' : 'neutral'"
            :variant="transformMode === 'translate' ? 'solid' : 'ghost'"
            icon="i-lucide-move"
            @click="transformMode = 'translate'"
          >
            Move (W)
          </UButton>
          <UButton
            size="xs"
            :color="transformMode === 'rotate' ? 'primary' : 'neutral'"
            :variant="transformMode === 'rotate' ? 'solid' : 'ghost'"
            icon="i-lucide-rotate-3d"
            @click="transformMode = 'rotate'"
          >
            Rotate (E)
          </UButton>
          <UButton
            size="xs"
            :color="transformMode === 'scale' ? 'primary' : 'neutral'"
            :variant="transformMode === 'scale' ? 'solid' : 'ghost'"
            icon="i-lucide-maximize-2"
            @click="transformMode = 'scale'"
          >
            Scale (R)
          </UButton>

          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            class="ml-1"
            @click="transformSpace = transformSpace === 'local' ? 'world' : 'local'"
          >
            {{ transformSpace === 'local' ? 'Local' : 'World' }}
          </UButton>

          <UButton
            size="xs"
            :color="snapEnabled ? 'primary' : 'neutral'"
            :variant="snapEnabled ? 'soft' : 'ghost'"
            @click="snapEnabled = !snapEnabled"
          >
            Snap {{ snapEnabled ? 'ON' : 'OFF' }}
          </UButton>

          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-focus"
            :disabled="!selectedEntry"
            @click="focusSelectedObject"
          >
            Focus (F)
          </UButton>

          <UButton
            size="xs"
            :color="showEnvironmentPanel ? 'info' : 'neutral'"
            :variant="showEnvironmentPanel ? 'solid' : 'outline'"
            icon="i-lucide-cloud-sun"
            class="ml-1"
            @click="showEnvironmentPanel = !showEnvironmentPanel"
          >
            Sky &amp; Weather
          </UButton>
        </div>
      </div>

      <!-- Right Actions: Save, Load, Import/Export, Playtest Toggle -->
      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="statusNotice"
          class="rounded-md bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary"
        >
          {{ statusNotice }}
        </span>

        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-file-plus"
          @click="createBlankCourse"
        >
          New
        </UButton>

        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-folder-open"
          @click="fetchCoursesList(); showLoadModal = true"
        >
          Load
        </UButton>

        <UButton
          size="xs"
          color="primary"
          variant="soft"
          icon="i-lucide-save"
          :loading="isSaving"
          @click="saveCourseToServer"
        >
          Save
        </UButton>

        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          @click="exportCourseJson"
        >
          Export JSON
        </UButton>

        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-upload"
          @click="triggerImportJson"
        >
          Import JSON
        </UButton>
        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json"
          class="hidden"
          @change="handleImportFile"
        >

        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-code"
          @click="showJsonModal = true"
        >
          JSON
        </UButton>

        <UButton
          size="sm"
          :color="isPlaytesting ? 'warning' : 'success'"
          variant="solid"
          :icon="isPlaytesting ? 'i-lucide-wrench' : 'i-lucide-play'"
          @click="isPlaytesting = !isPlaytesting"
        >
          {{ isPlaytesting ? 'Back to Editor' : 'Test Drive' }}
        </UButton>
      </div>
    </div>

    <!-- Main Workspace -->
    <div class="relative flex flex-1 overflow-hidden">
      <!-- Left Sidebar: Add Objects & Hierarchy (hidden during Test Drive) -->
      <div
        v-if="!isPlaytesting"
        class="flex w-72 shrink-0 flex-col border-r border-default bg-default"
      >
        <!-- Layer Visibility Bar -->
        <div class="border-b border-default p-3">
          <p class="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">
            Visible Layers
          </p>
          <div class="flex flex-wrap gap-1.5">
            <UButton
              size="xs"
              :color="visibility.meshes ? 'primary' : 'neutral'"
              :variant="visibility.meshes ? 'soft' : 'ghost'"
              @click="visibility.meshes = !visibility.meshes"
            >
              Meshes
            </UButton>
            <UButton
              size="xs"
              :color="visibility.colliders ? 'success' : 'neutral'"
              :variant="visibility.colliders ? 'soft' : 'ghost'"
              @click="visibility.colliders = !visibility.colliders"
            >
              Colliders
            </UButton>
            <UButton
              size="xs"
              :color="visibility.outOfBounds ? 'error' : 'neutral'"
              :variant="visibility.outOfBounds ? 'soft' : 'ghost'"
              @click="visibility.outOfBounds = !visibility.outOfBounds"
            >
              OOB
            </UButton>
            <UButton
              size="xs"
              :color="visibility.items ? 'warning' : 'neutral'"
              :variant="visibility.items ? 'soft' : 'ghost'"
              @click="visibility.items = !visibility.items"
            >
              Items
            </UButton>
            <UButton
              size="xs"
              :color="visibility.checkpoints ? 'info' : 'neutral'"
              :variant="visibility.checkpoints ? 'soft' : 'ghost'"
              @click="visibility.checkpoints = !visibility.checkpoints"
            >
              Checkpoints
            </UButton>
            <UButton
              size="xs"
              :color="visibility.start_pos ? 'primary' : 'neutral'"
              :variant="visibility.start_pos ? 'soft' : 'ghost'"
              @click="visibility.start_pos = !visibility.start_pos"
            >
              Start Pos
            </UButton>
            <UButton
              size="xs"
              :color="visibility.effects ? 'info' : 'neutral'"
              :variant="visibility.effects ? 'soft' : 'ghost'"
              @click="visibility.effects = !visibility.effects"
            >
              FX
            </UButton>
          </div>
        </div>

        <!-- Category Tabs -->
        <div class="grid grid-cols-6 border-b border-default bg-elevated/40 text-center text-[11px] font-medium">
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'meshes' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'meshes'"
          >
            Mesh ({{ course.meshes.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'colliders' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'colliders'"
          >
            Cols ({{ course.colliders.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'items' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'items'"
          >
            Item ({{ course.items.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'checkpoints' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'checkpoints'"
          >
            CPs ({{ course.checkpoints.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'start_pos' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'start_pos'"
          >
            Grid ({{ course.start_pos.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'effects' ? 'border-b-2 border-info text-info' : 'text-muted hover:text-default'"
            @click="activeTab = 'effects'"
          >
            FX ({{ (course.effects ?? []).length }})
          </button>
        </div>

        <!-- Quick Add Buttons for Active Tab -->
        <div class="border-b border-default bg-elevated/20 p-3">
          <div
            v-if="activeTab === 'meshes'"
            class="flex flex-wrap gap-1.5"
          >
            <UButton
              size="xs"
              icon="i-lucide-box"
              @click="addMesh('box')"
            >
              + Box
            </UButton>
            <UButton
              size="xs"
              icon="i-lucide-cylinder"
              @click="addMesh('cylinder')"
            >
              + Cylinder
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-box"
              @click="addMesh('glb')"
            >
              + GLB File
            </UButton>
          </div>

          <div
            v-else-if="activeTab === 'colliders'"
            class="flex flex-wrap gap-1.5"
          >
            <UButton
              size="xs"
              color="success"
              variant="soft"
              @click="addCollider('road')"
            >
              + Road
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              @click="addCollider('wall')"
            >
              + Wall
            </UButton>
            <UButton
              size="xs"
              color="warning"
              variant="soft"
              @click="addCollider('offroad')"
            >
              + Off-Road
            </UButton>
            <UButton
              size="xs"
              color="info"
              variant="soft"
              @click="addCollider('ice')"
            >
              + Ice
            </UButton>
            <UButton
              size="xs"
              color="primary"
              variant="soft"
              @click="addCollider('boost')"
            >
              + Boost Pad
            </UButton>
            <UButton
              size="xs"
              color="error"
              variant="soft"
              @click="addCollider('out_of_bounds')"
            >
              + Out of Bounds
            </UButton>
          </div>

          <div v-else-if="activeTab === 'items'">
            <UButton
              size="xs"
              color="warning"
              block
              icon="i-lucide-sparkles"
              @click="addItemBox"
            >
              + Add Item Box Spawn
            </UButton>
          </div>

          <div v-else-if="activeTab === 'checkpoints'">
            <UButton
              size="xs"
              color="info"
              block
              icon="i-lucide-flag"
              @click="addCheckpoint"
            >
              + Add Next Checkpoint (#{{ course.checkpoints.length }})
            </UButton>
          </div>

          <div v-else-if="activeTab === 'start_pos'">
            <UButton
              size="xs"
              color="primary"
              block
              icon="i-lucide-car"
              @click="addStartPos"
            >
              + Add Grid Slot (#{{ course.start_pos.length + 1 }})
            </UButton>
          </div>

          <div
            v-else-if="activeTab === 'effects'"
            class="flex flex-wrap gap-1.5"
          >
            <UButton
              size="xs"
              color="info"
              variant="soft"
              icon="i-lucide-cloud-fog"
              @click="addEffect('fog_zone')"
            >
              + Fog
            </UButton>
            <UButton
              size="xs"
              color="info"
              variant="soft"
              icon="i-lucide-droplets"
              @click="addEffect('puddle')"
            >
              + Puddle
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-wind"
              @click="addEffect('steam_vent')"
            >
              + Steam
            </UButton>
            <UButton
              size="xs"
              color="warning"
              variant="soft"
              icon="i-lucide-lamp-ceiling"
              @click="addEffect('spotlight')"
            >
              + Spotlight
            </UButton>
            <UButton
              size="xs"
              color="primary"
              variant="soft"
              icon="i-lucide-fan"
              @click="addEffect('wind_zone')"
            >
              + Wind
            </UButton>
            <UButton
              size="xs"
              color="error"
              variant="soft"
              icon="i-lucide-party-popper"
              @click="addEffect('confetti_zone')"
            >
              + Confetti
            </UButton>
          </div>
        </div>

        <!-- Object List -->
        <div class="flex-1 space-y-1 overflow-y-auto p-2">
          <template v-if="activeTab === 'meshes'">
            <button
              v-for="m in course.meshes"
              :key="m.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedId === m.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('meshes', m.id)"
            >
              <span class="flex items-center gap-2 truncate">
                <span
                  class="size-2.5 shrink-0 rounded-full"
                  :style="{ backgroundColor: m.color || '#64748b' }"
                />
                {{ m.name }}
              </span>
              <span class="text-[10px] text-muted">{{ m.file ? 'GLB' : m.primitive }}</span>
            </button>
          </template>

          <template v-else-if="activeTab === 'colliders'">
            <button
              v-for="c in course.colliders"
              :key="c.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedId === c.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('colliders', c.id)"
            >
              <span class="truncate">{{ c.name }}</span>
              <UBadge
                size="xs"
                variant="subtle"
                :color="c.outOfBounds || c.physics.surface === 'out_of_bounds' ? 'error' : c.boost.enabled ? 'warning' : 'success'"
              >
                {{ c.outOfBounds ? 'OOB' : c.boost.enabled ? 'boost' : c.physics.surface }}
              </UBadge>
            </button>
          </template>

          <template v-else-if="activeTab === 'items'">
            <button
              v-for="item in course.items"
              :key="item.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedId === item.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('items', item.id)"
            >
              <span class="truncate">{{ item.name }}</span>
              <span class="text-[10px] text-muted">{{ item.respawnTime }}s</span>
            </button>
          </template>

          <template v-else-if="activeTab === 'checkpoints'">
            <div
              v-for="cp in course.checkpoints"
              :key="cp.id"
              class="flex items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors"
              :class="selectedId === cp.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('checkpoints', cp.id)"
            >
              <span class="truncate">
                #{{ cp.order }} — {{ cp.name }}
              </span>
              <div class="flex items-center gap-0.5">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-chevron-up"
                  @click.stop="moveCheckpointOrder(cp, -1)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-chevron-down"
                  @click.stop="moveCheckpointOrder(cp, 1)"
                />
              </div>
            </div>
          </template>

          <template v-else-if="activeTab === 'start_pos'">
            <button
              v-for="sp in course.start_pos"
              :key="sp.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedId === sp.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('start_pos', sp.id)"
            >
              <span class="truncate">{{ sp.name }}</span>
              <span class="text-[10px] text-muted">Grid #{{ sp.gridIndex }}</span>
            </button>
          </template>

          <template v-else-if="activeTab === 'effects'">
            <p
              v-if="!(course.effects ?? []).length"
              class="px-2 py-4 text-center text-xs text-muted"
            >
              Place Fog Volumes, Puddles, Steam Vents, Spotlights, Wind Gusts, or Confetti!
            </p>
            <button
              v-for="fx in (course.effects ?? [])"
              :key="fx.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedId === fx.id ? 'bg-info/15 font-semibold text-info' : 'hover:bg-elevated'"
              @click="selectObject('effects', fx.id)"
            >
              <span class="flex items-center gap-2 truncate">
                <span
                  class="size-2.5 shrink-0 rounded-full border border-white/20"
                  :style="{ backgroundColor: fx.color || '#cbd5e1' }"
                />
                {{ fx.name }}
              </span>
              <UBadge
                size="xs"
                variant="subtle"
                :color="fx.kind === 'fog_zone' || fx.kind === 'puddle' ? 'info' : fx.kind === 'spotlight' ? 'warning' : fx.kind === 'confetti_zone' ? 'error' : 'neutral'"
              >
                {{ fx.kind.replace('_', ' ') }}
              </UBadge>
            </button>
          </template>
        </div>
      </div>

      <!-- Center 3D Viewport -->
      <div class="relative flex-1 bg-slate-950">
        <!-- Floating Sky & Weather Studio Panel -->
        <div
          v-if="showEnvironmentPanel && !isPlaytesting"
          class="absolute top-3 right-3 z-30 flex max-h-[calc(100%-1.5rem)] w-80 flex-col overflow-hidden rounded-xl border border-default bg-default/95 shadow-2xl backdrop-blur-md"
        >
          <div class="flex items-center justify-between border-b border-default px-3.5 py-2.5">
            <div class="flex items-center gap-2">
              <UIcon
                name="i-lucide-cloud-sun"
                class="size-4 text-info"
              />
              <span class="text-xs font-bold tracking-wide uppercase">Sky &amp; Weather Studio</span>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              @click="showEnvironmentPanel = false"
            />
          </div>

          <div class="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
            <!-- One-Click Presets -->
            <div class="space-y-1.5">
              <p class="text-[10px] font-semibold tracking-wider text-muted uppercase">
                Quick Presets
              </p>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  v-for="preset in COURSE_ENVIRONMENT_PRESETS"
                  :key="preset.id"
                  type="button"
                  class="flex items-center gap-2 rounded-lg border border-default bg-elevated/60 px-2 py-1.5 text-left transition-colors hover:border-info hover:bg-info/10"
                  :title="`${preset.name} (${preset.badge})`"
                  @click="applyEnvironmentPreset(preset)"
                >
                  <span
                    class="size-5 shrink-0 rounded-md border border-white/20"
                    :style="{
                      background: `linear-gradient(180deg, ${preset.settings.skybox.topColor}, ${preset.settings.skybox.midColor}, ${preset.settings.skybox.bottomColor})`
                    }"
                  />
                  <span class="truncate text-[11px] font-semibold">{{ preset.name }}</span>
                </button>
              </div>
            </div>

            <!-- Skybox & Gradient -->
            <div class="space-y-2.5 rounded-lg border border-default p-2.5">
              <p class="text-[11px] font-semibold">
                Skybox &amp; Gradient
              </p>

              <div class="grid grid-cols-2 gap-1.5">
                <UButton
                  size="xs"
                  :color="courseEnv.skybox.mode === 'gradient' ? 'info' : 'neutral'"
                  :variant="courseEnv.skybox.mode === 'gradient' ? 'solid' : 'outline'"
                  block
                  @click="courseEnv.skybox.mode = 'gradient'"
                >
                  Gradient Sky
                </UButton>
                <UButton
                  size="xs"
                  :color="courseEnv.skybox.mode === 'solid' ? 'info' : 'neutral'"
                  :variant="courseEnv.skybox.mode === 'solid' ? 'solid' : 'outline'"
                  block
                  @click="courseEnv.skybox.mode = 'solid'"
                >
                  Solid Color
                </UButton>
              </div>

              <div class="grid grid-cols-3 gap-2">
                <label class="space-y-1">
                  <span class="block text-[10px] text-muted">{{ courseEnv.skybox.mode === 'solid' ? 'Sky Color' : 'Top' }}</span>
                  <input
                    v-model="courseEnv.skybox.topColor"
                    type="color"
                    class="h-7 w-full cursor-pointer rounded border border-default"
                  >
                </label>
                <label
                  v-if="courseEnv.skybox.mode === 'gradient'"
                  class="space-y-1"
                >
                  <span class="block text-[10px] text-muted">Horizon</span>
                  <input
                    v-model="courseEnv.skybox.midColor"
                    type="color"
                    class="h-7 w-full cursor-pointer rounded border border-default"
                  >
                </label>
                <label
                  v-if="courseEnv.skybox.mode === 'gradient'"
                  class="space-y-1"
                >
                  <span class="block text-[10px] text-muted">Bottom</span>
                  <input
                    v-model="courseEnv.skybox.bottomColor"
                    type="color"
                    class="h-7 w-full cursor-pointer rounded border border-default"
                  >
                </label>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <label class="space-y-1">
                  <span class="flex justify-between text-[10px] text-muted">
                    <span>Sun Elev</span>
                    <span>{{ Math.round(courseEnv.skybox.sunElevation) }}°</span>
                  </span>
                  <input
                    v-model.number="courseEnv.skybox.sunElevation"
                    type="range"
                    min="-15"
                    max="85"
                    step="1"
                    class="w-full accent-sky-400"
                  >
                </label>
                <label class="space-y-1">
                  <span class="flex justify-between text-[10px] text-muted">
                    <span>Sun Azim</span>
                    <span>{{ Math.round(courseEnv.skybox.sunAzimuth) }}°</span>
                  </span>
                  <input
                    v-model.number="courseEnv.skybox.sunAzimuth"
                    type="range"
                    min="0"
                    max="360"
                    step="5"
                    class="w-full accent-sky-400"
                  >
                </label>
              </div>

              <div class="flex items-center justify-between gap-2">
                <label class="flex items-center gap-1.5">
                  <input
                    v-model="courseEnv.skybox.showSun"
                    type="checkbox"
                  >
                  <span>Show Sun/Moon</span>
                </label>
                <input
                  v-model="courseEnv.skybox.sunColor"
                  type="color"
                  title="Sun / Directional Light Color"
                  class="h-6 w-9 cursor-pointer rounded border border-default"
                >
              </div>

              <div class="grid grid-cols-2 gap-2">
                <label class="space-y-1">
                  <span class="flex justify-between text-[10px] text-muted">
                    <span>Clouds</span>
                    <span>{{ Math.round(courseEnv.skybox.cloudCoverage * 100) }}%</span>
                  </span>
                  <input
                    v-model.number="courseEnv.skybox.cloudCoverage"
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    class="w-full accent-sky-400"
                  >
                </label>
                <label class="space-y-1">
                  <span class="flex justify-between text-[10px] text-muted">
                    <span>Stars</span>
                    <span>{{ Math.round(courseEnv.skybox.starsOpacity * 100) }}%</span>
                  </span>
                  <input
                    v-model.number="courseEnv.skybox.starsOpacity"
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    class="w-full accent-sky-400"
                  >
                </label>
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] text-muted">Cloud Tint</span>
                <input
                  v-model="courseEnv.skybox.cloudColor"
                  type="color"
                  class="h-6 w-9 cursor-pointer rounded border border-default"
                >
              </div>
            </div>

            <!-- Weather Controls -->
            <div class="space-y-2.5 rounded-lg border border-default p-2.5">
              <p class="text-[11px] font-semibold">
                Weather
              </p>

              <select
                v-model="courseEnv.weather.type"
                class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-xs"
              >
                <option value="none">
                  Clear Sky (No Precipitation)
                </option>
                <option value="cloudy">
                  Cloudy / Overcast
                </option>
                <option value="rain">
                  Rain Shower
                </option>
                <option value="heavy_rain">
                  Heavy Rain / Storm
                </option>
                <option value="snow">
                  Campus Snowfall
                </option>
                <option value="autumn_leaves">
                  Autumn Leaves
                </option>
              </select>

              <label class="block space-y-1">
                <span class="flex justify-between text-[10px] text-muted">
                  <span>Weather Intensity</span>
                  <span>{{ Math.round(courseEnv.weather.intensity * 100) }}%</span>
                </span>
                <input
                  v-model.number="courseEnv.weather.intensity"
                  type="range"
                  min="0.2"
                  max="1.8"
                  step="0.05"
                  class="w-full accent-sky-400"
                >
              </label>

              <div class="grid grid-cols-2 gap-2">
                <label class="space-y-1">
                  <span class="block text-[10px] text-muted">Wind X</span>
                  <UInput
                    v-model.number="courseEnv.weather.windX"
                    type="number"
                    step="0.5"
                    size="xs"
                  />
                </label>
                <label class="space-y-1">
                  <span class="block text-[10px] text-muted">Wind Z</span>
                  <UInput
                    v-model.number="courseEnv.weather.windZ"
                    type="number"
                    step="0.5"
                    size="xs"
                  />
                </label>
              </div>

              <label class="flex items-center gap-2">
                <input
                  v-model="courseEnv.weather.lightning"
                  type="checkbox"
                >
                <span>Occasional Storm Lightning Flashes</span>
              </label>
            </div>

            <!-- Lighting & Global Fog -->
            <div class="space-y-2.5 rounded-lg border border-default p-2.5">
              <p class="text-[11px] font-semibold">
                Lighting &amp; Global Fog
              </p>

              <div class="grid grid-cols-2 gap-2">
                <label class="space-y-1">
                  <span class="flex justify-between text-[10px] text-muted">
                    <span>Sun Light</span>
                    <span>{{ courseEnv.lighting.sunIntensity.toFixed(1) }}</span>
                  </span>
                  <input
                    v-model.number="courseEnv.lighting.sunIntensity"
                    type="range"
                    min="0"
                    max="3"
                    step="0.1"
                    class="w-full accent-amber-400"
                  >
                </label>
                <label class="space-y-1">
                  <span class="flex justify-between text-[10px] text-muted">
                    <span>Ambient</span>
                    <span>{{ courseEnv.lighting.ambientIntensity.toFixed(1) }}</span>
                  </span>
                  <input
                    v-model.number="courseEnv.lighting.ambientIntensity"
                    type="range"
                    min="0.1"
                    max="2.5"
                    step="0.1"
                    class="w-full accent-amber-400"
                  >
                </label>
              </div>

              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] text-muted">Ambient Tint</span>
                <input
                  v-model="courseEnv.lighting.ambientColor"
                  type="color"
                  class="h-6 w-9 cursor-pointer rounded border border-default"
                >
              </div>

              <div class="border-t border-default pt-2">
                <div class="flex items-center justify-between">
                  <label class="flex items-center gap-2 font-medium">
                    <input
                      v-model="courseEnv.globalFog.enabled"
                      type="checkbox"
                    >
                    <span>Global Distance Fog</span>
                  </label>
                  <input
                    v-model="courseEnv.globalFog.color"
                    type="color"
                    class="h-6 w-9 cursor-pointer rounded border border-default"
                  >
                </div>

                <div
                  v-if="courseEnv.globalFog.enabled"
                  class="mt-2 grid grid-cols-2 gap-2"
                >
                  <label class="space-y-1">
                    <span class="block text-[10px] text-muted">Near (m)</span>
                    <UInput
                      v-model.number="courseEnv.globalFog.near"
                      type="number"
                      step="5"
                      min="1"
                      size="xs"
                    />
                  </label>
                  <label class="space-y-1">
                    <span class="block text-[10px] text-muted">Far (m)</span>
                    <UInput
                      v-model.number="courseEnv.globalFog.far"
                      type="number"
                      step="10"
                      min="10"
                      size="xs"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Playtest HUD Overlay -->
        <div
          v-if="isPlaytesting"
          class="pointer-events-none absolute inset-x-0 top-4 z-30 flex flex-col items-center gap-2 px-4"
        >
          <div class="pointer-events-auto flex flex-wrap items-center gap-4 rounded-xl border border-default bg-default/90 px-5 py-2.5 shadow-lg backdrop-blur-sm">
            <div>
              <p class="text-[10px] tracking-wider text-muted uppercase">
                Lap
              </p>
              <p class="text-lg font-bold">
                {{ playtestHud.lap }} / {{ playtestHud.totalLaps }}
              </p>
            </div>

            <div class="border-l border-default pl-4">
              <p class="text-[10px] tracking-wider text-muted uppercase">
                Checkpoints
              </p>
              <p class="text-lg font-bold">
                {{ playtestHud.checkpointIndex }} / {{ playtestHud.totalCheckpoints }}
              </p>
            </div>

            <div class="border-l border-default pl-4">
              <p class="text-[10px] tracking-wider text-muted uppercase">
                Speed
              </p>
              <p class="text-lg font-bold">
                {{ playtestHud.speedKmh }} km/h
              </p>
            </div>

            <div class="border-l border-default pl-4">
              <p class="text-[10px] tracking-wider text-muted uppercase">
                Surface
              </p>
              <UBadge
                size="sm"
                :color="playtestHud.boostActive ? 'warning' : playtestHud.surface === 'ice' ? 'info' : playtestHud.surface === 'offroad' ? 'warning' : 'success'"
              >
                {{ playtestHud.boostActive ? 'BOOSTING' : playtestHud.surface }}
              </UBadge>
            </div>

            <div class="border-l border-default pl-4">
              <p class="text-[10px] tracking-wider text-muted uppercase">
                ItemBox (E / Shift)
              </p>
              <UBadge
                size="sm"
                :color="playtestHud.heldItem ? 'warning' : 'neutral'"
                variant="subtle"
              >
                {{ playtestHud.heldItem || 'Empty' }}
              </UBadge>
            </div>

            <div class="border-l border-default pl-4">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                @click="showTriggerWireframesInPlaytest = !showTriggerWireframesInPlaytest"
              >
                {{ showTriggerWireframesInPlaytest ? 'Hide Colliders' : 'Show Colliders' }}
              </UButton>
            </div>
          </div>

          <div
            v-if="playtestHud.statusBanner"
            class="rounded-full bg-primary px-5 py-1.5 text-sm font-bold text-white shadow-lg"
          >
            {{ playtestHud.statusBanner }}
          </div>
        </div>

        <RaceJuiceOverlay
          v-if="isPlaytesting"
          :speed-ratio="playtestHud.speedRatio"
          :boost-active="playtestHud.boostActive"
          :boost-intensity="playtestHud.boostIntensity"
          :impact-flash="playtestHud.impactFlash"
          :drift-dir="playtestHud.driftDir"
          :drift-tier="playtestHud.driftTier"
          :drift-charge="playtestHud.driftCharge"
          :touch-active="showTouchControls"
        />

        <TouchControlsOverlay
          v-if="isPlaytesting && showTouchControls"
          :held-item="playtestHud.heldItem"
          :drift-tier="playtestHud.driftTier"
          :boost-active="playtestHud.boostActive"
        />

        <ClientOnly
          fallback-tag="div"
          fallback="Loading 3D Editor..."
        >
          <TresCanvas
            v-if="isPlaytesting"
            key="playtest-canvas"
            shadows
          >
            <Suspense>
              <CourseEditorCoursePlaytest
                :course="course"
                :show-trigger-wireframes="showTriggerWireframesInPlaytest"
                @hud-update="playtestHud = $event"
              />
            </Suspense>
          </TresCanvas>

          <TresCanvas
            v-else
            key="editor-canvas"
            shadows
          >
            <Suspense>
              <CourseEditorCanvas
                ref="editorCanvasRef"
                :course="course"
                :selected-category="selectedCategory"
                :selected-id="selectedId"
                :transform-mode="transformMode"
                :transform-space="transformSpace"
                :snap-enabled="snapEnabled"
                :visibility="visibility"
                @select="selectObject"
                @transform-updated="syncEulerFromSelected"
              />
            </Suspense>
          </TresCanvas>
        </ClientOnly>
      </div>

      <!-- Right Sidebar: Inspector Panel (hidden during Test Drive) -->
      <div
        v-if="!isPlaytesting"
        class="w-80 shrink-0 overflow-y-auto border-l border-default bg-default p-4"
      >
        <div
          v-if="!selectedEntry"
          class="flex h-full flex-col items-center justify-center text-center text-sm text-muted"
        >
          <UIcon
            name="i-lucide-mouse-pointer-click"
            class="mb-2 size-8"
          />
          <p>Select any object in the 3D view or left hierarchy to inspect and edit its properties.</p>
        </div>

        <div
          v-else
          class="space-y-5"
        >
          <!-- Header & Actions -->
          <div class="flex items-center justify-between gap-2 border-b border-default pb-3">
            <div>
              <p class="text-[10px] font-semibold tracking-wider text-muted uppercase">
                {{ selectedCategory }}
              </p>
              <p class="font-mono text-xs text-muted">
                {{ selectedEntry.id }}
              </p>
            </div>

            <div class="flex items-center gap-1">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-focus"
                title="Focus Camera (F)"
                @click="focusSelectedObject"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-copy"
                title="Duplicate"
                @click="duplicateSelected"
              />
              <UButton
                size="xs"
                color="error"
                variant="soft"
                icon="i-lucide-trash-2"
                title="Delete"
                @click="deleteSelected"
              />
            </div>
          </div>

          <UFormField label="Name">
            <UInput
              v-model="selectedEntry.name"
              size="sm"
              class="w-full"
            />
          </UFormField>

          <!-- Transform Editor (pos, rot, scale) -->
          <div class="space-y-3 rounded-lg border border-default p-3">
            <p class="text-xs font-semibold">
              Transform (pos, rot, scale)
            </p>

            <div>
              <span class="text-xs text-muted">Position [x, y, z]</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="selectedEntry.transform.pos[0]"
                  type="number"
                  step="0.5"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedEntry.transform.pos[1]"
                  type="number"
                  step="0.5"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedEntry.transform.pos[2]"
                  type="number"
                  step="0.5"
                  size="xs"
                />
              </div>
            </div>

            <div>
              <span class="text-xs text-muted">Rotation (Degrees X, Y, Z)</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="eulerDegrees.x"
                  type="number"
                  step="5"
                  size="xs"
                  @update:model-value="applyEulerToSelected"
                />
                <UInput
                  v-model.number="eulerDegrees.y"
                  type="number"
                  step="5"
                  size="xs"
                  @update:model-value="applyEulerToSelected"
                />
                <UInput
                  v-model.number="eulerDegrees.z"
                  type="number"
                  step="5"
                  size="xs"
                  @update:model-value="applyEulerToSelected"
                />
              </div>
              <p class="mt-1 font-mono text-[10px] text-muted">
                quat: [{{ selectedEntry.transform.rot.map(n => Number(n).toFixed(2)).join(', ') }}]
              </p>
            </div>

            <div>
              <span class="text-xs text-muted">Scale [x, y, z]</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="selectedEntry.transform.scale[0]"
                  type="number"
                  step="0.5"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedEntry.transform.scale[1]"
                  type="number"
                  step="0.5"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedEntry.transform.scale[2]"
                  type="number"
                  step="0.5"
                  size="xs"
                />
              </div>
            </div>
          </div>

          <!-- Category-specific: MESH -->
          <div
            v-if="selectedMesh"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Mesh Settings
            </p>

            <UFormField label="File Link (.glb / .gltf)">
              <UInput
                v-model="selectedMesh.file"
                placeholder="/models/track.glb (leave empty for primitive)"
                size="xs"
                class="w-full"
              />
            </UFormField>

            <UFormField label="Fallback / Blockout Primitive">
              <select
                v-model="selectedMesh.primitive"
                class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-xs"
              >
                <option value="box">
                  Box
                </option>
                <option value="cylinder">
                  Cylinder
                </option>
                <option value="sphere">
                  Sphere
                </option>
                <option value="plane">
                  Plane
                </option>
              </select>
            </UFormField>

            <UFormField label="Color">
              <div class="flex items-center gap-2">
                <input
                  v-model="selectedMesh.color"
                  type="color"
                  class="h-7 w-10 cursor-pointer rounded border border-default"
                >
                <UInput
                  v-model="selectedMesh.color"
                  size="xs"
                  class="flex-1"
                />
              </div>
            </UFormField>
          </div>

          <!-- Category-specific: COLLIDER -->
          <div
            v-if="selectedCollider"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Collider &amp; Surface Physics
            </p>

            <UFormField label="Collider Shape (type)">
              <select
                v-model="selectedCollider.type"
                class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-xs"
              >
                <option value="cube">
                  cube
                </option>
                <option value="sphere">
                  sphere
                </option>
                <option value="cylinder">
                  cylinder
                </option>
                <option value="capsule">
                  capsule
                </option>
                <option value="mesh">
                  mesh (trimesh file)
                </option>
              </select>
            </UFormField>

            <UFormField
              v-if="selectedCollider.type === 'mesh'"
              label="Collider Mesh File (.glb)"
            >
              <UInput
                v-model="selectedCollider.file"
                placeholder="/models/track_collider.glb"
                size="xs"
                class="w-full"
              />
            </UFormField>

            <div class="flex flex-col gap-2 pt-1 text-xs">
              <label class="flex items-center gap-2">
                <input
                  v-model="selectedCollider.outOfBounds"
                  type="checkbox"
                  @change="if (selectedCollider.outOfBounds) { selectedCollider.physics.surface = 'out_of_bounds'; selectedCollider.isSensor = true }"
                >
                <span class="font-medium text-error">Out of Bounds Respawn Trigger</span>
              </label>

              <label class="flex items-center gap-2">
                <input
                  v-model="selectedCollider.isSensor"
                  type="checkbox"
                >
                <span>Sensor / Trigger Zone Only (no solid wall)</span>
              </label>
            </div>

            <UFormField label="Surface Type">
              <select
                v-model="selectedCollider.physics.surface"
                class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-xs"
              >
                <option value="road">
                  road (normal grip)
                </option>
                <option value="offroad">
                  offroad (slow grass/mud)
                </option>
                <option value="ice">
                  ice (high slippiness)
                </option>
                <option value="wall">
                  wall (barrier)
                </option>
                <option value="out_of_bounds">
                  out_of_bounds (respawn)
                </option>
              </select>
            </UFormField>

            <div class="grid grid-cols-3 gap-2">
              <UFormField label="Slippiness">
                <UInput
                  v-model.number="selectedCollider.physics.slippiness"
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  size="xs"
                />
              </UFormField>
              <UFormField label="Speed Mult">
                <UInput
                  v-model.number="selectedCollider.physics.speedMultiplier"
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="2"
                  size="xs"
                />
              </UFormField>
              <UFormField label="Restitution">
                <UInput
                  v-model.number="selectedCollider.physics.restitution"
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  size="xs"
                />
              </UFormField>
            </div>

            <!-- Boost Settings -->
            <div class="space-y-2 border-t border-default pt-3">
              <label class="flex items-center gap-2 text-xs font-semibold">
                <input
                  v-model="selectedCollider.boost.enabled"
                  type="checkbox"
                >
                <span>Enable Boost Pad</span>
              </label>

              <template v-if="selectedCollider.boost.enabled">
                <div class="grid grid-cols-2 gap-2">
                  <UFormField label="Boost Speed">
                    <UInput
                      v-model.number="selectedCollider.boost.strength"
                      type="number"
                      step="2"
                      size="xs"
                    />
                  </UFormField>
                  <UFormField label="Duration (s)">
                    <UInput
                      v-model.number="selectedCollider.boost.duration"
                      type="number"
                      step="0.2"
                      size="xs"
                    />
                  </UFormField>
                </div>

                <div>
                  <span class="text-xs text-muted">Boost Vector3 [x, y, z]</span>
                  <div class="mt-1 grid grid-cols-3 gap-1.5">
                    <UInput
                      v-model.number="selectedCollider.boost.direction[0]"
                      type="number"
                      step="0.1"
                      size="xs"
                    />
                    <UInput
                      v-model.number="selectedCollider.boost.direction[1]"
                      type="number"
                      step="0.1"
                      size="xs"
                    />
                    <UInput
                      v-model.number="selectedCollider.boost.direction[2]"
                      type="number"
                      step="0.1"
                      size="xs"
                    />
                  </div>
                </div>
              </template>
            </div>
          </div>

          <!-- Category-specific: ITEM -->
          <div
            v-if="selectedItem"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Item Box Settings
            </p>
            <UFormField label="Respawn Time (seconds)">
              <UInput
                v-model.number="selectedItem.respawnTime"
                type="number"
                step="0.5"
                min="0.5"
                size="xs"
              />
            </UFormField>
          </div>

          <!-- Category-specific: CHECKPOINT -->
          <div
            v-if="selectedCheckpoint"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Checkpoint Settings
            </p>
            <UFormField label="Sequence Order">
              <UInput
                v-model.number="selectedCheckpoint.order"
                type="number"
                min="0"
                size="xs"
              />
            </UFormField>
            <label class="flex items-center gap-2 text-xs">
              <input
                v-model="selectedCheckpoint.isFinishLine"
                type="checkbox"
              >
              <span>Is Start / Finish Line</span>
            </label>
          </div>

          <!-- Category-specific: START POS -->
          <div
            v-if="selectedStartPos"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Start Grid Slot
            </p>
            <UFormField label="Grid Index (0 = Pole Position)">
              <UInput
                v-model.number="selectedStartPos.gridIndex"
                type="number"
                min="0"
                size="xs"
              />
            </UFormField>
          </div>

          <!-- Category-specific: TRACK FX -->
          <div
            v-if="selectedEffect"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Track FX &amp; Atmosphere Object
            </p>

            <UFormField label="Effect Type">
              <select
                v-model="selectedEffect.kind"
                class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-xs"
              >
                <option value="fog_zone">
                  Fog Volume (Placeable Mist + Camera Fog)
                </option>
                <option value="puddle">
                  Water Puddle (Glossy Ripples + Slight Hydroplane)
                </option>
                <option value="steam_vent">
                  Steam Vent (Floor Grate + Rising Steam)
                </option>
                <option value="spotlight">
                  Campus Spotlight (Light Beam + Lamp)
                </option>
                <option value="wind_zone">
                  Wind Gust Tunnel (Pushes Karts along -Z)
                </option>
                <option value="confetti_zone">
                  Confetti Zone (Swirling Celebration Confetti)
                </option>
              </select>
            </UFormField>

            <UFormField label="Color / Tint">
              <div class="flex items-center gap-2">
                <input
                  v-model="selectedEffect.color"
                  type="color"
                  class="h-7 w-10 cursor-pointer rounded border border-default"
                >
                <UInput
                  v-model="selectedEffect.color"
                  size="xs"
                  class="flex-1"
                />
              </div>
            </UFormField>

            <UFormField :label="`Density / Intensity (${Math.round((selectedEffect.density ?? 0.65) * 100)}%)`">
              <input
                v-model.number="selectedEffect.density"
                type="range"
                min="0.1"
                max="1.5"
                step="0.05"
                class="w-full accent-sky-400"
              >
            </UFormField>

            <UFormField
              v-if="selectedEffect.kind === 'wind_zone' || selectedEffect.kind === 'puddle'"
              :label="selectedEffect.kind === 'wind_zone' ? 'Push Force (m/s²)' : 'Hydroplane Slippiness (0–1)'"
            >
              <UInput
                v-model.number="selectedEffect.strength"
                type="number"
                :step="selectedEffect.kind === 'wind_zone' ? 2 : 0.05"
                :min="0"
                :max="selectedEffect.kind === 'wind_zone' ? 60 : 1"
                size="xs"
              />
            </UFormField>

            <p class="rounded-md bg-elevated/60 p-2 text-[11px] leading-relaxed text-muted">
              <template v-if="selectedEffect.kind === 'fog_zone'">
                Scale this box to cover a room, hallway, or outdoor valley. Players driving inside experience soft localized mist and smooth camera fog!
              </template>
              <template v-else-if="selectedEffect.kind === 'puddle'">
                Place flat on the road surface (scale X/Z). Adds glossy animated water ripples and playful hydroplane slip when driving through.
              </template>
              <template v-else-if="selectedEffect.kind === 'steam_vent'">
                Floor vent grate that emits continuously rising soft steam plumes — awesome for basements, labs, or rainy streets.
              </template>
              <template v-else-if="selectedEffect.kind === 'spotlight'">
                Overhead lamp housing with a volumetric light cone and real point light. Rotate to aim dramatic pools of light!
              </template>
              <template v-else-if="selectedEffect.kind === 'wind_zone'">
                Animated gust ribbons that push karts along the object's local forward (-Z) direction. Rotate with E to aim the wind!
              </template>
              <template v-else>
                Continuous swirling party confetti — place over the finish line, podium, or secret shortcuts!
              </template>
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- Load Saved Course Overlay Panel -->
    <div
      v-if="showLoadModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <UCard class="w-full max-w-lg">
        <template #header>
          <div class="flex items-center justify-between">
            <h3 class="font-bold">
              Load Course from Server
            </h3>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              @click="showLoadModal = false"
            />
          </div>
        </template>

        <div class="max-h-80 space-y-2 overflow-y-auto">
          <div
            v-for="item in savedCourses"
            :key="item.id"
            class="flex items-center justify-between rounded-lg border border-default p-3"
          >
            <div>
              <p class="font-semibold">
                {{ item.name }}
              </p>
              <p class="text-xs text-muted">
                {{ item.counts.meshes }} meshes • {{ item.counts.colliders }} colliders • {{ item.counts.checkpoints }} checkpoints • {{ item.counts.items }} items
              </p>
            </div>
            <UButton
              size="xs"
              color="primary"
              @click="loadCourseFromServer(item.id)"
            >
              Load
            </UButton>
          </div>
        </div>
      </UCard>
    </div>

    <!-- Raw JSON Viewer Overlay Panel -->
    <div
      v-if="showJsonModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <UCard class="w-full max-w-3xl">
        <template #header>
          <div class="flex items-center justify-between">
            <h3 class="font-bold">
              Course JSON Format
            </h3>
            <div class="flex items-center gap-2">
              <UButton
                size="xs"
                color="primary"
                variant="soft"
                icon="i-lucide-download"
                @click="exportCourseJson"
              >
                Download .json
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-x"
                @click="showJsonModal = false"
              />
            </div>
          </div>
        </template>

        <pre class="max-h-96 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs text-slate-200">{{ formattedJson }}</pre>
      </UCard>
    </div>
  </div>
</template>
