import * as THREE from 'three'
import { getUserSettingsSnapshot } from '~/composables/useUserSettings'
import {
  castCameraSegment,
  computeSafeCameraTarget
} from '~/utils/cameraCollision'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'
import type {
  CourseColliderEntry,
  CourseMeshEntry,
  SurfaceType
} from '~/types/course'

export interface FollowCameraState {
  currentPos: THREE.Vector3
  currentLookAt: THREE.Vector3
  initialized: boolean
  trauma: number
  fov: number
  roll: number
  driftSwing: number
  boostPullback: number
}

export function createFollowCameraState(
  initialPos: [number, number, number] = [0, 10, 15],
  initialLookAt: [number, number, number] = [0, 0, 0],
  baseFov = 58
): FollowCameraState {
  return {
    currentPos: new THREE.Vector3(...initialPos),
    currentLookAt: new THREE.Vector3(...initialLookAt),
    initialized: false,
    trauma: 0,
    fov: baseFov,
    roll: 0,
    driftSwing: 0,
    boostPullback: 0
  }
}

export interface FollowCameraStepParams {
  camera: THREE.Camera
  state: FollowCameraState
  carPos: { x: number, y: number, z: number }
  carRot: { x: number, y: number, z: number, w: number }
  carVel: { x: number, y: number, z: number }
  steerInput: number
  driftDir: -1 | 0 | 1
  isBoosting: boolean
  activeSurface: SurfaceType
  maxBaseSpeed: number
  dt: number
  shakeClock: number
  shakePhaseOffset?: number
  baseFov?: number
  solidColliders: CourseColliderEntry[]
  courseMeshes: CourseMeshEntry[]
  rapierCtx?: RapierCameraQueryContext
}

// Reusable scratch vectors (zero per-frame GC across 1-4 cameras)
const BASE_CAMERA_OFFSET = new THREE.Vector3(0, 4.85, 9.8)
const BASE_LOOK_AT_OFFSET = new THREE.Vector3(0, 1.15, -3.8)
const scratchDynamicOffset = new THREE.Vector3()
const scratchPivot = new THREE.Vector3()
const scratchDesiredPos = new THREE.Vector3()
const scratchSafePos = new THREE.Vector3()
const scratchDesiredLook = new THREE.Vector3()
const scratchFinalPos = new THREE.Vector3()
const scratchFinalLook = new THREE.Vector3()
const scratchCarPos = new THREE.Vector3()
const scratchCarQuat = new THREE.Quaternion()
const scratchForward = new THREE.Vector3()
const scratchRight = new THREE.Vector3()

/**
 * Shared arcade chase-camera solver (used by both single-player/online & 2-4P splitscreen).
 * Returns the kart's signed forward speed so callers can drive wheel/motion visuals without recomputing.
 */
export function updateArcadeFollowCamera(params: FollowCameraStepParams): number {
  const {
    camera,
    state,
    carPos,
    carRot,
    carVel,
    steerInput,
    driftDir,
    isBoosting,
    activeSurface,
    maxBaseSpeed,
    dt,
    shakeClock,
    shakePhaseOffset = 0,
    baseFov = 58,
    solidColliders,
    courseMeshes,
    rapierCtx
  } = params

  scratchCarPos.set(carPos.x, carPos.y, carPos.z)
  scratchCarQuat.set(carRot.x, carRot.y, carRot.z, carRot.w)
  scratchForward.set(0, 0, -1).applyQuaternion(scratchCarQuat).normalize()
  scratchRight.set(1, 0, 0).applyQuaternion(scratchCarQuat).normalize()

  const forwardSpeed
    = carVel.x * scratchForward.x
      + carVel.y * scratchForward.y
      + carVel.z * scratchForward.z

  const speedNorm = Math.min(1.5, Math.abs(forwardSpeed) / Math.max(1, maxBaseSpeed))

  // Smooth drift apex peek & boost pullback
  const targetDriftSwing = driftDir * 1.12 + steerInput * 0.44 * Math.min(1, speedNorm)
  const targetBoostPullback = isBoosting ? 1.12 : Math.min(0.62, speedNorm * 0.44)
  state.driftSwing += (targetDriftSwing - state.driftSwing) * (1 - Math.exp(-5.5 * dt))
  state.boostPullback += (targetBoostPullback - state.boostPullback) * (1 - Math.exp(-6.5 * dt))

  scratchDynamicOffset.set(
    BASE_CAMERA_OFFSET.x + state.driftSwing,
    BASE_CAMERA_OFFSET.y - (isBoosting ? 0.34 : 0),
    BASE_CAMERA_OFFSET.z + state.boostPullback
  )

  scratchPivot.set(carPos.x, carPos.y + 1.15, carPos.z)
  scratchDesiredPos.copy(scratchDynamicOffset).applyQuaternion(scratchCarQuat).add(scratchCarPos)
  scratchDesiredLook.copy(BASE_LOOK_AT_OFFSET).applyQuaternion(scratchCarQuat).add(scratchCarPos)

  const wasObstructed = computeSafeCameraTarget(
    scratchCarPos,
    scratchCarQuat,
    scratchPivot,
    scratchDesiredPos,
    solidColliders,
    courseMeshes,
    rapierCtx,
    scratchSafePos
  )

  // Decay trauma & blend subtle speed/boost/offroad rumble (scaled by user Camera Shake setting)
  const userSettings = getUserSettingsSnapshot()
  state.trauma = Math.max(0, state.trauma - dt * 2.1)
  const offroadRumble = activeSurface === 'offroad' && speedNorm > 0.25
    ? 0.27 * Math.min(1, speedNorm)
    : 0
  const boostRumble = isBoosting ? 0.26 : 0
  const highSpeedRumble = speedNorm > 0.85 ? (speedNorm - 0.85) * 0.14 : 0
  const totalTrauma = Math.min(1, Math.max(state.trauma, offroadRumble, boostRumble, highSpeedRumble))
  const shakeAmt = totalTrauma * totalTrauma * userSettings.cameraShake

  if (!state.initialized) {
    state.currentPos.copy(scratchSafePos)
    state.currentLookAt.copy(scratchDesiredLook)
    state.initialized = true
  } else {
    const currentDist = scratchPivot.distanceTo(state.currentPos)
    const safeDist = scratchPivot.distanceTo(scratchSafePos)
    const posRate = wasObstructed || safeDist < currentDist - 0.05 ? 28 : 8.2
    state.currentPos.lerp(scratchSafePos, 1 - Math.exp(-posRate * dt))
    state.currentLookAt.lerp(scratchDesiredLook, 1 - Math.exp(-15 * dt))

    const postLerpHit = castCameraSegment(
      scratchPivot,
      state.currentPos,
      solidColliders,
      courseMeshes,
      rapierCtx
    )
    if (postLerpHit) {
      const clampedDist = Math.max(1.15, postLerpHit.distance)
      state.currentPos.sub(scratchPivot).setLength(clampedDist).add(scratchPivot)
    }
  }

  scratchFinalPos.copy(state.currentPos)
  scratchFinalLook.copy(state.currentLookAt)

  if (shakeAmt > 0.001) {
    const posShakeScale = wasObstructed ? 0.06 : 0.25
    const shakeX = (Math.sin(shakeClock * 53.7 + shakePhaseOffset) * 0.6 + Math.cos(shakeClock * 31.3) * 0.4) * shakeAmt
    const shakeY = (Math.cos(shakeClock * 47.1 + shakePhaseOffset) * 0.6 + Math.sin(shakeClock * 23.9) * 0.4) * shakeAmt
    scratchFinalPos.addScaledVector(scratchRight, shakeX * posShakeScale)
    scratchFinalPos.y += shakeY * posShakeScale * 0.8
    scratchFinalLook.addScaledVector(scratchRight, shakeX * 0.46)
    scratchFinalLook.y += shakeY * 0.35
  }

  camera.position.copy(scratchFinalPos)
  camera.lookAt(scratchFinalLook)

  // Dutch-tilt roll into turns & drifts
  const targetRoll = (-steerInput * 0.042 * Math.min(1, speedNorm)) - (driftDir * 0.044)
  state.roll += (targetRoll - state.roll) * (1 - Math.exp(-8 * dt))
  const shakeRoll = shakeAmt > 0.001 ? Math.sin(shakeClock * 61.3 + shakePhaseOffset) * shakeAmt * 0.03 : 0
  camera.rotateZ(state.roll + shakeRoll)

  // Dynamic speed & boost FOV (with optional +10° Wide FOV user preset)
  const fovBonus = userSettings.cameraFov === 'wide' ? 10 : 0
  const targetFov = baseFov + fovBonus + Math.min(1, speedNorm) * 11 + (isBoosting ? 12.5 : 0) + (driftDir !== 0 ? 2.5 : 0)
  const fovRate = targetFov > state.fov ? 10 : 5.5
  state.fov += (targetFov - state.fov) * (1 - Math.exp(-fovRate * dt))
  if (camera instanceof THREE.PerspectiveCamera) {
    if (Math.abs(camera.fov - state.fov) > 0.03) {
      camera.fov = state.fov
      camera.updateProjectionMatrix()
    }
  }

  return forwardSpeed
}

function unwrapMaybeRef<T>(val: unknown): T | null {
  if (!val || typeof val !== 'object') return null
  if ('value' in (val as Record<string, unknown>)) {
    return ((val as { value: T | null }).value) ?? null
  }
  return val as T
}

/** Extracts the active Rapier world & module from either a direct callback or component ref. */
export function resolveRapierCameraContext(
  directCtx: RapierCameraQueryContext | null,
  physicsRef: Record<string, unknown> | null
): RapierCameraQueryContext | undefined {
  if (directCtx?.rapier && directCtx?.world) {
    return directCtx
  }
  if (!physicsRef) return undefined
  return {
    rapier: unwrapMaybeRef<RapierCameraQueryContext['rapier']>(physicsRef.rapier),
    world: unwrapMaybeRef<RapierCameraQueryContext['world']>(physicsRef.world)
  }
}
