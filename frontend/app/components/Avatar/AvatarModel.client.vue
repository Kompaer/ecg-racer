<script setup lang="ts">
import { shallowRef, watch, onUnmounted } from 'vue'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadGltf, loadGltfTexture } from '~/utils/gltfCache'
import {
  AVATAR_MODEL_URL,
  AVATAR_MATERIALS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'

/**
 * Customisable player avatar: clones the avatar glTF with its own materials,
 * tints the suit materials and swaps the face texture.
 */
const props = defineProps<{
  avatar: AvatarSelection
  src?: string
  bigHead?: boolean
}>()

const containerRef = shallowRef<THREE.Group | null>(null)
const isLoaded = shallowRef(false)

let currentScene: THREE.Object3D | null = null
let headBones: THREE.Object3D[] = []
let ownedMaterials: THREE.Material[] = []
let materialsByName = new Map<string, THREE.MeshStandardMaterial[]>()
let loadToken = 0
let faceToken = 0

const BIG_HEAD_SCALE = 2.45

const applyHeadScale = () => {
  const s = props.bigHead ? BIG_HEAD_SCALE : 1
  for (const bone of headBones) {
    bone.scale.set(s, s, s)
  }
}

const disposeCurrent = () => {
  if (currentScene && containerRef.value) {
    containerRef.value.remove(currentScene)
  }
  for (const mat of ownedMaterials) mat.dispose()
  ownedMaterials = []
  headBones = []
  materialsByName = new Map()
  currentScene = null
  isLoaded.value = false
}

const applySuitColors = () => {
  const combo = getSuitCombo(props.avatar.suitComboId)
  for (const mat of materialsByName.get(AVATAR_MATERIALS.suit1) ?? []) {
    mat.color.set(combo.suit1)
  }
  for (const mat of materialsByName.get(AVATAR_MATERIALS.suit2) ?? []) {
    mat.color.set(combo.suit2)
  }
}

const applyFace = async () => {
  const faceMats = materialsByName.get(AVATAR_MATERIALS.face) ?? []
  if (faceMats.length === 0) return
  const token = ++faceToken
  const face = getAvatarFace(props.avatar.faceId)
  try {
    const tex = await loadGltfTexture(face.texture)
    if (token !== faceToken) return
    for (const faceMat of faceMats) {
      const previous = faceMat.map
      if (previous) {
        tex.wrapS = previous.wrapS
        tex.wrapT = previous.wrapT
      }
      faceMat.map = tex
      faceMat.needsUpdate = true
    }
  } catch (error) {
    console.warn(`Could not load face texture "${face.texture}"`, error)
  }
}

const load = async (url: string) => {
  const token = ++loadToken
  try {
    const gltf = await loadGltf(url)
    if (token !== loadToken || !containerRef.value) return
    disposeCurrent()

    const cloned = cloneSkinned(gltf.scene)
    const cloneMap = new Map<THREE.Material, THREE.Material>()

    cloned.traverse((child) => {
      if (/(^|:)head$/i.test(child.name)) {
        headBones.push(child)
      }
      if (!(child instanceof THREE.Mesh)) return
      child.castShadow = true
      child.receiveShadow = true
      // Skinned bounds are computed in bind pose; avoid the avatar popping out of view
      child.frustumCulled = false

      const swap = (mat: THREE.Material) => {
        let copy = cloneMap.get(mat)
        if (!copy) {
          copy = mat.clone()
          cloneMap.set(mat, copy)
          ownedMaterials.push(copy)
          if (copy instanceof THREE.MeshStandardMaterial && copy.name) {
            const list = materialsByName.get(copy.name) ?? []
            list.push(copy)
            materialsByName.set(copy.name, list)
          }
        }
        return copy
      }

      child.material = Array.isArray(child.material)
        ? child.material.map(swap)
        : swap(child.material)
    })

    currentScene = cloned
    containerRef.value.add(cloned)
    isLoaded.value = true
    applySuitColors()
    applyHeadScale()
    await applyFace()
  } catch (error) {
    if (token === loadToken) {
      console.error('Error loading avatar model:', error)
    }
  }
}

watch(
  [() => props.src || AVATAR_MODEL_URL, containerRef],
  ([src, group]) => {
    if (group && src) load(src)
  },
  { immediate: true }
)

watch(() => props.avatar.suitComboId, applySuitColors)
watch(() => props.bigHead, applyHeadScale)
watch(() => props.avatar.faceId, () => {
  applyFace()
})

onUnmounted(() => {
  loadToken++
  faceToken++
  disposeCurrent()
})
</script>

<template>
  <TresGroup ref="containerRef">
    <!-- Simple placeholder while the avatar loads -->
    <TresMesh
      v-if="!isLoaded"
      :position="[0, 0.45, 0]"
    >
      <TresCapsuleGeometry :args="[0.18, 0.5, 4, 8]" />
      <TresMeshStandardMaterial
        :color="getSuitCombo(avatar.suitComboId).suit1"
        transparent
        :opacity="0.6"
      />
    </TresMesh>
  </TresGroup>
</template>
