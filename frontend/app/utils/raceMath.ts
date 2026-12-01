import * as THREE from 'three'
import type { CourseCheckpointEntry, CourseData, TransformData } from '~/types/course'

const tmpVec = new THREE.Vector3()
const tmpPos = new THREE.Vector3()
const tmpQuat = new THREE.Quaternion()
const tmpOffset = new THREE.Vector3()

/** Oriented-box point containment test against a course transform (scale = box size). */
export function isPointInsideTransform(
  point: { x: number, y: number, z: number },
  transform: TransformData,
  padding = 0.6
): boolean {
  tmpPos.set(transform.pos[0], transform.pos[1], transform.pos[2])
  tmpQuat.set(transform.rot[0], transform.rot[1], transform.rot[2], transform.rot[3]).invert()

  tmpVec
    .set(point.x, point.y, point.z)
    .sub(tmpPos)
    .applyQuaternion(tmpQuat)

  const halfX = Math.max(0.2, Math.abs(transform.scale[0]) * 0.5) + padding
  const halfY = Math.max(0.2, Math.abs(transform.scale[1]) * 0.5) + padding
  const halfZ = Math.max(0.2, Math.abs(transform.scale[2]) * 0.5) + padding

  return (
    Math.abs(tmpVec.x) <= halfX
    && Math.abs(tmpVec.y) <= halfY
    && Math.abs(tmpVec.z) <= halfZ
  )
}

export function sortCheckpoints(course: CourseData): CourseCheckpointEntry[] {
  return [...course.checkpoints].sort((a, b) => a.order - b.order)
}

/**
 * Returns the spawn transform for a grid slot. If there are more racers than
 * start positions, extra racers are placed in additional rows behind the grid.
 */
export function getGridTransform(course: CourseData, gridIndex: number): TransformData {
  const starts = [...course.start_pos].sort((a, b) => a.gridIndex - b.gridIndex)
  if (starts.length === 0) {
    return {
      pos: [(gridIndex % 4) * 3 - 4.5, 1.5, Math.floor(gridIndex / 4) * 5],
      rot: [0, 0, 0, 1],
      scale: [1, 1, 1]
    }
  }

  const base = starts[gridIndex % starts.length]!.transform
  const row = Math.floor(gridIndex / starts.length)
  if (row === 0) return base

  // Karts face local -Z, so "behind" is local +Z
  tmpQuat.set(base.rot[0], base.rot[1], base.rot[2], base.rot[3])
  tmpOffset.set(0, 0, row * 6).applyQuaternion(tmpQuat)
  return {
    pos: [base.pos[0] + tmpOffset.x, base.pos[1], base.pos[2] + tmpOffset.z],
    rot: [...base.rot],
    scale: [...base.scale]
  }
}

/**
 * Continuous race progress score used for live position ranking.
 * Higher = further ahead. Finished racers should be ranked by finish order instead.
 */
export function computeProgressScore(
  sortedCheckpoints: CourseCheckpointEntry[],
  lap: number,
  checkpointCount: number,
  pos: { x: number, y: number, z: number }
): number {
  const intermediate = Math.max(0, sortedCheckpoints.length - 1)
  const segmentsPerLap = intermediate + 1
  const target = checkpointCount < intermediate
    ? sortedCheckpoints[checkpointCount + 1]
    : sortedCheckpoints[0]

  let dist = 0
  if (target) {
    const dx = pos.x - target.transform.pos[0]
    const dz = pos.z - target.transform.pos[2]
    dist = Math.hypot(dx, dz)
  }

  return ((Math.max(1, lap) - 1) * segmentsPerLap + checkpointCount) * 100000 - Math.min(dist, 99999)
}
