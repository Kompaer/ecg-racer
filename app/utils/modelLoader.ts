import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const gltfCache = new Map<string, Promise<THREE.Group>>()
let loaderInstance: GLTFLoader | null = null

function getLoader(): GLTFLoader {
  if (!loaderInstance) {
    loaderInstance = new GLTFLoader()
  }
  return loaderInstance
}

/**
 * Loads a GLB model once and caches its root Group.
 */
export function loadCachedGLB(url: string): Promise<THREE.Group> {
  if (gltfCache.has(url)) {
    return gltfCache.get(url)!
  }

  const promise = new Promise<THREE.Group>((resolve, reject) => {
    getLoader().load(
      url,
      (gltf) => {
        const root = gltf.scene || new THREE.Group()
        // Normalize position so bottom-center is at (0, 0, 0) and longest horizontal axis is normalized
        const box = new THREE.Box3().setFromObject(root)
        if (!box.isEmpty()) {
          const center = new THREE.Vector3()
          box.getCenter(center)
          root.position.x -= center.x
          root.position.y -= box.min.y
          root.position.z -= center.z
        }
        const wrapper = new THREE.Group()
        wrapper.add(root)
        resolve(wrapper)
      },
      undefined,
      (err) => {
        console.warn(`Failed to load GLB ${url}:`, err)
        reject(err)
      }
    )
  })

  gltfCache.set(url, promise)
  return promise
}

/**
 * Clones a loaded GLB model and scales it so its max dimension matches `targetSize`.
 */
export async function getClonedModel(
  url: string,
  options?: {
    targetSize?: number
    rotationY?: number
    castShadow?: boolean
    receiveShadow?: boolean
    tintColor?: string
  }
): Promise<THREE.Group> {
  const base = await loadCachedGLB(url)
  const clone = base.clone(true)

  const castShadow = options?.castShadow ?? true
  const receiveShadow = options?.receiveShadow ?? true

  clone.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh
      mesh.castShadow = castShadow
      mesh.receiveShadow = receiveShadow
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(m => m.clone())
        } else {
          mesh.material = mesh.material.clone()
          if (options?.tintColor && (mesh.material as THREE.MeshStandardMaterial).color) {
            const stdMat = mesh.material as THREE.MeshStandardMaterial
            // Only tint bright/white body panels if requested
            const hsl = { h: 0, s: 0, l: 0 }
            stdMat.color.getHSL(hsl)
            if (hsl.l > 0.65 && hsl.s < 0.25) {
              stdMat.color.set(options.tintColor)
            }
          }
        }
      }
    }
  })

  if (options?.targetSize) {
    const box = new THREE.Box3().setFromObject(clone)
    const size = new THREE.Vector3()
    box.getSize(size)
    const maxDim = Math.max(size.x, size.y, size.z, 0.001)
    const scale = options.targetSize / maxDim
    clone.scale.setScalar(scale)
  }

  if (options?.rotationY !== undefined) {
    clone.rotation.y = options.rotationY
  }

  const container = new THREE.Group()
  container.add(clone)
  return container
}

/**
 * Preloads all core game GLB models in parallel.
 */
export function preloadAllGameModels() {
  if (typeof window === 'undefined') return
  const urls = [
    '/models/raceCarRed.glb',
    '/models/raceCarGreen.glb',
    '/models/raceCarOrange.glb',
    '/models/raceCarWhite.glb',
    '/models/vehicle-truck-red.glb',
    '/models/vehicle-truck-green.glb',
    '/models/vehicle-truck-yellow.glb',
    '/models/vehicle-truck-purple.glb',
    '/models/platformer/character.glb',
    '/models/treeLarge.glb',
    '/models/treeSmall.glb',
    '/models/tent.glb',
    '/models/pylon.glb',
    '/models/grandStandCovered.glb',
    '/models/overheadLights.glb',
    '/models/flagCheckers.glb',
    '/models/platformer/coin.glb',
    '/models/trophy.glb'
  ]
  urls.forEach((u) => {
    loadCachedGLB(u).catch(() => {})
  })
}
