<script setup lang="ts">
import { shallowRef, onMounted, onUnmounted, watch } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import type { VrTeleportBeamEffect } from '~/types/items'

/**
 * Renders animated 3D VR Teleportation Beams (parabolic cyan arc + pulsing ground target rings)
 * inspired by classic VR headset locomotion beams.
 */
const props = defineProps<{
  beams: VrTeleportBeamEffect[]
}>()

const rootRef = shallowRef<THREE.Group | null>(null)

interface ActiveBeamVisual {
  id: string
  group: THREE.Group
  tubeMesh: THREE.Mesh
  tubeGeo: THREE.TubeGeometry
  tubeMat: THREE.MeshBasicMaterial
  glowMat: THREE.MeshBasicMaterial
  fromRing: THREE.Mesh
  toRing: THREE.Mesh
  toOuterRing: THREE.Mesh
  ringMat: THREE.MeshBasicMaterial
  createdAtMs: number
  durationMs: number
}

const visuals = new Map<string, ActiveBeamVisual>()

function disposeBeamVisual(v: ActiveBeamVisual) {
  v.group.removeFromParent()
  v.tubeGeo.dispose()
  v.tubeMat.dispose()
  v.glowMat.dispose()
  v.ringMat.dispose()
  v.fromRing.geometry.dispose()
  v.toRing.geometry.dispose()
  v.toOuterRing.geometry.dispose()
}

function createBeamVisual(beam: VrTeleportBeamEffect): ActiveBeamVisual {
  const group = new THREE.Group()
  const p0 = new THREE.Vector3(beam.from[0], beam.from[1] + 0.95, beam.from[2])
  const p2 = new THREE.Vector3(beam.to[0], beam.to[1] + 0.15, beam.to[2])
  const dist = p0.distanceTo(p2)
  const arcHeight = Math.max(4.5, Math.min(26, dist * 0.32 + 3.2))
  const p1 = new THREE.Vector3(
    (p0.x + p2.x) * 0.5,
    Math.max(p0.y, p2.y) + arcHeight,
    (p0.z + p2.z) * 0.5
  )

  const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2)
  const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.22, 10, false)
  const tubeMat = new THREE.MeshBasicMaterial({
    color: '#2dd4bf',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat)
  group.add(tubeMesh)

  // Outer translucent cyan energy halo along the same curve
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#00f5ff',
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  const glowMesh = new THREE.Mesh(tubeGeo, glowMat)
  glowMesh.scale.set(1.01, 1.01, 1.01)
  group.add(glowMesh)

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#2dd4bf',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })

  // Ground target ring at origin
  const fromRingGeo = new THREE.RingGeometry(1.1, 1.48, 32)
  fromRingGeo.rotateX(-Math.PI / 2)
  const fromRing = new THREE.Mesh(fromRingGeo, ringMat)
  fromRing.position.set(beam.from[0], beam.from[1] + 0.12, beam.from[2])
  group.add(fromRing)

  // Concentric VR target ring at destination (matches VR teleport circle)
  const toRingGeo = new THREE.RingGeometry(1.35, 1.85, 36)
  toRingGeo.rotateX(-Math.PI / 2)
  const toRing = new THREE.Mesh(toRingGeo, ringMat)
  toRing.position.set(beam.to[0], beam.to[1] + 0.14, beam.to[2])
  group.add(toRing)

  const toOuterRingGeo = new THREE.RingGeometry(2.15, 2.38, 36)
  toOuterRingGeo.rotateX(-Math.PI / 2)
  const toOuterRing = new THREE.Mesh(toOuterRingGeo, glowMat)
  toOuterRing.position.set(beam.to[0], beam.to[1] + 0.16, beam.to[2])
  group.add(toOuterRing)

  return {
    id: beam.id,
    group,
    tubeMesh,
    tubeGeo,
    tubeMat,
    glowMat,
    fromRing,
    toRing,
    toOuterRing,
    ringMat,
    createdAtMs: beam.createdAtMs,
    durationMs: beam.durationMs
  }
}

function syncBeams() {
  const root = rootRef.value
  if (!root) return
  const activeIds = new Set(props.beams.map(b => b.id))

  for (const [id, v] of visuals.entries()) {
    if (!activeIds.has(id)) {
      disposeBeamVisual(v)
      visuals.delete(id)
    }
  }

  for (const beam of props.beams) {
    if (!visuals.has(beam.id)) {
      const v = createBeamVisual(beam)
      root.add(v.group)
      visuals.set(beam.id, v)
    }
  }
}

watch(() => props.beams, syncBeams, { deep: true })
onMounted(syncBeams)
onUnmounted(() => {
  for (const v of visuals.values()) {
    disposeBeamVisual(v)
  }
  visuals.clear()
})

const { onBeforeRender } = useLoop()
onBeforeRender(() => {
  const now = performance.now()
  for (const v of visuals.values()) {
    const progress = Math.max(0, Math.min(1, (now - v.createdAtMs) / Math.max(1, v.durationMs)))
    // Fast beam extension during first 20%, bright hold, then smooth dissolve
    const drawFrac = Math.min(1, progress / 0.22)
    const indexCount = v.tubeGeo.index ? v.tubeGeo.index.count : v.tubeGeo.attributes.position!.count
    v.tubeGeo.setDrawRange(0, Math.floor(indexCount * drawFrac))

    const fade = progress < 0.62 ? 1 : Math.max(0, 1 - (progress - 0.62) / 0.38)
    const pulse = 0.85 + Math.sin(now * 0.025) * 0.15

    v.tubeMat.opacity = fade * 0.95 * pulse
    v.glowMat.opacity = fade * 0.55 * pulse
    v.ringMat.opacity = fade * 0.95

    const ringScale = 0.8 + Math.sin(progress * Math.PI) * 0.45
    v.fromRing.scale.set(ringScale, 1, ringScale)
    v.toRing.scale.set(ringScale * 1.15, 1, ringScale * 1.15)
    v.toOuterRing.scale.set(0.9 + progress * 0.75, 1, 0.9 + progress * 0.75)
    v.toRing.rotation.y = now * 0.004
    v.fromRing.rotation.y = -now * 0.004
  }
})
</script>

<template>
  <TresGroup ref="rootRef" />
</template>
