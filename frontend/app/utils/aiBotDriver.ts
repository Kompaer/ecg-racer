import * as THREE from 'three'
import type { ExposedRigidBody } from '@tresjs/rapier'
import { castCameraSegment } from '~/utils/cameraCollision'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'
import { isPointInsideTransform, sortCheckpoints } from '~/utils/raceMath'
import type { CourseColliderEntry, CourseData, CourseMeshEntry, TransformData } from '~/types/course'

export interface TrackWaypointNode {
  index: number
  id: string
  order: number
  /** World-space center of the checkpoint box. */
  center: THREE.Vector3
  /** Estimated floor height at the bottom of the checkpoint box (avoids ceiling respawns!). */
  floorY: number
  /** Horizontal unit vector perpendicular to the doorway/gate, oriented in track travel direction. */
  gateNormal: THREE.Vector3
  /** Pre-door alignment point so bots line up cleanly before threading narrow doors. */
  approachPos: THREE.Vector3
  /** Post-door exit point so bots drive cleanly THROUGH the doorway before turning. */
  exitPos: THREE.Vector3
  /** True when the checkpoint is a narrow doorway/gate rather than an open room center. */
  isDoorway: boolean
  /** Half-width of the checkpoint gate in meters. */
  gateRadius: number
  /** Upcoming turn sharpness [0..1] into the next checkpoint. */
  turnSharpness: number
  /** Original transform for accurate box intersection checks. */
  transform: TransformData
}

export interface TrackNavigationPath {
  waypoints: TrackWaypointNode[]
}

const UP = new THREE.Vector3(0, 1, 0)
const tmpQ = new THREE.Quaternion()
const tmpV1 = new THREE.Vector3()
const tmpV2 = new THREE.Vector3()

/**
 * Builds a doorway-aware sequential checkpoint navigation graph from `course.checkpoints`.
 * Unlike Catmull-Rom splines (which overshoot and cut through narrow indoor walls in Gebäude LE),
 * every doorway checkpoint provides an exact perpendicular approach point and exit point,
 * plus floor-grounded heights computed from each checkpoint box's bottom face.
 */
export function buildTrackNavigationPath(course: CourseData): TrackNavigationPath | null {
  const cps = sortCheckpoints(course)
  if (cps.length < 2) return null

  const n = cps.length
  const waypoints: TrackWaypointNode[] = []

  for (let i = 0; i < n; i++) {
    const cp = cps[i]!
    const prev = cps[(i - 1 + n) % n]!
    const next = cps[(i + 1) % n]!

    const center = new THREE.Vector3(
      cp.transform.pos[0],
      cp.transform.pos[1],
      cp.transform.pos[2]
    )
    const halfH = Math.abs(cp.transform.scale[1] || 2) * 0.5
    // Track checkpoints rest their bottom edge on the floor while their center sits 2.5m-6m high!
    const floorY = center.y - halfH

    const sx = Math.abs(cp.transform.scale[0] || 4)
    const sz = Math.abs(cp.transform.scale[2] || 2)
    const prevFloorY = prev.transform.pos[1] - Math.abs(prev.transform.scale[1] || 2) * 0.5
    const nextFloorY = next.transform.pos[1] - Math.abs(next.transform.scale[1] || 2) * 0.5
    const isStairOrRamp = Math.abs(floorY - prevFloorY) > 2.2 || Math.abs(nextFloorY - floorY) > 2.2
    const isDoorway = !isStairOrRamp && sz <= 3.2 && sx <= 9.5

    // Direction from previous checkpoint to this checkpoint, and this to next
    const inDir = tmpV1.set(
      center.x - prev.transform.pos[0],
      0,
      center.z - prev.transform.pos[2]
    )
    if (inDir.lengthSq() > 1e-4) inDir.normalize()
    else inDir.set(0, 0, -1)

    const outDir = tmpV2.set(
      next.transform.pos[0] - center.x,
      0,
      next.transform.pos[2] - center.z
    )
    if (outDir.lengthSq() > 1e-4) outDir.normalize()
    else outDir.copy(inDir)

    // Local +Z axis of a checkpoint box is its thin pass-through normal
    tmpQ.set(
      cp.transform.rot[0],
      cp.transform.rot[1],
      cp.transform.rot[2],
      cp.transform.rot[3]
    )
    const gateNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(tmpQ)
    gateNormal.y = 0
    if (gateNormal.lengthSq() < 1e-4) {
      gateNormal.copy(inDir)
    } else {
      gateNormal.normalize()
      // Orient gateNormal to point in the direction of travel (aligned with incoming+outgoing)
      const travelBlendX = inDir.x + outDir.x
      const travelBlendZ = inDir.z + outDir.z
      if (gateNormal.x * travelBlendX + gateNormal.z * travelBlendZ < 0) {
        gateNormal.negate()
      }
    }

    const approachDist = isDoorway ? 2.5 : 1.5
    const exitDist = isDoorway ? 1.8 : 1.0

    const approachPos = new THREE.Vector3(
      center.x - gateNormal.x * approachDist,
      floorY,
      center.z - gateNormal.z * approachDist
    )
    const exitPos = new THREE.Vector3(
      center.x + gateNormal.x * exitDist,
      floorY,
      center.z + gateNormal.z * exitDist
    )

    const dotTurn = Math.max(-1, Math.min(1, inDir.dot(outDir)))
    const turnSharpness = Math.min(1, Math.acos(dotTurn) / (Math.PI * 0.55))

    waypoints.push({
      index: i,
      id: cp.id,
      order: cp.order,
      center,
      floorY,
      gateNormal,
      approachPos,
      exitPos,
      isDoorway,
      gateRadius: Math.max(2.2, Math.min(5.2, Math.max(sx, sz) * 0.42)),
      turnSharpness,
      transform: cp.transform
    })
  }

  return { waypoints }
}

export interface AiBotControlState {
  /** Index into `path.waypoints` currently being targeted sequentially. */
  targetWaypointIdx: number
  /** True once the bot has lined up with the pre-door approach point and is threading the door. */
  threadingDoor: boolean
  /** Seconds spent moving too slowly (triggers smart reverse & floor-grounded recovery). */
  stuckTime: number
  /** Seconds spent without getting meaningfully closer to the current waypoint (catches wall-grinding / circling). */
  noProgressTime: number
  /** Closest XZ squared distance achieved toward the current waypoint. */
  bestDistToWpSq: number
  /** Consecutive hard-recoveries on the same waypoint (prevents permanent room deadlocks). */
  stuckRepeatsOnWp: number
  /** Active reverse-recovery maneuver timer (s). */
  reverseRecoveryTimer: number
  reverseSteerSign: number
  /** Active forward-pivot timer after reversing to break corner deadlocks. */
  postReverseTimer: number
  laneOffset: number
  laneShiftTimer: number
  smoothedSteer: number
  /** Cached best steering angle (rad) from our 13-ray context steering solver. */
  lastContextAngle: number
  lastFrontClearance: number
  rayTick: number
  /** Tracked last confirmed safe grounded world position on the floor. */
  lastSafePos: { x: number, y: number, z: number } | null
  lastSafeYaw: number
  safeSaveTimer: number
}

export function createAiBotControlState(laneSeed = 0): AiBotControlState {
  return {
    targetWaypointIdx: 0,
    threadingDoor: false,
    stuckTime: 0,
    noProgressTime: 0,
    bestDistToWpSq: Infinity,
    stuckRepeatsOnWp: 0,
    reverseRecoveryTimer: 0,
    reverseSteerSign: laneSeed % 2 === 0 ? 1 : -1,
    postReverseTimer: 0,
    laneOffset: ((laneSeed % 3) - 1) * 0.25,
    laneShiftTimer: 2.5 + (laneSeed % 4) * 1.1,
    smoothedSteer: 0,
    lastContextAngle: 0,
    lastFrontClearance: 1,
    rayTick: laneSeed % 2,
    lastSafePos: null,
    lastSafeYaw: 0,
    safeSaveTimer: 0
  }
}

export interface AiBotStepParams {
  body: NonNullable<ExposedRigidBody['instance']>
  state: AiBotControlState
  path: TrackNavigationPath | null
  dt: number
  maxSpeed: number
  acceleration: number
  turnSpeed: number
  skill: number
  /** Optional rubber-banding speed multiplier (0.85..1.14). */
  rubberBandMult?: number
  /** Active speed multiplier from surfaces, Klausuren, spin-out, etc. */
  speedMultiplier?: number
  boostBonusSpeed?: number
  /** When false, bot coasts to a halt (countdown / Täuschungsversuch / finished). */
  canDrive: boolean
  /** Optional pursuit target world position for MMS-Klausur tag chasing. */
  chaseTarget?: { x: number, y: number, z: number } | null
  solidColliders: CourseColliderEntry[]
  courseMeshes: CourseMeshEntry[]
  rapierCtx?: RapierCameraQueryContext
}

export interface AiBotTelemetry {
  forwardSpeed: number
  steer: number
  accel: number
}

// Reusable scratch objects (zero per-frame GC across all bots)
const botPos = new THREE.Vector3()
const botQuat = new THREE.Quaternion()
const botForward = new THREE.Vector3()
const botRight = new THREE.Vector3()
const targetVec = new THREE.Vector3()
const toTarget = new THREE.Vector3()
const rayOrigin = new THREE.Vector3()
const rayEnd = new THREE.Vector3()
const probeOrigin = new THREE.Vector3()
const probeEnd = new THREE.Vector3()
const candDir = new THREE.Vector3()
const tmpQuatRot = new THREE.Quaternion()

// 13-ray wide forward fan (-84° to +84° in 14° steps) for Context Steering doorway gap-finding
const FAN_COUNT = 13
const FAN_ANGLES_RAD = Array.from({ length: FAN_COUNT }, (_, i) => {
  const deg = -84 + i * 14
  return (deg * Math.PI) / 180
})
const FAN_LENGTHS = FAN_ANGLES_RAD.map((rad) => {
  const absDeg = Math.abs((rad * 180) / Math.PI)
  if (absDeg <= 15) return 6.2
  if (absDeg <= 45) return 5.2
  return 4.0
})
const rawClearance = new Float32Array(FAN_COUNT)
const paddedClearance = new Float32Array(FAN_COUNT)

/**
 * Raycasts straight down from slightly above `refFloorY` to find the exact physical floor height,
 * ensuring bots ALWAYS spawn/recover on the floor (never floating in mid-air or on a ceiling!).
 */
export function resolveGroundedFloorY(
  x: number,
  refFloorY: number,
  z: number,
  solidColliders: CourseColliderEntry[],
  courseMeshes: CourseMeshEntry[],
  rapierCtx?: RapierCameraQueryContext
): number {
  // Start 1.65m above the estimated floor (safely below 3m indoor ceilings!) and probe 7m down
  probeOrigin.set(x, refFloorY + 1.65, z)
  probeEnd.set(x, refFloorY - 5.35, z)
  const hit = castCameraSegment(probeOrigin, probeEnd, solidColliders, courseMeshes, rapierCtx, 0.04)
  if (hit && hit.distance > 0.15) {
    return probeOrigin.y - hit.distance
  }
  return refFloorY
}

/**
 * Find the waypoint index closest to `(x, y, z)` on the SAME floor (`|dy| < 4.5m`).
 */
function findNearestWaypointOnFloor(
  waypoints: TrackWaypointNode[],
  x: number,
  y: number,
  z: number
): number {
  let bestIdx = 0
  let bestScore = Infinity
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i]!
    const dx = wp.center.x - x
    const dz = wp.center.z - z
    const dy = wp.floorY - y
    // Heavily penalize checkpoints on a different floor (e.g. lower tunnel vs 1st floor)
    const floorPenalty = Math.abs(dy) > 4.2 ? 9000 + dy * dy * 100 : dy * dy * 4
    const score = dx * dx + dz * dz + floorPenalty
    if (score < bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  return bestIdx
}

/**
 * Doorway-aware indoor AI kart controller using:
 * 1. Sequential checkpoint-gate navigation with perpendicular pre-door approach & exit points
 * 2. 13-ray Context Steering (gap-finder with kart-width clearance masking)
 * 3. Line-of-sight MMS-Klausur pursuit (falls back to doorway navigation when target is behind walls)
 * 4. Floor-raycasted unstuck recovery so bots NEVER float onto ceilings or in mid-air
 */
export function stepAiBotDriver(params: AiBotStepParams): AiBotTelemetry {
  const {
    body,
    state,
    path,
    dt,
    maxSpeed,
    acceleration,
    turnSpeed,
    skill,
    rubberBandMult = 1,
    speedMultiplier = 1,
    boostBonusSpeed = 0,
    canDrive,
    chaseTarget = null,
    solidColliders,
    courseMeshes,
    rapierCtx
  } = params

  const rawPos = body.translation()
  const rawRot = body.rotation()
  const rawVel = body.linvel()

  botPos.set(rawPos.x, rawPos.y, rawPos.z)
  botQuat.set(rawRot.x, rawRot.y, rawRot.z, rawRot.w)
  botForward.set(0, 0, -1).applyQuaternion(botQuat).normalize()
  botRight.set(1, 0, 0).applyQuaternion(botQuat).normalize()

  const forwardSpeed = rawVel.x * botForward.x + rawVel.z * botForward.z

  if (!canDrive || !path || path.waypoints.length < 2) {
    const damp = Math.exp(-5.5 * dt)
    // Preserve vertical velocity so gravity seats the bot cleanly onto the floor!
    body.setLinvel({ x: rawVel.x * damp, y: rawVel.y, z: rawVel.z * damp }, true)
    body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    state.smoothedSteer *= damp
    return { forwardSpeed, steer: state.smoothedSteer, accel: 0 }
  }

  const waypoints = path.waypoints
  const n = waypoints.length
  const wpIdx = ((state.targetWaypointIdx % n) + n) % n
  let wp = waypoints[wpIdx]!

  // 1. Check if bot passed / reached the current target checkpoint (or skipped ahead on same floor)
  const advanceThresholdSq = Math.max(2.6, wp.gateRadius) ** 2
  const dxWp = wp.center.x - botPos.x
  const dzWp = wp.center.z - botPos.z
  const dyWp = Math.abs(wp.floorY - botPos.y)
  const distWpSq = dxWp * dxWp + dzWp * dzWp

  const insideWpBox = isPointInsideTransform(botPos, wp.transform, 1.35)
  const closeOnSameFloor = dyWp < 5.5 && distWpSq <= advanceThresholdSq

  // Also check if bot already passed through the doorway plane cleanly (prevents looping back into a door)
  const relToGateDot = (botPos.x - wp.center.x) * wp.gateNormal.x + (botPos.z - wp.center.z) * wp.gateNormal.z
  const passedThroughDoor = state.threadingDoor && dyWp < 5.5 && distWpSq < 25 && relToGateDot > 1.1

  if (insideWpBox || closeOnSameFloor || passedThroughDoor) {
    state.targetWaypointIdx = (wpIdx + 1) % n
    state.threadingDoor = false
    state.stuckRepeatsOnWp = 0
    state.noProgressTime = 0
    state.bestDistToWpSq = Infinity
    wp = waypoints[state.targetWaypointIdx]!
  } else {
    // Check if the bot somehow already crossed the NEXT checkpoint (+1) on the same floor
    const nextWp = waypoints[(wpIdx + 1) % n]!
    if (isPointInsideTransform(botPos, nextWp.transform, 1.25)) {
      state.targetWaypointIdx = (wpIdx + 2) % n
      state.threadingDoor = false
      state.stuckRepeatsOnWp = 0
      state.noProgressTime = 0
      state.bestDistToWpSq = Infinity
      wp = waypoints[state.targetWaypointIdx]!
    } else if ((dyWp > 16.5 && distWpSq > 22 * 22) || distWpSq > 70 * 70) {
      // Bot was teleported (e.g. VR-Teleport) or knocked far off-track — resync to nearest same-floor waypoint
      const nearest = findNearestWaypointOnFloor(waypoints, botPos.x, botPos.y, botPos.z)
      state.targetWaypointIdx = (nearest + 1) % n
      state.threadingDoor = false
      state.stuckRepeatsOnWp = 0
      state.noProgressTime = 0
      state.bestDistToWpSq = Infinity
      wp = waypoints[state.targetWaypointIdx]!
    }
  }

  // Record periodically grounded safe positions for clean recovery
  const horizSpeed = Math.hypot(rawVel.x, rawVel.z)
  state.safeSaveTimer -= dt
  if (horizSpeed > 4.0 && Math.abs(rawVel.y) < 1.2 && state.safeSaveTimer <= 0) {
    state.safeSaveTimer = 0.7
    state.lastSafePos = { x: botPos.x, y: botPos.y, z: botPos.z }
    state.lastSafeYaw = Math.atan2(-botForward.x, -botForward.z)
  }

  // Subtle lane variation on wide non-doorway sections
  state.laneShiftTimer -= dt
  if (state.laneShiftTimer <= 0) {
    state.laneShiftTimer = 3.0 + Math.random() * 2.4
    state.laneOffset = (Math.random() - 0.5) * 0.6
  }

  // 2. Choose active steering target:
  //    - Direct MMS-Klausur chase ONLY if opponent is on the same floor AND visible in line-of-sight!
  //    - Otherwise two-stage doorway alignment: approach point -> straight through exit point!
  let chasingDirectly = false
  if (chaseTarget && Math.abs(chaseTarget.y - botPos.y) < 3.6) {
    const chaseDistSq = (chaseTarget.x - botPos.x) ** 2 + (chaseTarget.z - botPos.z) ** 2
    if (chaseDistSq < 24 * 24) {
      rayOrigin.set(botPos.x, botPos.y + 0.7, botPos.z)
      rayEnd.set(chaseTarget.x, chaseTarget.y + 0.7, chaseTarget.z)
      const losHit = castCameraSegment(rayOrigin, rayEnd, solidColliders, courseMeshes, rapierCtx, 0.12)
      if (!losHit) {
        targetVec.set(chaseTarget.x, botPos.y, chaseTarget.z)
        chasingDirectly = true
      } else {
        // Opponent is in another room: guide waypoint loop toward their nearest checkpoint if close enough!
        const targetWp = findNearestWaypointOnFloor(waypoints, chaseTarget.x, chaseTarget.y, chaseTarget.z)
        const aheadDelta = (targetWp - wpIdx + n) % n
        if (aheadDelta === 0) {
          // Same room checkpoint — keep current waypoint
        }
      }
    }
  }

  if (!chasingDirectly) {
    if (wp.isDoorway) {
      const distToApproachSq =
        (wp.approachPos.x - botPos.x) ** 2 + (wp.approachPos.z - botPos.z) ** 2
      const distToCenterSq =
        (wp.center.x - botPos.x) ** 2 + (wp.center.z - botPos.z) ** 2

      // Check whether bot is already aligned with the doorway entry corridor
      const toCenterX = wp.center.x - botPos.x
      const toCenterZ = wp.center.z - botPos.z
      const toCenterLen = Math.hypot(toCenterX, toCenterZ) || 1
      const alignmentWithDoor = (toCenterX / toCenterLen) * wp.gateNormal.x + (toCenterZ / toCenterLen) * wp.gateNormal.z

      if (!state.threadingDoor) {
        if (distToApproachSq < 3.4 * 3.4 || (distToCenterSq < 5.0 * 5.0 && alignmentWithDoor > 0.65) || distToCenterSq < 3.2 * 3.2) {
          state.threadingDoor = true
        }
      }

      if (state.threadingDoor) {
        // Drive straight through the center and slightly past the doorway!
        targetVec.set(wp.exitPos.x, botPos.y, wp.exitPos.z)
      } else {
        // Verify pre-door approach point isn't behind a wall — pull closer to doorway center if obstructed
        probeOrigin.set(wp.center.x, wp.floorY + 0.65, wp.center.z)
        probeEnd.set(wp.approachPos.x, wp.floorY + 0.65, wp.approachPos.z)
        const approachHit = castCameraSegment(probeOrigin, probeEnd, solidColliders, courseMeshes, rapierCtx, 0.12)
        if (approachHit && approachHit.fraction < 0.92) {
          const safeFrac = Math.max(0.25, approachHit.fraction * 0.72)
          targetVec.set(
            wp.center.x + (wp.approachPos.x - wp.center.x) * safeFrac,
            botPos.y,
            wp.center.z + (wp.approachPos.z - wp.center.z) * safeFrac
          )
        } else {
          // Line up squarely in front of the open doorway!
          targetVec.set(wp.approachPos.x, botPos.y, wp.approachPos.z)
        }
      }
    } else {
      // Open hallway, staircase, or drop-hole checkpoint — aim dead-center for drop holes (zero lane offset!)
      const isDropTarget = botPos.y - wp.center.y > 1.8
      const offset = isDropTarget ? 0 : state.laneOffset
      const rightX = -wp.gateNormal.z
      const rightZ = wp.gateNormal.x
      targetVec.set(
        wp.center.x + rightX * offset,
        botPos.y,
        wp.center.z + rightZ * offset
      )
    }
  }

  // Vector toward active goal in XZ + elevation change detection for steep staircases & drop holes
  toTarget.subVectors(targetVec, botPos)
  toTarget.y = 0
  const distToTarget = toTarget.length()
  if (distToTarget > 1e-4) toTarget.divideScalar(distToTarget)
  else toTarget.copy(botForward)

  const climbDeltaY = wp.floorY - botPos.y
  const isClimbing = climbDeltaY > 0.75 && distToTarget < 36
  const isDropHole = botPos.y - wp.center.y > 1.8 && distToTarget < 24
  const isDescending = climbDeltaY < -1.5 && distToTarget < 36
  // Tilt rays UP only when climbing stairs; keep rays horizontal on drops/flat rooms so hole lips never look like walls!
  const raySlopeY = isClimbing
    ? Math.min(0.85, Math.max(0.24, climbDeltaY / Math.max(2.2, distToTarget) + 0.16))
    : 0

  // Track net progress toward current waypoint (catches bots grinding in room corners or circling at > 2 m/s!)
  const curDistToWpSq = (wp.center.x - botPos.x) ** 2 + (wp.center.z - botPos.z) ** 2
  const prevBestDist = Math.sqrt(state.bestDistToWpSq)
  if (!Number.isFinite(prevBestDist) || curDistToWpSq < (Math.max(0, prevBestDist - 0.55)) ** 2) {
    state.bestDistToWpSq = curDistToWpSq
    state.noProgressTime = 0
  } else {
    state.noProgressTime += dt
  }

  // 3. Stuck detection & smart reverse + floor-grounded recovery
  if (horizSpeed < (isClimbing ? 0.95 : 1.35)) {
    state.stuckTime += dt
  } else {
    state.stuckTime = Math.max(0, state.stuckTime - dt * 2.8)
  }

  // If the goal (e.g. a floor drop hole!) is behind the bot AND we are facing a corner wall, immediately reverse-turn!
  const goalBehind = botForward.dot(toTarget) < -0.2
  if (goalBehind && state.lastFrontClearance < 0.45 && state.reverseRecoveryTimer <= 0 && !isClimbing) {
    state.reverseRecoveryTimer = 0.58
    state.postReverseTimer = 0.45
    state.reverseSteerSign = botRight.dot(toTarget) < 0 ? 1 : -1
  }

  if (state.stuckTime > 2.6 || state.noProgressTime > 4.6) {
    // Hard wedged or grinding in a room corner without progress — cleanly recover on the exact FLOOR!
    state.stuckRepeatsOnWp += 1
    let spawnX: number
    let spawnZ: number
    let estFloorY: number
    let nextLookX: number
    let nextLookZ: number

    if (isDropHole || state.stuckRepeatsOnWp >= 2) {
      // On a drop hole (or 2nd recovery on the same waypoint), place cleanly at the waypoint center so bots drop right in!
      spawnX = wp.center.x
      spawnZ = wp.center.z
      estFloorY = isDropHole ? wp.center.y : wp.floorY
      state.targetWaypointIdx = (state.targetWaypointIdx + 1) % n
      state.stuckRepeatsOnWp = 0
      const afterWp = waypoints[state.targetWaypointIdx]!
      nextLookX = afterWp.center.x - spawnX
      nextLookZ = afterWp.center.z - spawnZ
    } else {
      const prevWp = waypoints[(state.targetWaypointIdx - 1 + n) % n]!
      spawnX = state.threadingDoor ? wp.center.x : prevWp.center.x
      spawnZ = state.threadingDoor ? wp.center.z : prevWp.center.z
      estFloorY = state.threadingDoor ? wp.floorY : prevWp.floorY
      nextLookX = wp.center.x - spawnX
      nextLookZ = wp.center.z - spawnZ
    }

    const floorY = isDropHole
      ? wp.center.y
      : resolveGroundedFloorY(
          spawnX,
          estFloorY,
          spawnZ,
          solidColliders,
          courseMeshes,
          rapierCtx
        )

    const yaw = Math.hypot(nextLookX, nextLookZ) > 0.25
      ? Math.atan2(-nextLookX, -nextLookZ)
      : Math.atan2(-wp.gateNormal.x, -wp.gateNormal.z)

    tmpQuatRot.setFromAxisAngle(UP, yaw)
    body.setTranslation({ x: spawnX, y: floorY + 0.12, z: spawnZ }, true)
    body.setRotation({ x: tmpQuatRot.x, y: tmpQuatRot.y, z: tmpQuatRot.z, w: tmpQuatRot.w }, true)
    body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    state.stuckTime = 0
    state.noProgressTime = 0
    state.bestDistToWpSq = Infinity
    state.reverseRecoveryTimer = 0
    state.postReverseTimer = 0
    state.threadingDoor = false
    return { forwardSpeed: 0, steer: 0, accel: 0 }
  }

  const reverseTriggerSec = isClimbing ? 1.45 : 0.85
  if (state.stuckTime > reverseTriggerSec && state.reverseRecoveryTimer <= 0) {
    state.reverseRecoveryTimer = 0.62
    state.postReverseTimer = 0.5
    // Pick turn direction toward target when backing up so the nose swings TOWARD the doorway!
    const rightDot = botRight.dot(toTarget)
    // Backing up with positive yaw swings nose LEFT; if target is LEFT (rightDot < 0), swing nose LEFT!
    state.reverseSteerSign = rightDot < 0 ? 1 : -1
  }

  if (state.reverseRecoveryTimer > 0) {
    state.reverseRecoveryTimer = Math.max(0, state.reverseRecoveryTimer - dt)
    const revSpeed = -6.8
    body.setLinvel(
      {
        x: botForward.x * revSpeed,
        y: rawVel.y,
        z: botForward.z * revSpeed
      },
      true
    )
    body.setAngvel({ x: 0, y: state.reverseSteerSign * 2.8, z: 0 }, true)
    return { forwardSpeed: revSpeed, steer: state.reverseSteerSign, accel: -1 }
  }

  if (state.postReverseTimer > 0) {
    state.postReverseTimer = Math.max(0, state.postReverseTimer - dt)
  }

  // 4. 13-Ray Context Steering (Gap-Finder, slope & stair-ramp aware!) — runs every 2nd tick per bot
  state.rayTick = (state.rayTick + 1) % 2
  if (state.rayTick === 0) {
    // Raise ray origin slightly when climbing steep stairs so low step lips never register as walls
    rayOrigin.set(botPos.x, botPos.y + (isClimbing ? 0.92 : 0.65), botPos.z)

    for (let i = 0; i < FAN_COUNT; i++) {
      const ang = FAN_ANGLES_RAD[i]!
      const maxLen = FAN_LENGTHS[i]!
      tmpQuatRot.setFromAxisAngle(UP, ang)
      candDir.copy(botForward).applyQuaternion(tmpQuatRot)
      candDir.y = raySlopeY
      candDir.normalize()
      rayEnd.copy(rayOrigin).addScaledVector(candDir, maxLen)

      const hit = castCameraSegment(rayOrigin, rayEnd, solidColliders, courseMeshes, rapierCtx, 0.08)
      // Ignore driveable floor/ramp/staircase hits (normal.y >= 0.34); only vertical walls & railings block!
      if (!hit || hit.normal.y >= 0.34) {
        rawClearance[i] = 1
      } else {
        rawClearance[i] = Math.max(0, Math.min(1, hit.distance / maxLen))
      }
    }

    // Apply physical kart-width clearance masking across adjacent rays so bots don't clip doorframes!
    for (let i = 0; i < FAN_COUNT; i++) {
      const c = rawClearance[i]!
      const leftNeighbor = i > 0 ? rawClearance[i - 1]! : c
      const rightNeighbor = i < FAN_COUNT - 1 ? rawClearance[i + 1]! : c
      paddedClearance[i] = Math.min(c, leftNeighbor * 0.84 + 0.16, rightNeighbor * 0.84 + 0.16)
    }

    const centerIdx = Math.floor(FAN_COUNT / 2)
    state.lastFrontClearance = Math.min(rawClearance[centerIdx]!, paddedClearance[centerIdx]!)

    // Check direct line-of-sight to goal (tilted along the staircase slope when climbing!)
    let hasGoalLos = false
    const losCheckDist = Math.min(distToTarget, 9.5)
    if (losCheckDist > 0.6) {
      candDir.set(toTarget.x, raySlopeY, toTarget.z).normalize()
      rayEnd.copy(rayOrigin).addScaledVector(candDir, losCheckDist)
      const losHit = castCameraSegment(rayOrigin, rayEnd, solidColliders, courseMeshes, rapierCtx, 0.12)
      hasGoalLos = !losHit || losHit.normal.y >= 0.34
    }

    let bestScore = -Infinity
    let bestAngle = 0
    const goalAngle = Math.atan2(-botRight.dot(toTarget), botForward.dot(toTarget))

    for (let i = 0; i < FAN_COUNT; i++) {
      const ang = FAN_ANGLES_RAD[i]!
      const clear = paddedClearance[i]!
      const rawC = rawClearance[i]!

      tmpQuatRot.setFromAxisAngle(UP, ang)
      candDir.copy(botForward).applyQuaternion(tmpQuatRot).normalize()

      const align = candDir.dot(toTarget) // -1..+1
      const interest = 0.5 + 0.5 * align // 0..1

      let score: number
      if (rawC < 0.22) {
        // Wall right in front of this ray — reject strongly!
        score = rawC * 0.12
      } else {
        // Reward open gaps (doorways!) aligned with the goal
        const gapWeight = hasGoalLos ? 0.62 : 0.95
        const clearFactor = Math.pow(clear, gapWeight)
        const goalBonus = Math.pow(interest, hasGoalLos ? 1.8 : 1.35)
        // Mild anti-oscillation preference for smooth steering
        const straightBias = (1 - Math.abs(ang) / 1.65) * 0.06
        score = (0.18 + 0.82 * goalBonus) * clearFactor + straightBias
      }

      if (score > bestScore) {
        bestScore = score
        bestAngle = ang
      }
    }

    // If the goal is sharply behind us (> 95° off nose), blend in strong turn toward the goal side
    if (Math.abs(goalAngle) > 1.62 && state.lastFrontClearance > 0.35) {
      const turnDir = goalAngle >= 0 ? 1 : -1
      bestAngle = turnDir * 1.35
    } else if (hasGoalLos && Math.abs(goalAngle) < 0.55 && state.lastFrontClearance > 0.45) {
      // Crystal clear line of sight straight through the doorway: precision-blend toward exact goal center!
      bestAngle = bestAngle * 0.35 + goalAngle * 0.65
    }

    state.lastContextAngle = bestAngle
  }

  // 5. Smooth steering & doorway cornering speed modulation
  const desiredSteer = Math.max(-1, Math.min(1, state.lastContextAngle * 1.45))
  state.smoothedSteer += (desiredSteer - state.smoothedSteer) * (1 - Math.exp(-15 * dt))

  const steerMag = Math.abs(state.smoothedSteer)
  const angleMag = Math.abs(state.lastContextAngle)
  const frontBlocked = Math.max(0, 1 - state.lastFrontClearance)

  // Slow down smoothly for tight 90° indoor doorways & floor drop holes (so bots drop in cleanly instead of overshooting!)
  const dropApproachSlowdown = isDropHole && distToTarget < 9.5 ? 0.56 : 1
  const cornerSlowdown = isClimbing
    ? Math.max(0.68, 1 - Math.min(0.28, angleMag * 0.22))
    : Math.min(
        dropApproachSlowdown,
        1
        - Math.min(0.42, angleMag * 0.32)
        - Math.min(0.28, frontBlocked * 0.36)
        - (wp.isDoorway && distToTarget < 7.5 ? wp.turnSharpness * 0.22 : 0)
      )

  const climbSpeedMult = isClimbing ? 1.15 : 1
  const effectiveMaxSpeed =
    (maxSpeed * skill * rubberBandMult * climbSpeedMult * Math.max(0.32, cornerSlowdown) + boostBonusSpeed) *
    speedMultiplier

  const accelRate = effectiveMaxSpeed > forwardSpeed ? acceleration * (isClimbing ? 1.15 : 0.78) : acceleration * 1.35
  const nextForwardSpeed =
    forwardSpeed +
    Math.max(-accelRate * dt, Math.min(accelRate * dt, effectiveMaxSpeed - forwardSpeed))

  // Crisp lateral grip so bots track cleanly through narrow doorways without drifting wide into frames
  const latSpeed = rawVel.x * botRight.x + rawVel.z * botRight.z
  const dampedLat = latSpeed * Math.exp(-13 * dt)

  // Only damp accidental baseboard pop on flat floors — NEVER clamp upward velocity while climbing stairs!
  const clampedVy = !isClimbing && !isDescending && rawVel.y > 3.2 ? 2.2 : rawVel.y

  body.setLinvel(
    {
      x: botForward.x * nextForwardSpeed + botRight.x * dampedLat,
      y: clampedVy,
      z: botForward.z * nextForwardSpeed + botRight.z * dampedLat
    },
    true
  )

  // Responsive yaw rate (stronger at low cornering speeds so bots pivot cleanly into 90° doors)
  const lowSpeedTurnBoost = horizSpeed < 10 ? 1.35 : 1.15
  const yawRate = state.smoothedSteer * turnSpeed * lowSpeedTurnBoost * (1 + steerMag * 0.15)
  body.setAngvel({ x: 0, y: yawRate, z: 0 }, true)

  return {
    forwardSpeed: nextForwardSpeed,
    steer: state.smoothedSteer,
    accel: effectiveMaxSpeed > forwardSpeed + 0.5 ? 1 : 0
  }
}
