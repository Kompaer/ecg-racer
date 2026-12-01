import * as THREE from 'three'
import { loadGltf } from '~/utils/gltfCache'
import type { CourseColliderEntry, CourseMeshEntry, TransformData } from '~/types/course'

export interface CameraRayHit {
  /** Fraction [0..1] along the segment from pivot to desiredPos. */
  fraction: number
  /** Distance from pivot in world units. */
  distance: number
  /** World-space surface normal at the impact point (always oriented to oppose the ray). */
  normal: THREE.Vector3
}

export interface RapierRayIntersectionLike {
  /** Rapier 0.19+ time-of-impact distance along ray. */
  timeOfImpact?: number
  /** Rapier 0.12 time-of-impact distance along ray. */
  toi?: number
  normal: { x: number, y: number, z: number }
}

export interface RapierCameraQueryContext {
  rapier: {
    Ray: new (
      origin: { x: number, y: number, z: number },
      dir: { x: number, y: number, z: number }
    ) => unknown
    QueryFilterFlags?: {
      ONLY_FIXED?: number
    }
  } | null | undefined
  world: {
    castRayAndGetNormal: (
      ray: unknown,
      maxToi: number,
      solid: boolean,
      filterFlags?: number
    ) => RapierRayIntersectionLike | null
    intersectionsWithRay?: (
      ray: unknown,
      maxToi: number,
      solid: boolean,
      callback: (hit: RapierRayIntersectionLike) => boolean,
      filterFlags?: number
    ) => void
  } | null | undefined
}

const tmpOriginLocal = new THREE.Vector3()
const tmpTargetLocal = new THREE.Vector3()
const tmpDeltaLocal = new THREE.Vector3()
const tmpCenter = new THREE.Vector3()
const tmpQuat = new THREE.Quaternion()
const tmpInvQuat = new THREE.Quaternion()
const tmpLocalNormal = new THREE.Vector3()
const tmpRayDir = new THREE.Vector3()
const tmpWhiskerTarget = new THREE.Vector3()
const tmpWhiskerDir = new THREE.Vector3()
const tmpRight = new THREE.Vector3()
const tmpUp = new THREE.Vector3()
const tmpBestNormal = new THREE.Vector3()
const tmpNormalMatrix = new THREE.Matrix3()
const tmpLowTarget = new THREE.Vector3()
const tmpLowOffset = new THREE.Vector3()

const threeRaycaster = new THREE.Raycaster()
const doubleSidedColliderMaterial = new THREE.MeshBasicMaterial({
  side: THREE.DoubleSide
})

/**
 * Cache of cloned Three.js scenes for custom mesh colliders (`col.type === 'mesh'`),
 * keyed by the trimmed GLTF file URL.
 */
const customMeshColliderCache = new Map<string, THREE.Group>()
const customMeshLoadingSet = new Set<string>()

function getOrLoadCustomColliderGroup(fileUrl: string): THREE.Group | null {
  const key = fileUrl.trim()
  if (!key) return null

  const existing = customMeshColliderCache.get(key)
  if (existing) return existing

  if (!customMeshLoadingSet.has(key)) {
    customMeshLoadingSet.add(key)
    loadGltf(key)
      .then((gltf) => {
        const clone = gltf.scene.clone(true)
        clone.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.material = doubleSidedColliderMaterial
            if (child.geometry && !child.geometry.boundingSphere) {
              child.geometry.computeBoundingSphere()
            }
            if (child.geometry && !child.geometry.boundingBox) {
              child.geometry.computeBoundingBox()
            }
          }
        })
        const wrapper = new THREE.Group()
        wrapper.add(clone)
        customMeshColliderCache.set(key, wrapper)
      })
      .catch(() => {
        customMeshLoadingSet.delete(key)
      })
  }

  return null
}

/**
 * Pre-warms custom mesh collider Three.js objects for a course so they are ready immediately.
 */
export function warmCustomMeshColliders(colliders: CourseColliderEntry[]): void {
  for (const col of colliders) {
    if (col.type === 'mesh' && col.file && col.file.trim()) {
      getOrLoadCustomColliderGroup(col.file)
    }
  }
}

/**
 * Analytical sphere-padded ray test against an oriented box (OBB) defined by `transform`.
 * Returns the earliest valid hit fraction in [0, 1] along `origin -> target`, or null.
 */
function castSegmentAgainstTransformBox(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  transform: TransformData,
  cameraRadius: number,
  outNormal: THREE.Vector3
): number | null {
  tmpCenter.set(transform.pos[0], transform.pos[1], transform.pos[2])
  tmpQuat.set(transform.rot[0], transform.rot[1], transform.rot[2], transform.rot[3])
  tmpInvQuat.copy(tmpQuat).invert()

  tmpOriginLocal.copy(origin).sub(tmpCenter).applyQuaternion(tmpInvQuat)
  tmpTargetLocal.copy(target).sub(tmpCenter).applyQuaternion(tmpInvQuat)
  tmpDeltaLocal.copy(tmpTargetLocal).sub(tmpOriginLocal)

  const hx = Math.max(0.02, Math.abs(transform.scale[0]) * 0.5)
  const hy = Math.max(0.02, Math.abs(transform.scale[1]) * 0.5)
  const hz = Math.max(0.02, Math.abs(transform.scale[2]) * 0.5)

  // Signed distance outside the unpadded box on each axis
  const distOutX = Math.abs(tmpOriginLocal.x) - hx
  const distOutY = Math.abs(tmpOriginLocal.y) - hy
  const distOutZ = Math.abs(tmpOriginLocal.z) - hz
  const maxDistOut = Math.max(distOutX, distOutY, distOutZ)

  // If the pivot itself is inside a hollow box, stop before exiting its inner boundary
  if (maxDistOut <= 0) {
    let uExit = 1.0
    let exitAxis: 'x' | 'y' | 'z' = 'y'
    let exitSign = -1

    const axes: Array<['x' | 'y' | 'z', number, number, number]> = [
      ['x', tmpOriginLocal.x, tmpDeltaLocal.x, Math.max(0.05, hx - cameraRadius)],
      ['y', tmpOriginLocal.y, tmpDeltaLocal.y, Math.max(0.05, hy - cameraRadius)],
      ['z', tmpOriginLocal.z, tmpDeltaLocal.z, Math.max(0.05, hz - cameraRadius)]
    ]

    for (const [axis, o, d, h] of axes) {
      if (Math.abs(d) < 1e-6) continue
      const u = d > 0 ? (h - o) / d : (-h - o) / d
      if (u >= 0 && u < uExit) {
        uExit = u
        exitAxis = axis
        exitSign = d > 0 ? -1 : 1
      }
    }

    if (uExit < 1.0) {
      tmpLocalNormal.set(
        exitAxis === 'x' ? exitSign : 0,
        exitAxis === 'y' ? exitSign : 0,
        exitAxis === 'z' ? exitSign : 0
      )
      outNormal.copy(tmpLocalNormal).applyQuaternion(tmpQuat).normalize()
      return Math.max(0, uExit)
    }
    return null
  }

  // Clamp effective padding so the ray origin is strictly outside the padded OBB
  const pad = Math.min(cameraRadius, Math.max(0.02, maxDistOut - 0.02))
  const px = hx + pad
  const py = hy + pad
  const pz = hz + pad

  let uMin = 0.0
  let uMax = 1.0
  let hitAxis: 'x' | 'y' | 'z' = 'y'
  let hitSign = 1

  const slabs: Array<['x' | 'y' | 'z', number, number, number]> = [
    ['x', tmpOriginLocal.x, tmpDeltaLocal.x, px],
    ['y', tmpOriginLocal.y, tmpDeltaLocal.y, py],
    ['z', tmpOriginLocal.z, tmpDeltaLocal.z, pz]
  ]

  for (const [axis, o, d, bound] of slabs) {
    if (Math.abs(d) < 1e-7) {
      if (o < -bound || o > bound) return null
    } else {
      const invD = 1 / d
      let u1 = (-bound - o) * invD
      let u2 = (bound - o) * invD
      let sign = -1
      if (u1 > u2) {
        const tmp = u1
        u1 = u2
        u2 = tmp
        sign = 1
      }
      if (u1 > uMin) {
        uMin = u1
        hitAxis = axis
        hitSign = sign
      }
      if (u2 < uMax) {
        uMax = u2
      }
      if (uMin > uMax) return null
    }
  }

  if (uMin < 0 || uMin > 1) return null

  tmpLocalNormal.set(
    hitAxis === 'x' ? hitSign : 0,
    hitAxis === 'y' ? hitSign : 0,
    hitAxis === 'z' ? hitSign : 0
  )
  outNormal.copy(tmpLocalNormal).applyQuaternion(tmpQuat).normalize()
  return uMin
}

/**
 * Casts a single ray `origin -> origin + dir * dist` against Rapier fixed colliders
 * and returns the earliest hit fraction [0..1] (with pullback) and world normal opposing `dir`.
 */
function castRayAgainstRapierFixed(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  dist: number,
  pullbackRadius: number,
  rapierCtx: RapierCameraQueryContext | undefined,
  ignoreGroundNormal: boolean,
  outNormal: THREE.Vector3
): number | null {
  const RAPIER = rapierCtx?.rapier
  const world = rapierCtx?.world
  if (!RAPIER || !world || dist < 1e-4) return null

  try {
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z }
    )
    // QueryFilterFlags.ONLY_FIXED === 6 in Rapier
    const filterFlags = RAPIER.QueryFilterFlags?.ONLY_FIXED ?? 6

    let bestFrac: number | null = null

    const processHit = (hit: RapierRayIntersectionLike | null | undefined) => {
      if (!hit) return
      const hitToi = typeof hit.timeOfImpact === 'number'
        ? hit.timeOfImpact
        : hit.toi
      if (typeof hitToi !== 'number' || hitToi < 0 || hitToi > dist) return

      let nx = hit.normal.x
      let ny = hit.normal.y
      let nz = hit.normal.z
      const len = Math.hypot(nx, ny, nz)
      if (len < 1e-5) return
      nx /= len
      ny /= len
      nz /= len

      // Always orient normal to oppose the ray direction (handles backfaces / inverted scale trimeshes)
      const dot = dir.x * nx + dir.y * ny + dir.z * nz
      if (dot > 0) {
        nx = -nx
        ny = -ny
        nz = -nz
      }

      if (ignoreGroundNormal && ny > 0.72) return

      const cosAngle = Math.max(0.25, Math.abs(dot))
      const pullback = pullbackRadius / cosAngle
      const safeDist = Math.max(0, hitToi - pullback)
      const frac = safeDist / dist

      if (bestFrac === null || frac < bestFrac) {
        bestFrac = frac
        outNormal.set(nx, ny, nz)
      }
    }

    if (typeof world.intersectionsWithRay === 'function') {
      world.intersectionsWithRay(
        ray,
        dist,
        false,
        (hit) => {
          processHit(hit)
          return true
        },
        filterFlags
      )
    } else {
      const hit = world.castRayAndGetNormal(ray, dist, false, filterFlags)
      processHit(hit)
    }

    return bestFrac
  } catch {
    return null
  }
}

/**
 * Casts a single ray `origin -> origin + dir * dist` against custom GLTF mesh colliders
 * (`col.type === 'mesh'`) using Three.js `Raycaster` with double-sided materials.
 */
function castRayAgainstCustomMeshColliders(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  dist: number,
  pullbackRadius: number,
  solidColliders: CourseColliderEntry[],
  ignoreGroundNormal: boolean,
  outNormal: THREE.Vector3
): number | null {
  if (dist < 1e-4) return null

  let bestFrac: number | null = null

  threeRaycaster.set(origin, dir)
  threeRaycaster.near = 0
  threeRaycaster.far = dist

  for (const col of solidColliders) {
    if (col.type !== 'mesh' || !col.file) continue
    const group = getOrLoadCustomColliderGroup(col.file)
    if (!group) continue

    const [px, py, pz] = col.transform.pos
    const [qx, qy, qz, qw] = col.transform.rot
    const sx = Math.max(0.05, Math.abs(col.transform.scale[0]))
    const sy = Math.max(0.05, Math.abs(col.transform.scale[1]))
    const sz = Math.max(0.05, Math.abs(col.transform.scale[2]))

    group.position.set(px, py, pz)
    group.quaternion.set(qx, qy, qz, qw)
    group.scale.set(sx, sy, sz)
    group.updateMatrixWorld(true)

    const intersections = threeRaycaster.intersectObject(group, true)
    for (const hit of intersections) {
      if (hit.distance < 0 || hit.distance > dist) continue

      let nx = -dir.x
      let ny = -dir.y
      let nz = -dir.z

      if (hit.face) {
        tmpNormalMatrix.getNormalMatrix(hit.object.matrixWorld)
        tmpLocalNormal.copy(hit.face.normal).applyMatrix3(tmpNormalMatrix).normalize()
        nx = tmpLocalNormal.x
        ny = tmpLocalNormal.y
        nz = tmpLocalNormal.z
      }

      // Always orient normal to oppose the camera ray
      const dot = dir.x * nx + dir.y * ny + dir.z * nz
      if (dot > 0) {
        nx = -nx
        ny = -ny
        nz = -nz
      }

      if (ignoreGroundNormal && ny > 0.72) continue

      const cosAngle = Math.max(0.25, Math.abs(dot))
      const pullback = pullbackRadius / cosAngle
      const safeDist = Math.max(0, hit.distance - pullback)
      const frac = safeDist / dist

      if (bestFrac === null || frac < bestFrac) {
        bestFrac = frac
        outNormal.set(nx, ny, nz)
      }
      // intersectObject returns hits sorted by distance ascending
      break
    }
  }

  return bestFrac
}

/**
 * Casts a camera segment `pivot -> target` against all solid course colliders
 * (including custom GLTF mesh colliders), overhead primitive course meshes,
 * and the Rapier fixed collider world.
 */
export function castCameraSegment(
  pivot: THREE.Vector3,
  target: THREE.Vector3,
  solidColliders: CourseColliderEntry[],
  courseMeshes: CourseMeshEntry[],
  rapierCtx?: RapierCameraQueryContext,
  cameraRadius = 0.45
): CameraRayHit | null {
  tmpRayDir.copy(target).sub(pivot)
  const totalDist = tmpRayDir.length()
  if (totalDist < 1e-4) return null
  tmpRayDir.divideScalar(totalDist)

  let bestFraction = 1.0
  const hitNormal = new THREE.Vector3(0, 1, 0)

  // 1a. Primary center ray against Rapier fixed colliders (handles all fixed colliders & trimeshes)
  const rapierCenterFrac = castRayAgainstRapierFixed(
    pivot,
    tmpRayDir,
    totalDist,
    cameraRadius,
    rapierCtx,
    false,
    tmpBestNormal
  )
  if (rapierCenterFrac !== null && rapierCenterFrac < bestFraction) {
    bestFraction = rapierCenterFrac
    hitNormal.copy(tmpBestNormal)
  }

  // 1b. Primary center ray against Three.js custom mesh colliders (`col.type === 'mesh'`)
  const meshCenterFrac = castRayAgainstCustomMeshColliders(
    pivot,
    tmpRayDir,
    totalDist,
    cameraRadius,
    solidColliders,
    false,
    tmpBestNormal
  )
  if (meshCenterFrac !== null && meshCenterFrac < bestFraction) {
    bestFraction = meshCenterFrac
    hitNormal.copy(tmpBestNormal)
  }

  // 1c. Whisker rays (left, right, up) around target to give the camera a thickness envelope
  // against custom mesh walls and tunnel ceilings at grazing angles
  if (totalDist > 0.5) {
    tmpUp.set(0, 1, 0)
    tmpRight.crossVectors(tmpRayDir, tmpUp)
    if (tmpRight.lengthSq() < 1e-4) {
      tmpRight.set(1, 0, 0)
    } else {
      tmpRight.normalize()
    }
    tmpUp.crossVectors(tmpRight, tmpRayDir).normalize()

    const whiskerRadius = cameraRadius * 0.7
    const whiskerOffsets: Array<[number, number]> = [
      [-whiskerRadius, 0],
      [whiskerRadius, 0],
      [0, whiskerRadius]
    ]

    for (const [rx, ry] of whiskerOffsets) {
      tmpWhiskerTarget
        .copy(target)
        .addScaledVector(tmpRight, rx)
        .addScaledVector(tmpUp, ry)
      tmpWhiskerDir.copy(tmpWhiskerTarget).sub(pivot)
      const whiskerDist = tmpWhiskerDir.length()
      if (whiskerDist < 1e-4) continue
      tmpWhiskerDir.divideScalar(whiskerDist)

      const rFrac = castRayAgainstRapierFixed(
        pivot,
        tmpWhiskerDir,
        whiskerDist,
        cameraRadius * 0.35,
        rapierCtx,
        true,
        tmpBestNormal
      )
      if (rFrac !== null && rFrac < bestFraction) {
        bestFraction = rFrac
        hitNormal.copy(tmpBestNormal)
      }

      const mFrac = castRayAgainstCustomMeshColliders(
        pivot,
        tmpWhiskerDir,
        whiskerDist,
        cameraRadius * 0.35,
        solidColliders,
        true,
        tmpBestNormal
      )
      if (mFrac !== null && mFrac < bestFraction) {
        bestFraction = mFrac
        hitNormal.copy(tmpBestNormal)
      }
    }
  }

  // 2. Analytical sphere-padded OBB check against non-mesh solid course colliders
  for (const col of solidColliders) {
    if (col.type === 'mesh') continue
    const frac = castSegmentAgainstTransformBox(
      pivot,
      target,
      col.transform,
      cameraRadius,
      tmpBestNormal
    )
    if (frac !== null && frac < bestFraction) {
      bestFraction = frac
      hitNormal.copy(tmpBestNormal)
    }
  }

  // 3. Analytical check against non-ground primitive course meshes (tunnel arches, roofs, pillars)
  for (const mesh of courseMeshes) {
    if (mesh.file && mesh.file.trim().length > 0) continue
    const topY = mesh.transform.pos[1] + Math.abs(mesh.transform.scale[1]) * 0.5
    // Skip flat ground / road decals that lie below the camera pivot height
    if (topY <= pivot.y - 0.1) continue

    const frac = castSegmentAgainstTransformBox(
      pivot,
      target,
      mesh.transform,
      cameraRadius,
      tmpBestNormal
    )
    if (frac !== null && frac < bestFraction) {
      bestFraction = frac
      hitNormal.copy(tmpBestNormal)
    }
  }

  if (bestFraction >= 1.0) return null

  return {
    fraction: Math.max(0, bestFraction),
    distance: Math.max(0, bestFraction * totalDist),
    normal: hitNormal
  }
}

/**
 * Computes a collision-safe desired camera position.
 * If a low tunnel ceiling blocks the standard high camera angle, automatically blends
 * toward a lower tunnel camera angle that stays underneath the ceiling.
 */
export function computeSafeCameraTarget(
  carPosition: THREE.Vector3,
  carQuaternion: THREE.Quaternion,
  pivot: THREE.Vector3,
  idealPos: THREE.Vector3,
  solidColliders: CourseColliderEntry[],
  courseMeshes: CourseMeshEntry[],
  rapierCtx: RapierCameraQueryContext | undefined,
  outTarget: THREE.Vector3,
  cameraRadius = 0.45,
  minDistance = 1.15
): boolean {
  const primaryHit = castCameraSegment(
    pivot,
    idealPos,
    solidColliders,
    courseMeshes,
    rapierCtx,
    cameraRadius
  )

  if (!primaryHit) {
    outTarget.copy(idealPos)
    return false
  }

  const clampedPrimaryDist = Math.max(minDistance, primaryHit.distance)
  outTarget.copy(idealPos).sub(pivot).setLength(clampedPrimaryDist).add(pivot)

  // If the camera hit a tunnel ceiling / overhang (downward-facing normal),
  // test a lower camera angle inside the tunnel so the camera can see behind the kart
  // without clipping above the tunnel roof.
  if (primaryHit.normal.y < -0.35) {
    tmpLowOffset.set(0, 2.1, 8.2).applyQuaternion(carQuaternion)
    tmpLowTarget.copy(carPosition).add(tmpLowOffset)

    const lowHit = castCameraSegment(
      pivot,
      tmpLowTarget,
      solidColliders,
      courseMeshes,
      rapierCtx,
      cameraRadius
    )
    const lowTotalDist = pivot.distanceTo(tmpLowTarget)
    const safeLowDist = lowHit ? Math.max(minDistance, lowHit.distance) : lowTotalDist

    if (safeLowDist > clampedPrimaryDist + 0.6) {
      outTarget.copy(tmpLowTarget).sub(pivot).setLength(safeLowDist).add(pivot)
    }
  }

  return true
}
