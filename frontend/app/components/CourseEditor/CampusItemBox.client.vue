<script setup lang="ts">
import { shallowRef, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import CourseEditorGltfModel from './GltfModel.client.vue'

/**
 * Stylized Super Marius Kart / Campus Chaos Mystery Item Box.
 * Uses a prismatic iridescent "?" cube, counter-rotating neon wireframe cage,
 * glowing core, and pulsing ground hologram ring.
 *
 * Future-ready: pass `modelUrl` later to swap in a custom GLTF/GLB item box mesh.
 */
const props = withDefaults(
  defineProps<{
    position: [number, number, number]
    scale?: [number, number, number]
    phaseOffset?: number
    /** Optional custom GLTF model path (falls back to procedural Campus Mystery Cube). */
    modelUrl?: string | null
  }>(),
  {
    scale: () => [1, 1, 1],
    phaseOffset: 0,
    modelUrl: null
  }
)

const rootRef = shallowRef<THREE.Group | null>(null)
const innerCubeRef = shallowRef<THREE.Mesh | null>(null)
const cageRef = shallowRef<THREE.LineSegments | null>(null)
const coreRef = shallowRef<THREE.Mesh | null>(null)
const ringRef = shallowRef<THREE.Mesh | null>(null)

// Module-level shared canvas texture + edge geometry so many boxes cost almost zero GPU memory
let sharedQuestionTex: THREE.CanvasTexture | null = null
let sharedEdgesGeo: THREE.EdgesGeometry | null = null

function getQuestionTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  if (sharedQuestionTex) return sharedQuestionTex

  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Vibrant arcade diagonal gradient backdrop
  const grad = ctx.createLinearGradient(0, 0, 256, 256)
  grad.addColorStop(0, '#ffd60a')
  grad.addColorStop(0.5, '#ff2e63')
  grad.addColorStop(1, '#00e5ff')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  // Inner dark glass panel with crisp neon frame
  ctx.fillStyle = 'rgba(11, 14, 31, 0.56)'
  ctx.fillRect(18, 18, 220, 220)

  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 10
  ctx.strokeRect(18, 18, 220, 220)

  // Corner tech bolts
  ctx.fillStyle = '#ffd60a'
  for (const [cx, cy] of [[34, 34], [222, 34], [34, 222], [222, 222]]) {
    ctx.beginPath()
    ctx.arc(cx!, cy!, 7, 0, Math.PI * 2)
    ctx.fill()
  }

  // Bold Arcade "?" emblem with hard drop shadow
  ctx.font = '900 italic 176px Impact, "Arial Black", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#04060f'
  ctx.fillText('?', 136, 142)
  ctx.fillStyle = '#ffffff'
  ctx.fillText('?', 126, 132)
  ctx.strokeStyle = '#ffd60a'
  ctx.lineWidth = 4
  ctx.strokeText('?', 126, 132)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  sharedQuestionTex = tex
  return tex
}

function getSharedEdgesGeo(): THREE.EdgesGeometry {
  if (!sharedEdgesGeo) {
    const box = new THREE.BoxGeometry(1.22, 1.22, 1.22)
    sharedEdgesGeo = new THREE.EdgesGeometry(box)
    box.dispose()
  }
  return sharedEdgesGeo
}

let cubeMat: THREE.MeshStandardMaterial | null = null
let cageMat: THREE.LineBasicMaterial | null = null
let ringMat: THREE.MeshBasicMaterial | null = null
let clock = props.phaseOffset

onMounted(() => {
  const cube = innerCubeRef.value
  if (cube && !props.modelUrl) {
    const tex = getQuestionTexture()
    cubeMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color('#ffd60a'),
      emissiveIntensity: 0.42,
      roughness: 0.18,
      metalness: 0.25,
      transparent: true,
      opacity: 0.92
    })
    cube.material = cubeMat
  }

  const cage = cageRef.value
  if (cage && !props.modelUrl) {
    cage.geometry = getSharedEdgesGeo()
    cageMat = new THREE.LineBasicMaterial({
      color: '#00e5ff',
      transparent: true,
      opacity: 0.95
    })
    cage.material = cageMat
  }

  const ring = ringRef.value
  if (ring) {
    ringMat = new THREE.MeshBasicMaterial({
      color: '#ffd60a',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
    ring.material = ringMat
  }
})

onUnmounted(() => {
  cubeMat?.dispose()
  cageMat?.dispose()
  ringMat?.dispose()
  cubeMat = null
  cageMat = null
  ringMat = null
})

const shimmerColor = new THREE.Color()
const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  clock += dt

  const root = rootRef.value
  if (root) {
    root.position.y = props.position[1] + Math.sin(clock * 2.9) * 0.24
  }

  const cube = innerCubeRef.value
  if (cube) {
    cube.rotation.y = clock * 1.55
    cube.rotation.x = Math.sin(clock * 1.3) * 0.48
    cube.rotation.z = Math.cos(clock * 1.1) * 0.35
  }

  const cage = cageRef.value
  if (cage) {
    cage.rotation.y = -clock * 1.9
    cage.rotation.x = clock * 1.15
  }

  const core = coreRef.value
  if (core) {
    core.rotation.y = clock * 3.4
    core.rotation.z = clock * 2.2
    const corePulse = 0.85 + Math.sin(clock * 5.2) * 0.16
    core.scale.setScalar(corePulse)
  }

  if (cubeMat) {
    // Iridescent Mario-Kart rainbow emissive hue cycle
    const hue = (clock * 0.22) % 1
    shimmerColor.setHSL(hue, 0.92, 0.56)
    cubeMat.emissive.copy(shimmerColor)
  }
  if (cageMat) {
    const hue = (clock * 0.22 + 0.45) % 1
    cageMat.color.setHSL(hue, 1, 0.62)
  }

  const ring = ringRef.value
  if (ring && ringMat) {
    const pulse = 0.9 + Math.sin(clock * 4.2) * 0.16
    ring.scale.set(pulse, pulse, 1)
    ringMat.opacity = 0.52 + Math.sin(clock * 4.2) * 0.22
  }
})
</script>

<template>
  <TresGroup
    ref="rootRef"
    :position="position"
    :scale="scale"
  >
    <!-- Future-ready custom GLTF model override -->
    <CourseEditorGltfModel
      v-if="modelUrl && modelUrl.trim().length > 0"
      :src="modelUrl"
      fallback-color="#ffd60a"
    />

    <!-- Procedural Prismatic Campus Mystery Cube -->
    <template v-else>
      <!-- Outer Rotating Neon Wireframe Frame -->
      <TresLineSegments ref="cageRef" />

      <!-- Main Translucent "?" Mystery Cube -->
      <TresMesh
        ref="innerCubeRef"
        cast-shadow
      >
        <TresBoxGeometry :args="[0.96, 0.96, 0.96]" />
        <TresMeshStandardMaterial color="#ffd60a" />
      </TresMesh>

      <!-- Glowing Spinning Octahedron Energy Core -->
      <TresMesh ref="coreRef">
        <TresOctahedronGeometry :args="[0.32, 0]" />
        <TresMeshBasicMaterial
          color="#ffffff"
          transparent
          :opacity="0.9"
        />
      </TresMesh>
    </template>

    <!-- Ground Hovering Hologram Ring -->
    <TresMesh
      ref="ringRef"
      :position="[0, -0.78, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[0.58, 0.86, 24]" />
      <TresMeshBasicMaterial color="#ffd60a" />
    </TresMesh>
  </TresGroup>
</template>
