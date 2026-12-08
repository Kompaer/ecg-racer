<script setup lang="ts">
import { computed } from 'vue'
import * as THREE from 'three'
import { getAvatarFace } from '~/types/avatar'
import { sortCheckpoints } from '~/utils/raceMath'
import type { CourseData } from '~/types/course'

export interface MinimapRacerMarker {
  id: string
  name: string
  faceId: string
  color: string
  x: number
  z: number
  isLocal?: boolean
  isGhost?: boolean
}

/**
 * Live 2D SVG Minimap auto-derived via a closed centripetal Catmull-Rom spline
 * through `course.checkpoints` projected onto the XZ plane.
 * Supports Mirrored mode automatically and displays live player-face + Ghost markers.
 */
const props = withDefaults(
  defineProps<{
    course: CourseData | null
    racers: MinimapRacerMarker[]
    mirrored?: boolean
    compact?: boolean
  }>(),
  {
    mirrored: false,
    compact: false
  }
)

const VIEW_SIZE = 160
const PADDING = 18

const mapGeometry = computed(() => {
  const course = props.course
  if (!course) return null

  const sorted = sortCheckpoints(course)
  if (sorted.length < 2) return null

  const controlPts = sorted.map(cp => new THREE.Vector3(cp.transform.pos[0], 0, cp.transform.pos[2]))
  let sampled: THREE.Vector3[]
  if (controlPts.length >= 3) {
    const curve = new THREE.CatmullRomCurve3(controlPts, true, 'centripetal', 0.5)
    sampled = curve.getPoints(Math.min(180, Math.max(72, controlPts.length * 10)))
  } else {
    sampled = [...controlPts, controlPts[0]!]
  }

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of sampled) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }

  const spanX = Math.max(10, maxX - minX)
  const spanZ = Math.max(10, maxZ - minZ)
  const usable = VIEW_SIZE - PADDING * 2
  const scale = usable / Math.max(spanX, spanZ)
  const offsetX = PADDING + (usable - spanX * scale) * 0.5
  const offsetZ = PADDING + (usable - spanZ * scale) * 0.5

  const project = (wx: number, wz: number): { x: number, y: number } => {
    const nx = offsetX + (wx - minX) * scale
    const ny = offsetZ + (wz - minZ) * scale
    return {
      x: props.mirrored ? VIEW_SIZE - nx : nx,
      y: ny
    }
  }

  const pointsAttr = sampled
    .map((p) => {
      const pt = project(p.x, p.z)
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`
    })
    .join(' ')

  // Compute Start/Finish line perpendicular tick at checkpoint 0
  const p0 = project(sampled[0]!.x, sampled[0]!.z)
  const p1 = project(sampled[1]!.x, sampled[1]!.z)
  const dx = p1.x - p0.x
  const dy = p1.y - p0.y
  const len = Math.hypot(dx, dy) || 1
  const perpX = (-dy / len) * 8
  const perpY = (dx / len) * 8

  return {
    pointsAttr,
    project,
    finishLine: {
      x1: p0.x - perpX,
      y1: p0.y - perpY,
      x2: p0.x + perpX,
      y2: p0.y + perpY
    }
  }
})

const projectedRacers = computed(() => {
  const geom = mapGeometry.value
  if (!geom) return []

  return [...props.racers]
    .sort((a, b) => {
      // Draw ghosts underneath, then rivals, then local player on top
      const prioA = a.isGhost ? 0 : a.isLocal ? 2 : 1
      const prioB = b.isGhost ? 0 : b.isLocal ? 2 : 1
      return prioA - prioB
    })
    .map((r) => {
      const pt = geom.project(r.x, r.z)
      return {
        ...r,
        sx: Math.max(8, Math.min(VIEW_SIZE - 8, pt.x)),
        sy: Math.max(8, Math.min(VIEW_SIZE - 8, pt.y)),
        faceUrl: getAvatarFace(r.faceId).texture
      }
    })
})
</script>

<template>
  <div
    v-if="mapGeometry"
    class="pointer-events-none select-none overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f]/86 shadow-[4px_4px_0_#04060f]"
    :class="compact ? 'size-28 p-1 sm:size-32' : 'size-36 p-1.5 sm:size-44'"
  >
    <svg
      :viewBox="`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`"
      class="size-full overflow-visible"
      aria-label="Track Minimap"
    >
      <defs>
        <clipPath
          v-for="r in projectedRacers"
          :key="`clip-${r.id}`"
          :id="`mm-clip-${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}`"
        >
          <circle
            :cx="r.sx"
            :cy="r.sy"
            :r="r.isLocal ? 10 : r.isGhost ? 7.5 : 8.5"
          />
        </clipPath>
      </defs>

      <!-- Track Outer Border -->
      <polygon
        :points="mapGeometry.pointsAttr"
        fill="none"
        stroke="#04060f"
        stroke-width="14"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <!-- Track Road Ribbon -->
      <polygon
        :points="mapGeometry.pointsAttr"
        fill="none"
        stroke="#334155"
        stroke-width="9"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <!-- Center Arcade Racing Line -->
      <polygon
        :points="mapGeometry.pointsAttr"
        fill="none"
        stroke="#00e5ff"
        stroke-opacity="0.72"
        stroke-width="2.5"
        stroke-linejoin="round"
        stroke-linecap="round"
      />

      <!-- Start / Finish Line Notch -->
      <line
        :x1="mapGeometry.finishLine.x1"
        :y1="mapGeometry.finishLine.y1"
        :x2="mapGeometry.finishLine.x2"
        :y2="mapGeometry.finishLine.y2"
        stroke="#ffffff"
        stroke-width="5"
        stroke-linecap="butt"
      />
      <line
        :x1="mapGeometry.finishLine.x1"
        :y1="mapGeometry.finishLine.y1"
        :x2="mapGeometry.finishLine.x2"
        :y2="mapGeometry.finishLine.y2"
        stroke="#ff2e63"
        stroke-width="5"
        stroke-dasharray="3.5 3.5"
        stroke-linecap="butt"
      />

      <!-- Live Racer Face Pins & Ghost Marker -->
      <g
        v-for="r in projectedRacers"
        :key="`pin-${r.id}`"
        :opacity="r.isGhost ? 0.78 : 1"
      >
        <circle
          :cx="r.sx"
          :cy="r.sy"
          :r="r.isLocal ? 12.2 : r.isGhost ? 9.5 : 10.5"
          fill="#04060f"
        />
        <circle
          :cx="r.sx"
          :cy="r.sy"
          :r="r.isLocal ? 11 : r.isGhost ? 8.5 : 9.5"
          :fill="r.isGhost ? '#00f5ff' : r.color"
        />
        <image
          :href="r.faceUrl"
          :x="r.sx - (r.isLocal ? 10 : r.isGhost ? 7.5 : 8.5)"
          :y="r.sy - (r.isLocal ? 10 : r.isGhost ? 7.5 : 8.5)"
          :width="(r.isLocal ? 10 : r.isGhost ? 7.5 : 8.5) * 2"
          :height="(r.isLocal ? 10 : r.isGhost ? 7.5 : 8.5) * 2"
          preserveAspectRatio="xMidYMid slice"
          :clip-path="`url(#mm-clip-${r.id.replace(/[^a-zA-Z0-9_-]/g, '')})`"
        />
      </g>
    </svg>
  </div>
</template>
