<script setup lang="ts">
import { shallowRef, watch, onUnmounted } from 'vue'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadGltf } from '~/utils/gltfCache'

const props = defineProps<{
  src: string
  fallbackColor?: string
  wireframe?: boolean
}>()

const containerRef = shallowRef<THREE.Group | null>(null)
const hasLoadedModel = shallowRef(false)
const loadFailed = shallowRef(false)

let currentScene: THREE.Object3D | null = null
let loadToken = 0

const clearCurrentScene = () => {
  if (currentScene && containerRef.value) {
    containerRef.value.remove(currentScene)
  }
  currentScene = null
  hasLoadedModel.value = false
}

const loadModel = (url: string) => {
  clearCurrentScene()
  loadFailed.value = false

  const trimmed = url.trim()
  if (!trimmed) return

  const token = ++loadToken
  loadGltf(trimmed).then(
    (gltf) => {
      if (!containerRef.value || token !== loadToken) return
      clearCurrentScene()

      // SkeletonUtils.clone keeps skinned meshes (e.g. avatars) bound to their own cloned bones
      const cloned = cloneSkinned(gltf.scene)
      cloned.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = !props.wireframe
          child.receiveShadow = !props.wireframe
          if (props.wireframe && child.material) {
            child.material = new THREE.MeshBasicMaterial({
              color: props.fallbackColor || '#22c55e',
              wireframe: true,
              transparent: true,
              opacity: 0.65
            })
          }
        }
      })

      currentScene = cloned
      containerRef.value.add(cloned)
      hasLoadedModel.value = true
    },
    (error) => {
      if (token !== loadToken) return
      console.error('Error loading GLTF model:', error)
      loadFailed.value = true
      hasLoadedModel.value = false
    }
  )
}

watch(
  [() => props.src, containerRef],
  ([src, group]) => {
    if (group && src) {
      loadModel(src)
    } else {
      clearCurrentScene()
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  clearCurrentScene()
})
</script>

<template>
  <TresGroup ref="containerRef">
    <!-- Fallback placeholder when file is empty, loading, or not found -->
    <TresMesh
      v-if="!hasLoadedModel"
      cast-shadow
      receive-shadow
    >
      <TresBoxGeometry :args="[1, 1, 1]" />
      <TresMeshStandardMaterial
        :color="loadFailed ? '#ef4444' : fallbackColor || '#94a3b8'"
        :wireframe="wireframe"
        :transparent="wireframe"
        :opacity="wireframe ? 0.6 : 1"
      />
    </TresMesh>
  </TresGroup>
</template>
