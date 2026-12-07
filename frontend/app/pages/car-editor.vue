<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { TresCanvas } from '@tresjs/core'
import {
  createDefaultOfficeChairCar,
  createRollingShelfCar,
  createBlankCar,
  createIdentityTransform
} from '~/types/car'
import type {
  CarData,
  CarEditorCategory,
  CarModelEntry,
  CarWheelEntry,
  WheelVisualStyle
} from '~/types/car'
import CarEditorCarEditorCanvas from '~/components/CarEditor/CarEditorCanvas.client.vue'
import CarEditorCarPlaytest from '~/components/CarEditor/CarPlaytest.client.vue'

interface CarListSummary {
  id: string
  name: string
  archetype: string
  updatedAt: string
  counts: {
    models: number
    wheels: number
  }
}

const car = ref<CarData>(createDefaultOfficeChairCar())
const activeTab = ref<CarEditorCategory>('wheels')
const selectedCategory = ref<CarEditorCategory | null>('avatar')
const selectedId = ref<string | null>('avatar_slot')

const isPlaytesting = ref(false)
const playtestSpeedKmh = ref(0)
const previewWheelSpin = ref(false)
const showJsonModal = ref(false)
const showLoadModal = ref(false)

const transformMode = ref<'translate' | 'rotate' | 'scale'>('translate')
const transformSpace = ref<'world' | 'local'>('local')
const snapEnabled = ref(true)

const visibility = reactive({
  models: true,
  avatar: true,
  wheels: true,
  collider: false
})

const savedCars = ref<CarListSummary[]>([])
const isSaving = ref(false)
const statusNotice = ref<string | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const carCanvasRef = ref<{ focusSelected: () => void } | null>(null)

const showNotice = (msg: string) => {
  statusNotice.value = msg
  setTimeout(() => {
    if (statusNotice.value === msg) {
      statusNotice.value = null
    }
  }, 3000)
}

const focusSelectedObject = () => {
  carCanvasRef.value?.focusSelected()
}

// Selected entry getters
const selectedModel = computed<CarModelEntry | null>(() => {
  if (selectedCategory.value !== 'models' || !selectedId.value) return null
  return car.value.models.find(m => m.id === selectedId.value) ?? null
})

const selectedWheel = computed<CarWheelEntry | null>(() => {
  if (selectedCategory.value !== 'wheels' || !selectedId.value) return null
  return car.value.wheels.find(w => w.id === selectedId.value) ?? null
})

const selectedAvatar = computed(() => {
  if (selectedCategory.value !== 'avatar') return null
  return car.value.avatar
})

const selectedTransform = computed(() => {
  if (selectedModel.value) return selectedModel.value.transform
  if (selectedWheel.value) return selectedWheel.value.transform
  if (selectedAvatar.value) return selectedAvatar.value.transform
  return null
})

// Euler degree helper for the inspector
const eulerDegrees = reactive({ x: 0, y: 0, z: 0 })
const tmpQuat = new THREE.Quaternion()
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ')

const syncEulerFromSelected = () => {
  const t = selectedTransform.value
  if (!t) return
  const r = t.rot
  tmpQuat.set(r[0], r[1], r[2], r[3])
  tmpEuler.setFromQuaternion(tmpQuat, 'YXZ')
  eulerDegrees.x = Math.round(THREE.MathUtils.radToDeg(tmpEuler.x) * 10) / 10
  eulerDegrees.y = Math.round(THREE.MathUtils.radToDeg(tmpEuler.y) * 10) / 10
  eulerDegrees.z = Math.round(THREE.MathUtils.radToDeg(tmpEuler.z) * 10) / 10
}

const applyEulerToSelected = () => {
  const t = selectedTransform.value
  if (!t) return
  tmpEuler.set(
    THREE.MathUtils.degToRad(Number(eulerDegrees.x) || 0),
    THREE.MathUtils.degToRad(Number(eulerDegrees.y) || 0),
    THREE.MathUtils.degToRad(Number(eulerDegrees.z) || 0),
    'YXZ'
  )
  tmpQuat.setFromEuler(tmpEuler)
  const round4 = (n: number) => Math.round(n * 10000) / 10000
  t.rot = [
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

const selectObject = (category: CarEditorCategory, id: string) => {
  activeTab.value = category
  selectedCategory.value = category
  selectedId.value = id
  syncEulerFromSelected()
}

const makeId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`

// Quick-add actions for Models & Unlimited Wheels
const addModelPart = (preset: 'box' | 'cylinder' | 'sphere' | 'glb') => {
  const id = makeId('model')
  const count = car.value.models.length + 1
  const newModel: CarModelEntry = {
    id,
    name:
      preset === 'glb'
        ? `Custom GLB Model #${count}`
        : `${preset.charAt(0).toUpperCase() + preset.slice(1)} Part #${count}`,
    file: preset === 'glb' ? '/models/chair_part.glb' : '',
    primitive: preset === 'glb' ? 'box' : preset,
    color: preset === 'cylinder' ? '#94a3b8' : '#3b82f6',
    transform: createIdentityTransform(
      [0, 0.6, 0],
      preset === 'cylinder' ? [0.2, 0.6, 0.2] : [0.8, 0.2, 0.8]
    )
  }
  car.value.models.push(newModel)
  selectObject('models', id)
}

const addSingleWheel = (style: WheelVisualStyle = 'caster') => {
  const id = makeId('wheel')
  const count = car.value.wheels.length + 1
  const radius = style === 'caster' ? 0.14 : style === 'sphere' ? 0.18 : 0.28
  const width = style === 'caster' ? 0.09 : 0.16

  const newWheel: CarWheelEntry = {
    id,
    name: `${style.charAt(0).toUpperCase() + style.slice(1)} Wheel #${count}`,
    file: '',
    style,
    radius,
    width,
    steerable: true,
    powered: true,
    maxSteerAngle: 35,
    spinSpeedMultiplier: 1.0,
    color: '#1e293b',
    rimColor: '#94a3b8',
    transform: createIdentityTransform([0, radius, 0], [1, 1, 1])
  }
  car.value.wheels.push(newWheel)
  selectObject('wheels', id)
}

const addWheelPair = (style: WheelVisualStyle = 'caster') => {
  const pairNum = Math.floor(car.value.wheels.length / 2) + 1
  const radius = style === 'caster' ? 0.16 : 0.26
  const width = style === 'caster' ? 0.1 : 0.16
  const zOffset = (pairNum - 1) * 0.65 - 0.5

  const leftId = makeId('wheel_L')
  const rightId = makeId('wheel_R')

  car.value.wheels.push(
    {
      id: leftId,
      name: `Left ${style} #${pairNum}`,
      file: '',
      style,
      radius,
      width,
      steerable: zOffset <= 0,
      powered: true,
      maxSteerAngle: 35,
      spinSpeedMultiplier: 1.0,
      color: '#1e293b',
      rimColor: '#94a3b8',
      transform: createIdentityTransform([-0.7, radius, zOffset], [1, 1, 1])
    },
    {
      id: rightId,
      name: `Right ${style} #${pairNum}`,
      file: '',
      style,
      radius,
      width,
      steerable: zOffset <= 0,
      powered: true,
      maxSteerAngle: 35,
      spinSpeedMultiplier: 1.0,
      color: '#1e293b',
      rimColor: '#94a3b8',
      transform: createIdentityTransform([0.7, radius, zOffset], [1, 1, 1])
    }
  )

  selectObject('wheels', leftId)
}

const addRadialWheelRing = (count = 5, ringRadius = 0.65) => {
  const wheelRadius = 0.12
  let lastId = ''
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2
    const wx = Math.round(Math.sin(angle) * ringRadius * 1000) / 1000
    const wz = Math.round(Math.cos(angle) * ringRadius * 1000) / 1000
    const id = makeId(`wheel_ring_${i + 1}`)
    lastId = id
    car.value.wheels.push({
      id,
      name: `Ring Caster #${i + 1}`,
      file: '',
      style: 'caster',
      radius: wheelRadius,
      width: 0.08,
      steerable: true,
      powered: true,
      maxSteerAngle: 40,
      spinSpeedMultiplier: 1.0,
      color: '#1e293b',
      rimColor: '#94a3b8',
      transform: createIdentityTransform([wx, wheelRadius, wz], [1, 1, 1])
    })
  }
  if (lastId) {
    selectObject('wheels', lastId)
  }
}

const applyWheelSizeToAll = () => {
  const w = selectedWheel.value
  if (!w) return
  for (const item of car.value.wheels) {
    item.radius = w.radius
    item.width = w.width
    item.style = w.style
  }
  showNotice(`Applied radius ${w.radius} & width ${w.width} to all ${car.value.wheels.length} wheels!`)
}

const mirrorSelectedAcrossX = () => {
  if (selectedModel.value) {
    const cloned: CarModelEntry = JSON.parse(JSON.stringify(selectedModel.value))
    cloned.id = makeId('model')
    cloned.name = `${selectedModel.value.name} (Mirrored)`
    cloned.transform.pos[0] = -cloned.transform.pos[0]
    car.value.models.push(cloned)
    selectObject('models', cloned.id)
  } else if (selectedWheel.value) {
    const cloned: CarWheelEntry = JSON.parse(JSON.stringify(selectedWheel.value))
    cloned.id = makeId('wheel')
    cloned.name = `${selectedWheel.value.name} (Mirrored)`
    cloned.transform.pos[0] = -cloned.transform.pos[0]
    car.value.wheels.push(cloned)
    selectObject('wheels', cloned.id)
  }
}

const duplicateSelected = () => {
  if (selectedModel.value) {
    const cloned: CarModelEntry = JSON.parse(JSON.stringify(selectedModel.value))
    cloned.id = makeId('model')
    cloned.name = `${selectedModel.value.name} (Copy)`
    cloned.transform.pos = [
      Math.round((cloned.transform.pos[0] + 0.25) * 1000) / 1000,
      cloned.transform.pos[1],
      Math.round((cloned.transform.pos[2] + 0.25) * 1000) / 1000
    ]
    car.value.models.push(cloned)
    selectObject('models', cloned.id)
  } else if (selectedWheel.value) {
    const cloned: CarWheelEntry = JSON.parse(JSON.stringify(selectedWheel.value))
    cloned.id = makeId('wheel')
    cloned.name = `${selectedWheel.value.name} (Copy)`
    cloned.transform.pos = [
      Math.round((cloned.transform.pos[0] + 0.25) * 1000) / 1000,
      cloned.transform.pos[1],
      Math.round((cloned.transform.pos[2] + 0.25) * 1000) / 1000
    ]
    car.value.wheels.push(cloned)
    selectObject('wheels', cloned.id)
  }
}

const deleteSelected = () => {
  if (selectedCategory.value === 'models' && selectedId.value) {
    const idx = car.value.models.findIndex(m => m.id === selectedId.value)
    if (idx !== -1) car.value.models.splice(idx, 1)
    selectedId.value = car.value.models[0]?.id ?? null
  } else if (selectedCategory.value === 'wheels' && selectedId.value) {
    const idx = car.value.wheels.findIndex(w => w.id === selectedId.value)
    if (idx !== -1) car.value.wheels.splice(idx, 1)
    selectedId.value = car.value.wheels[0]?.id ?? null
  }
}

// Preset templates
const loadPresetTemplate = (preset: 'chair' | 'shelf' | 'blank') => {
  if (preset === 'chair') {
    car.value = createDefaultOfficeChairCar()
  } else if (preset === 'shelf') {
    car.value = createRollingShelfCar()
  } else {
    car.value = createBlankCar()
  }
  selectObject('avatar', car.value.avatar.id)
  showNotice(`Loaded "${car.value.meta.name}" template`)
}

// Server Persistence & File Import/Export
const fetchCarsList = async () => {
  try {
    const res = await $fetch<{ cars: CarListSummary[] }>('/api/cars')
    savedCars.value = res.cars
  } catch {
    // Ignore error on initial fetch
  }
}

const saveCarToServer = async () => {
  isSaving.value = true
  try {
    const res = await $fetch<{ car: CarData }>('/api/cars', {
      method: 'POST',
      body: car.value
    })
    car.value.meta = res.car.meta
    await fetchCarsList()
    showNotice(`Saved "${car.value.meta.name}" to server!`)
  } catch {
    showNotice('Failed to save car to server.')
  } finally {
    isSaving.value = false
  }
}

const loadCarFromServer = async (id: string) => {
  try {
    const res = await $fetch<{ car: CarData }>(`/api/cars/${id}`)
    car.value = res.car
    selectObject('avatar', res.car.avatar?.id || 'avatar_slot')
    showLoadModal.value = false
    showNotice(`Loaded "${res.car.meta.name}"`)
  } catch {
    showNotice('Could not load the selected car.')
  }
}

const deleteCarFromServer = async (id: string) => {
  try {
    await $fetch(`/api/cars/${id}`, { method: 'DELETE' })
    await fetchCarsList()
    showNotice('Deleted car from server.')
  } catch {
    showNotice('Failed to delete car.')
  }
}

const exportCarJson = () => {
  const json = JSON.stringify(car.value, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${car.value.meta.id || 'car'}.json`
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
    const parsed = JSON.parse(text) as CarData
    if (!Array.isArray(parsed.models) || !Array.isArray(parsed.wheels) || !parsed.avatar) {
      throw new Error('Invalid car JSON schema')
    }
    car.value = parsed
    selectObject('avatar', parsed.avatar.id || 'avatar_slot')
    showNotice(`Imported "${parsed.meta?.name || file.name}"`)
  } catch {
    showNotice('Invalid car JSON file.')
  } finally {
    input.value = ''
  }
}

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

onMounted(async () => {
  window.addEventListener('keydown', handleEditorKeyDown)
  await fetchCarsList()
  try {
    const res = await $fetch<{ car: CarData }>('/api/cars/office-chair')
    if (res?.car) {
      car.value = res.car
      selectObject('avatar', res.car.avatar?.id || 'avatar_slot')
    }
  } catch {
    // Keep default office-chair template if server file is not yet saved
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleEditorKeyDown)
})

const formattedJson = computed(() => JSON.stringify(car.value, null, 2))
</script>

<template>
  <div class="flex h-[calc(100vh-4rem)] w-full flex-col overflow-hidden bg-default">
    <!-- Top Car Editor Toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-default bg-elevated/60 px-4 py-2.5">
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-armchair"
            class="size-5 text-primary"
          />
          <UInput
            v-model="car.meta.name"
            placeholder="Car / Chair / Shelf Name"
            size="sm"
            class="w-48 font-semibold"
          />
        </div>

        <!-- Starter Presets -->
        <div
          v-if="!isPlaytesting"
          class="flex items-center gap-1 border-l border-default pl-3"
        >
          <span class="mr-1 text-xs text-muted">Presets:</span>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            @click="loadPresetTemplate('chair')"
          >
            Office Chair (5 Wheels)
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            @click="loadPresetTemplate('shelf')"
          >
            Rolling Shelf (6 Wheels)
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            @click="loadPresetTemplate('blank')"
          >
            Blank 4-Wheeler
          </UButton>
        </div>

        <!-- Gizmo Controls -->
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
            :disabled="!selectedTransform"
            @click="focusSelectedObject"
          >
            Focus (F)
          </UButton>

          <UButton
            size="xs"
            :color="previewWheelSpin ? 'warning' : 'neutral'"
            :variant="previewWheelSpin ? 'soft' : 'ghost'"
            icon="i-lucide-refresh-cw"
            @click="previewWheelSpin = !previewWheelSpin"
          >
            Spin Wheels
          </UButton>
        </div>
      </div>

      <!-- Right Actions: Save, Load, Import/Export, Playtest -->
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
          icon="i-lucide-folder-open"
          @click="fetchCarsList(); showLoadModal = true"
        >
          Load
        </UButton>

        <UButton
          size="xs"
          color="primary"
          variant="soft"
          icon="i-lucide-save"
          :loading="isSaving"
          @click="saveCarToServer"
        >
          Save
        </UButton>

        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          @click="exportCarJson"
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
          {{ isPlaytesting ? 'Back to Garage' : 'Test Drive Car' }}
        </UButton>
      </div>
    </div>

    <!-- Main Workspace -->
    <div class="relative flex flex-1 overflow-hidden">
      <!-- Left Sidebar: Parts, Avatar, Wheels & Stats -->
      <div
        v-if="!isPlaytesting"
        class="flex w-76 shrink-0 flex-col border-r border-default bg-default"
      >
        <!-- Layer Visibility Bar -->
        <div class="border-b border-default p-3">
          <p class="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">
            Visible Layers
          </p>
          <div class="flex flex-wrap gap-1.5">
            <UButton
              size="xs"
              :color="visibility.models ? 'primary' : 'neutral'"
              :variant="visibility.models ? 'soft' : 'ghost'"
              @click="visibility.models = !visibility.models"
            >
              Models ({{ car.models.length }})
            </UButton>
            <UButton
              size="xs"
              :color="visibility.avatar ? 'warning' : 'neutral'"
              :variant="visibility.avatar ? 'soft' : 'ghost'"
              @click="visibility.avatar = !visibility.avatar"
            >
              Avatar
            </UButton>
            <UButton
              size="xs"
              :color="visibility.wheels ? 'info' : 'neutral'"
              :variant="visibility.wheels ? 'soft' : 'ghost'"
              @click="visibility.wheels = !visibility.wheels"
            >
              Wheels ({{ car.wheels.length }})
            </UButton>
            <UButton
              size="xs"
              :color="visibility.collider ? 'success' : 'neutral'"
              :variant="visibility.collider ? 'soft' : 'ghost'"
              @click="visibility.collider = !visibility.collider"
            >
              Collider Box
            </UButton>
          </div>
        </div>

        <!-- Category Tabs -->
        <div class="grid grid-cols-4 border-b border-default bg-elevated/40 text-center text-xs font-medium">
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'models' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'models'"
          >
            Models ({{ car.models.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'avatar' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="selectObject('avatar', car.avatar.id)"
          >
            Avatar
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'wheels' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'wheels'"
          >
            Wheels ({{ car.wheels.length }})
          </button>
          <button
            type="button"
            class="py-2 transition-colors"
            :class="activeTab === 'stats' ? 'border-b-2 border-primary text-primary' : 'text-muted hover:text-default'"
            @click="activeTab = 'stats'"
          >
            Stats
          </button>
        </div>

        <!-- Quick Add Buttons for Active Tab -->
        <div class="border-b border-default bg-elevated/20 p-3">
          <div
            v-if="activeTab === 'models'"
            class="flex flex-wrap gap-1.5"
          >
            <UButton
              size="xs"
              icon="i-lucide-box"
              @click="addModelPart('box')"
            >
              + Box
            </UButton>
            <UButton
              size="xs"
              icon="i-lucide-cylinder"
              @click="addModelPart('cylinder')"
            >
              + Cylinder
            </UButton>
            <UButton
              size="xs"
              icon="i-lucide-circle"
              @click="addModelPart('sphere')"
            >
              + Sphere
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-box"
              @click="addModelPart('glb')"
            >
              + GLB File
            </UButton>
          </div>

          <div
            v-else-if="activeTab === 'avatar'"
            class="space-y-1.5"
          >
            <UButton
              size="xs"
              color="warning"
              variant="soft"
              block
              icon="i-lucide-user"
              @click="selectObject('avatar', car.avatar.id)"
            >
              Select Player Avatar Spot
            </UButton>
          </div>

          <div
            v-else-if="activeTab === 'wheels'"
            class="space-y-1.5"
          >
            <div class="flex flex-wrap gap-1.5">
              <UButton
                size="xs"
                color="info"
                variant="soft"
                @click="addSingleWheel('caster')"
              >
                + Caster
              </UButton>
              <UButton
                size="xs"
                color="primary"
                variant="soft"
                @click="addSingleWheel('standard')"
              >
                + Wheel
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="soft"
                @click="addSingleWheel('sphere')"
              >
                + Sphere Wheel
              </UButton>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                @click="addWheelPair('caster')"
              >
                + Caster Pair (L/R)
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                @click="addRadialWheelRing(5, 0.65)"
              >
                + 5-Wheel Star Ring
              </UButton>
            </div>
          </div>

          <div
            v-else-if="activeTab === 'stats'"
            class="text-xs text-muted"
          >
            Configure vehicle speed, handling, and physics bounding box in the right panel.
          </div>
        </div>

        <!-- Hierarchy List -->
        <div class="flex-1 space-y-1 overflow-y-auto p-2">
          <template v-if="activeTab === 'models'">
            <button
              v-for="m in car.models"
              :key="m.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedCategory === 'models' && selectedId === m.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('models', m.id)"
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

          <template v-else-if="activeTab === 'avatar'">
            <button
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2.5 text-left text-xs transition-colors"
              :class="selectedCategory === 'avatar' ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('avatar', car.avatar.id)"
            >
              <span class="flex items-center gap-2 truncate">
                <UIcon
                  name="i-lucide-user"
                  class="size-4 text-warning"
                />
                {{ car.avatar.name }}
              </span>
              <UBadge
                size="xs"
                color="warning"
                variant="subtle"
              >
                TestAvatar.glb
              </UBadge>
            </button>
          </template>

          <template v-else-if="activeTab === 'wheels'">
            <button
              v-for="w in car.wheels"
              :key="w.id"
              type="button"
              class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors"
              :class="selectedCategory === 'wheels' && selectedId === w.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-elevated'"
              @click="selectObject('wheels', w.id)"
            >
              <span class="truncate">{{ w.name }}</span>
              <div class="flex items-center gap-1">
                <span class="font-mono text-[10px] text-muted">r={{ w.radius }}</span>
                <UBadge
                  size="xs"
                  variant="subtle"
                  :color="w.style === 'caster' ? 'info' : 'neutral'"
                >
                  {{ w.file ? 'GLB' : w.style }}
                </UBadge>
              </div>
            </button>
          </template>
        </div>
      </div>

      <!-- Center 3D Viewport -->
      <div class="relative flex-1 bg-slate-950">
        <!-- Playtest HUD Overlay -->
        <div
          v-if="isPlaytesting"
          class="pointer-events-none absolute inset-x-0 top-4 z-30 flex flex-col items-center gap-2 px-4"
        >
          <div class="pointer-events-auto flex items-center gap-5 rounded-xl border border-default bg-default/90 px-5 py-2.5 shadow-lg backdrop-blur-sm">
            <div>
              <p class="text-[10px] tracking-wider text-muted uppercase">
                Vehicle
              </p>
              <p class="text-sm font-bold">
                {{ car.meta.name }} ({{ car.wheels.length }} wheels)
              </p>
            </div>
            <div class="border-l border-default pl-4">
              <p class="text-[10px] tracking-wider text-muted uppercase">
                Speed
              </p>
              <p class="text-lg font-bold">
                {{ playtestSpeedKmh }} km/h
              </p>
            </div>
            <div class="border-l border-default pl-4 text-xs text-muted">
              Drive with <span class="font-semibold text-default">WASD / Arrow Keys</span>
            </div>
          </div>
        </div>

        <ClientOnly
          fallback-tag="div"
          fallback="Loading 3D Car Garage..."
        >
          <TresCanvas
            v-if="isPlaytesting"
            key="car-playtest-canvas"
            shadows
          >
            <Suspense>
              <CarEditorCarPlaytest
                :car="car"
                @speed-update="playtestSpeedKmh = $event"
              />
            </Suspense>
          </TresCanvas>

          <TresCanvas
            v-else
            key="car-editor-canvas"
            shadows
          >
            <Suspense>
              <CarEditorCarEditorCanvas
                ref="carCanvasRef"
                :car="car"
                :selected-category="selectedCategory"
                :selected-id="selectedId"
                :transform-mode="transformMode"
                :transform-space="transformSpace"
                :snap-enabled="snapEnabled"
                :preview-wheel-spin="previewWheelSpin"
                :visibility="visibility"
                @select="selectObject"
                @transform-updated="syncEulerFromSelected"
              />
            </Suspense>
          </TresCanvas>
        </ClientOnly>
      </div>

      <!-- Right Sidebar: Inspector Panel -->
      <div
        v-if="!isPlaytesting"
        class="w-84 shrink-0 overflow-y-auto border-l border-default bg-default p-4"
      >
        <!-- Vehicle Physics & Stats Panel -->
        <div
          v-if="activeTab === 'stats'"
          class="space-y-4"
        >
          <div class="border-b border-default pb-2">
            <p class="text-xs font-semibold tracking-wider text-muted uppercase">
              Vehicle Physics &amp; Stats
            </p>
          </div>

          <UFormField label="Max Speed">
            <UInput
              v-model.number="car.meta.stats.maxSpeed"
              type="number"
              step="1"
              size="xs"
            />
          </UFormField>

          <UFormField label="Acceleration">
            <UInput
              v-model.number="car.meta.stats.acceleration"
              type="number"
              step="2"
              size="xs"
            />
          </UFormField>

          <UFormField label="Turn Speed (Handling)">
            <UInput
              v-model.number="car.meta.stats.turnSpeed"
              type="number"
              step="0.2"
              size="xs"
            />
          </UFormField>

          <UFormField label="Mass">
            <UInput
              v-model.number="car.meta.stats.mass"
              type="number"
              step="0.1"
              size="xs"
            />
          </UFormField>

          <div class="space-y-2 rounded-lg border border-default p-3">
            <div class="flex items-center justify-between">
              <p class="text-xs font-semibold">
                Physics Collider Box
              </p>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                @click="visibility.collider = !visibility.collider"
              >
                {{ visibility.collider ? 'Hide Box' : 'Show Box' }}
              </UButton>
            </div>

            <div>
              <span class="text-xs text-muted">Size [width, height, length]</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="car.meta.collider.size[0]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
                <UInput
                  v-model.number="car.meta.collider.size[1]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
                <UInput
                  v-model.number="car.meta.collider.size[2]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
              </div>
            </div>

            <div>
              <span class="text-xs text-muted">Center Offset [x, y, z]</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="car.meta.collider.offset[0]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
                <UInput
                  v-model.number="car.meta.collider.offset[1]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
                <UInput
                  v-model.number="car.meta.collider.offset[2]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
              </div>
            </div>
          </div>
        </div>

        <div
          v-else-if="!selectedTransform"
          class="flex h-full flex-col items-center justify-center text-center text-sm text-muted"
        >
          <UIcon
            name="i-lucide-mouse-pointer-click"
            class="mb-2 size-8"
          />
          <p>Select a model part, the player avatar spot, or any wheel in the 3D view to edit it.</p>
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
                {{ selectedId }}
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
                v-if="selectedCategory === 'models' || selectedCategory === 'wheels'"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-flip-horizontal"
                title="Mirror across X axis"
                @click="mirrorSelectedAcrossX"
              />
              <UButton
                v-if="selectedCategory === 'models' || selectedCategory === 'wheels'"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-copy"
                title="Duplicate"
                @click="duplicateSelected"
              />
              <UButton
                v-if="selectedCategory === 'models' || selectedCategory === 'wheels'"
                size="xs"
                color="error"
                variant="soft"
                icon="i-lucide-trash-2"
                title="Delete"
                @click="deleteSelected"
              />
            </div>
          </div>

          <!-- Transform Editor (pos, rot, scale) -->
          <div class="space-y-3 rounded-lg border border-default p-3">
            <p class="text-xs font-semibold">
              Transform (pos, rot, scale)
            </p>

            <div>
              <span class="text-xs text-muted">Position [x, y, z]</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="selectedTransform.pos[0]"
                  type="number"
                  step="0.05"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedTransform.pos[1]"
                  type="number"
                  step="0.05"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedTransform.pos[2]"
                  type="number"
                  step="0.05"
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
                quat: [{{ selectedTransform.rot.map(n => Number(n).toFixed(2)).join(', ') }}]
              </p>
            </div>

            <div>
              <span class="text-xs text-muted">Scale [x, y, z]</span>
              <div class="mt-1 grid grid-cols-3 gap-1.5">
                <UInput
                  v-model.number="selectedTransform.scale[0]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedTransform.scale[1]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
                <UInput
                  v-model.number="selectedTransform.scale[2]"
                  type="number"
                  step="0.1"
                  size="xs"
                />
              </div>
            </div>
          </div>

          <!-- Category-specific: MODEL PART -->
          <div
            v-if="selectedModel"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Model Part Settings
            </p>

            <UFormField label="Part Name">
              <UInput
                v-model="selectedModel.name"
                size="xs"
                class="w-full"
              />
            </UFormField>

            <UFormField label="File Link (.glb / .gltf)">
              <UInput
                v-model="selectedModel.file"
                placeholder="/models/chair.glb (empty for primitive)"
                size="xs"
                class="w-full"
              />
            </UFormField>

            <UFormField label="Primitive Shape">
              <select
                v-model="selectedModel.primitive"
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
                  v-model="selectedModel.color"
                  type="color"
                  class="h-7 w-10 cursor-pointer rounded border border-default"
                >
                <UInput
                  v-model="selectedModel.color"
                  size="xs"
                  class="flex-1"
                />
              </div>
            </UFormField>
          </div>

          <!-- Category-specific: PLAYER AVATAR SPOT -->
          <div
            v-if="selectedAvatar"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Player Avatar Spot
            </p>

            <UFormField label="Avatar Model File (.glb)">
              <div class="flex gap-1.5">
                <UInput
                  v-model="selectedAvatar.file"
                  placeholder="/models/TestAvatar.glb"
                  size="xs"
                  class="flex-1"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  @click="selectedAvatar.file = '/models/TestAvatar.glb'"
                >
                  TestAvatar
                </UButton>
              </div>
            </UFormField>

            <label class="flex items-center gap-2 text-xs">
              <input
                v-model="selectedAvatar.showPreview"
                type="checkbox"
              >
              <span>Show Avatar Preview Model</span>
            </label>
          </div>

          <!-- Category-specific: WHEEL (Unlimited Count & Unlimited Size) -->
          <div
            v-if="selectedWheel"
            class="space-y-3 rounded-lg border border-default p-3"
          >
            <p class="text-xs font-semibold">
              Wheel Settings (Unlimited Size &amp; Count)
            </p>

            <UFormField label="Wheel Name">
              <UInput
                v-model="selectedWheel.name"
                size="xs"
                class="w-full"
              />
            </UFormField>

            <UFormField label="Wheel Visual Style">
              <select
                v-model="selectedWheel.style"
                class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-xs"
              >
                <option value="caster">
                  Caster Wheel (Office Chair / Shelf Swivel)
                </option>
                <option value="standard">
                  Standard Tire &amp; Rim
                </option>
                <option value="roller">
                  Roller Cylinder
                </option>
                <option value="sphere">
                  Ball / Sphere Caster
                </option>
              </select>
            </UFormField>

            <UFormField label="Custom Wheel Mesh (.glb, optional)">
              <UInput
                v-model="selectedWheel.file"
                placeholder="/models/wheel.glb (leave empty for procedural)"
                size="xs"
                class="w-full"
              />
            </UFormField>

            <div class="grid grid-cols-2 gap-2">
              <UFormField label="Wheel Radius (no limit)">
                <UInput
                  v-model.number="selectedWheel.radius"
                  type="number"
                  step="0.02"
                  min="0.01"
                  size="xs"
                />
              </UFormField>

              <UFormField label="Wheel Width (no limit)">
                <UInput
                  v-model.number="selectedWheel.width"
                  type="number"
                  step="0.02"
                  min="0.01"
                  size="xs"
                />
              </UFormField>
            </div>

            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              block
              icon="i-lucide-scaling"
              @click="applyWheelSizeToAll"
            >
              Apply Size &amp; Style to All {{ car.wheels.length }} Wheels
            </UButton>

            <div class="flex flex-col gap-2 pt-1 text-xs">
              <label class="flex items-center gap-2">
                <input
                  v-model="selectedWheel.steerable"
                  type="checkbox"
                >
                <span>Steerable / Swivels on Turn</span>
              </label>

              <label class="flex items-center gap-2">
                <input
                  v-model="selectedWheel.powered"
                  type="checkbox"
                >
                <span>Powered / Spins with Speed</span>
              </label>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <UFormField label="Max Steer (deg)">
                <UInput
                  v-model.number="selectedWheel.maxSteerAngle"
                  type="number"
                  step="5"
                  size="xs"
                />
              </UFormField>
              <UFormField label="Spin Multiplier">
                <UInput
                  v-model.number="selectedWheel.spinSpeedMultiplier"
                  type="number"
                  step="0.1"
                  size="xs"
                />
              </UFormField>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <UFormField label="Tire Color">
                <div class="flex items-center gap-1.5">
                  <input
                    v-model="selectedWheel.color"
                    type="color"
                    class="h-7 w-8 cursor-pointer rounded border border-default"
                  >
                  <UInput
                    v-model="selectedWheel.color"
                    size="xs"
                    class="flex-1"
                  />
                </div>
              </UFormField>

              <UFormField label="Rim / Mount Color">
                <div class="flex items-center gap-1.5">
                  <input
                    v-model="selectedWheel.rimColor"
                    type="color"
                    class="h-7 w-8 cursor-pointer rounded border border-default"
                  >
                  <UInput
                    v-model="selectedWheel.rimColor"
                    size="xs"
                    class="flex-1"
                  />
                </div>
              </UFormField>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Load Saved Car Modal -->
    <div
      v-if="showLoadModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <UCard class="w-full max-w-lg">
        <template #header>
          <div class="flex items-center justify-between">
            <h3 class="font-bold">
              Load Car from Server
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
            v-for="item in savedCars"
            :key="item.id"
            class="flex items-center justify-between rounded-lg border border-default p-3"
          >
            <div>
              <p class="font-semibold">
                {{ item.name }}
              </p>
              <p class="text-xs text-muted">
                {{ item.counts.models }} models • {{ item.counts.wheels }} wheels • {{ item.archetype }}
              </p>
            </div>
            <div class="flex items-center gap-1.5">
              <UButton
                size="xs"
                color="primary"
                @click="loadCarFromServer(item.id)"
              >
                Load
              </UButton>
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                @click="deleteCarFromServer(item.id)"
              />
            </div>
          </div>
        </div>
      </UCard>
    </div>

    <!-- Raw JSON Viewer Modal -->
    <div
      v-if="showJsonModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <UCard class="w-full max-w-3xl">
        <template #header>
          <div class="flex items-center justify-between">
            <h3 class="font-bold">
              Car JSON Format
            </h3>
            <div class="flex items-center gap-2">
              <UButton
                size="xs"
                color="primary"
                variant="soft"
                icon="i-lucide-download"
                @click="exportCarJson"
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
