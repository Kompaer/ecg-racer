<script setup lang="ts">
import { shallowRef, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import type { TrackHazardEntry } from '~/types/items'

/**
 * 3D German Yellow Fanta PET Bottle track hazard (banana peel equivalent!).
 * Features authentic bright citrus-yellow German Fanta liquid, blue/yellow FANTA pop-art label,
 * yellow screw cap, playful bob/wobble, and a fizzy yellow puddle ring underneath.
 */
const props = defineProps<{
  hazard: TrackHazardEntry
}>()

const bottleRef = shallowRef<THREE.Group | null>(null)
const labelMeshRef = shallowRef<THREE.Mesh | null>(null)
const puddleRef = shallowRef<THREE.Mesh | null>(null)

let sharedFantaLabelTex: THREE.CanvasTexture | null = null

function getFantaLabelTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  if (sharedFantaLabelTex) return sharedFantaLabelTex

  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 192
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Authentic German Fanta yellow & royal blue wrapper band
  ctx.fillStyle = '#facc15'
  ctx.fillRect(0, 0, 512, 192)

  // Deep royal blue splash stripe
  ctx.fillStyle = '#0052cc'
  ctx.fillRect(0, 26, 512, 140)

  // Bright citrus yellow-gold sunburst circles behind text
  ctx.fillStyle = '#fde047'
  ctx.beginPath()
  ctx.arc(136, 96, 62, 0, Math.PI * 2)
  ctx.arc(392, 96, 62, 0, Math.PI * 2)
  ctx.fill()

  // Crisp green citrus leaf accent
  ctx.fillStyle = '#22c55e'
  ctx.beginPath()
  ctx.ellipse(172, 46, 22, 10, -0.5, 0, Math.PI * 2)
  ctx.ellipse(428, 46, 22, 10, -0.5, 0, Math.PI * 2)
  ctx.fill()

  // Bold "FANTA" lettering repeated twice around the cylindrical bottle
  ctx.font = '900 italic 66px Impact, "Arial Black", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const cx of [136, 392]) {
    ctx.fillStyle = '#041236'
    ctx.fillText('FANTA', cx + 5, 102)
    ctx.fillStyle = '#ffffff'
    ctx.fillText('FANTA', cx, 96)
    ctx.strokeStyle = '#003899'
    ctx.lineWidth = 4
    ctx.strokeText('FANTA', cx, 96)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.anisotropy = 4
  sharedFantaLabelTex = tex
  return tex
}

let labelMat: THREE.MeshStandardMaterial | null = null
let puddleMat: THREE.MeshBasicMaterial | null = null
let clock = Math.random() * 10

onMounted(() => {
  const labelMesh = labelMeshRef.value
  if (labelMesh) {
    labelMat = new THREE.MeshStandardMaterial({
      map: getFantaLabelTexture(),
      roughness: 0.25,
      metalness: 0.05
    })
    labelMesh.material = labelMat
  }

  const puddle = puddleRef.value
  if (puddle) {
    puddleMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.68,
      depthWrite: false
    })
    puddle.material = puddleMat
  }
})

onUnmounted(() => {
  labelMat?.dispose()
  puddleMat?.dispose()
  labelMat = null
  puddleMat = null
})

const { onBeforeRender } = useLoop()
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  clock += dt

  const b = bottleRef.value
  if (b) {
    b.rotation.y = props.hazard.rotY + clock * 1.4
    b.rotation.z = Math.sin(clock * 4.5) * 0.14
    b.position.y = 0.08 + Math.abs(Math.sin(clock * 3.8)) * 0.16
  }

  const puddle = puddleRef.value
  if (puddle && puddleMat) {
    const s = 0.94 + Math.sin(clock * 5.2) * 0.12
    puddle.scale.set(s, s, 1)
    puddleMat.opacity = 0.54 + Math.sin(clock * 5.2) * 0.18
  }
})
</script>

<template>
  <TresGroup :position="hazard.pos">
    <!-- Fizzy German Yellow Fanta Puddle Warning Ring on Road -->
    <TresMesh
      ref="puddleRef"
      :position="[0, 0.08, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[0.45, 0.92, 24]" />
      <TresMeshBasicMaterial color="#fde047" />
    </TresMesh>

    <!-- Stylized Contoured 3D German Yellow Fanta Bottle -->
    <TresGroup
      ref="bottleRef"
      :scale="[1.25, 1.25, 1.25]"
    >
      <!-- Lower Bottle Base (authentic German citrus-yellow Fanta!) -->
      <TresMesh
        :position="[0, 0.24, 0]"
        cast-shadow
      >
        <TresCylinderGeometry :args="[0.28, 0.26, 0.44, 18]" />
        <TresMeshStandardMaterial
          color="#facc15"
          emissive="#eab308"
          :emissive-intensity="0.28"
          :roughness="0.16"
          :metalness="0.05"
        />
      </TresMesh>

      <!-- Iconic Fanta Pinched Waist + Blue/Yellow Label -->
      <TresMesh
        ref="labelMeshRef"
        :position="[0, 0.62, 0]"
        cast-shadow
      >
        <TresCylinderGeometry :args="[0.25, 0.27, 0.36, 20, 1, true]" />
        <TresMeshStandardMaterial color="#0052cc" />
      </TresMesh>

      <!-- Upper Bottle Bulb (Fizzy German Yellow Fanta) -->
      <TresMesh
        :position="[0, 0.92, 0]"
        cast-shadow
      >
        <TresCylinderGeometry :args="[0.27, 0.24, 0.28, 18]" />
        <TresMeshStandardMaterial
          color="#fde047"
          emissive="#eab308"
          :emissive-intensity="0.3"
          :roughness="0.15"
        />
      </TresMesh>

      <!-- Tapered Translucent PET Shoulder -->
      <TresMesh
        :position="[0, 1.18, 0]"
        cast-shadow
      >
        <TresCylinderGeometry :args="[0.11, 0.265, 0.26, 18]" />
        <TresMeshStandardMaterial
          color="#fef9c3"
          :roughness="0.12"
          transparent
          :opacity="0.74"
        />
      </TresMesh>

      <!-- Bottle Neck -->
      <TresMesh :position="[0, 1.35, 0]">
        <TresCylinderGeometry :args="[0.105, 0.11, 0.12, 16]" />
        <TresMeshStandardMaterial
          color="#fefce8"
          :roughness="0.15"
          transparent
          :opacity="0.78"
        />
      </TresMesh>

      <!-- Bright Yellow Fanta Screw Cap -->
      <TresMesh
        :position="[0, 1.44, 0]"
        cast-shadow
      >
        <TresCylinderGeometry :args="[0.125, 0.125, 0.1, 16]" />
        <TresMeshStandardMaterial
          color="#facc15"
          emissive="#eab308"
          :emissive-intensity="0.25"
          :roughness="0.3"
        />
      </TresMesh>
    </TresGroup>
  </TresGroup>
</template>
