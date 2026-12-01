import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

/**
 * Shared GLTF / texture cache so every model is downloaded and parsed only once,
 * no matter how many karts, avatars or editor instances use it.
 */

let sharedLoader: GLTFLoader | null = null
const gltfCache = new Map<string, Promise<GLTF>>()
const textureCache = new Map<string, Promise<THREE.Texture>>()

function getLoader(): GLTFLoader {
  if (sharedLoader) return sharedLoader
  const loader = new GLTFLoader()
  const draco = new DRACOLoader()
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
  loader.setDRACOLoader(draco)
  loader.setMeshoptDecoder(MeshoptDecoder)
  sharedLoader = loader
  return loader
}

export function loadGltf(url: string): Promise<GLTF> {
  const key = url.trim()
  const cached = gltfCache.get(key)
  if (cached) return cached

  const promise = new Promise<GLTF>((resolve, reject) => {
    getLoader().load(key, resolve, undefined, reject)
  })
  // Allow retry after failures
  promise.catch(() => gltfCache.delete(key))
  gltfCache.set(key, promise)
  return promise
}

/** Loads a texture for use on glTF materials (flipY=false, sRGB). */
export function loadGltfTexture(url: string): Promise<THREE.Texture> {
  const key = url.trim()
  const cached = textureCache.get(key)
  if (cached) return cached

  const promise = new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      key,
      (tex) => {
        tex.flipY = false
        tex.colorSpace = THREE.SRGBColorSpace
        tex.needsUpdate = true
        resolve(tex)
      },
      undefined,
      reject
    )
  })
  promise.catch(() => textureCache.delete(key))
  textureCache.set(key, promise)
  return promise
}

/** Preloads a list of model / texture URLs, ignoring individual failures. */
export async function preloadAssets(
  models: string[],
  textures: string[] = [],
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const uniqueModels = [...new Set(models.map(m => m.trim()).filter(Boolean))]
  const uniqueTextures = [...new Set(textures.map(t => t.trim()).filter(Boolean))]
  const total = uniqueModels.length + uniqueTextures.length
  let done = 0
  onProgress?.(done, total)

  const track = <T>(p: Promise<T>) =>
    p.catch(() => null).finally(() => {
      done += 1
      onProgress?.(done, total)
    })

  await Promise.all([
    ...uniqueModels.map(url => track(loadGltf(url))),
    ...uniqueTextures.map(url => track(loadGltfTexture(url)))
  ])
}
