import type { AvatarSelection } from './avatar'
import type { RaceSpeedClass } from './items'

/**
 * Compact ghost telemetry keyframe tuple:
 * [tMs, x, y, z, qx, qy, qz, qw, steer]
 */
export type GhostFrame = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number
]

export interface GhostRecording {
  id: string
  courseId: string
  speedClass: RaceSpeedClass
  mirrored: boolean
  playerName: string
  kartId: string
  avatar: AvatarSelection
  timeMs: number
  bestLapMs: number | null
  recordedAt: string
  frames: GhostFrame[]
}

export interface GhostSummary {
  id: string
  courseId: string
  speedClass: RaceSpeedClass
  mirrored: boolean
  playerName: string
  kartId: string
  avatar: AvatarSelection
  timeMs: number
  bestLapMs: number | null
  recordedAt: string
  frameCount: number
}

export interface GhostSampledPose {
  x: number
  y: number
  z: number
  qx: number
  qy: number
  qz: number
  qw: number
  steer: number
  speed: number
  finished: boolean
}

/**
 * Binary-searches & linearly interpolates a GhostRecording at `elapsedMs`.
 */
export function sampleGhostAtTime(
  frames: GhostFrame[],
  elapsedMs: number
): GhostSampledPose | null {
  if (!frames.length) return null

  const first = frames[0]!
  if (elapsedMs <= first[0] || frames.length === 1) {
    return {
      x: first[1],
      y: first[2],
      z: first[3],
      qx: first[4],
      qy: first[5],
      qz: first[6],
      qw: first[7],
      steer: first[8],
      speed: 0,
      finished: frames.length === 1
    }
  }

  const last = frames[frames.length - 1]!
  if (elapsedMs >= last[0]) {
    return {
      x: last[1],
      y: last[2],
      z: last[3],
      qx: last[4],
      qy: last[5],
      qz: last[6],
      qw: last[7],
      steer: 0,
      speed: 0,
      finished: true
    }
  }

  // Binary search for frame index i where frames[i].t <= elapsedMs < frames[i+1].t
  let lo = 0
  let hi = frames.length - 2
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const tMid = frames[mid]![0]
    const tNext = frames[mid + 1]![0]
    if (elapsedMs < tMid) {
      hi = mid - 1
    } else if (elapsedMs >= tNext) {
      lo = mid + 1
    } else {
      lo = mid
      break
    }
  }

  const idx = Math.max(0, Math.min(frames.length - 2, lo))
  const a = frames[idx]!
  const b = frames[idx + 1]!
  const dtMs = Math.max(1, b[0] - a[0])
  const alpha = Math.max(0, Math.min(1, (elapsedMs - a[0]) / dtMs))

  // Shortest-path quaternion nlerp
  let bx = b[4]
  let by = b[5]
  let bz = b[6]
  let bw = b[7]
  const dot = a[4] * bx + a[5] * by + a[6] * bz + a[7] * bw
  if (dot < 0) {
    bx = -bx
    by = -by
    bz = -bz
    bw = -bw
  }
  let qx = a[4] + (bx - a[4]) * alpha
  let qy = a[5] + (by - a[5]) * alpha
  let qz = a[6] + (bz - a[6]) * alpha
  let qw = a[7] + (bw - a[7]) * alpha
  const qLen = Math.hypot(qx, qy, qz, qw) || 1
  qx /= qLen
  qy /= qLen
  qz /= qLen
  qw /= qLen

  const dx = b[1] - a[1]
  const dz = b[3] - a[3]
  const speed = Math.hypot(dx, dz) / (dtMs / 1000)

  return {
    x: a[1] + (b[1] - a[1]) * alpha,
    y: a[2] + (b[2] - a[2]) * alpha,
    z: a[3] + (b[3] - a[3]) * alpha,
    qx,
    qy,
    qz,
    qw,
    steer: a[8] + (b[8] - a[8]) * alpha,
    speed,
    finished: false
  }
}
