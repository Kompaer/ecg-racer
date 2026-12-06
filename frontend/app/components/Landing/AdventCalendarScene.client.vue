<script setup lang="ts">
import { shallowRef, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTres, useLoop } from '@tresjs/core'

export type VaultPhase = 'ready' | 'intro' | 'doorOpening' | 'pinEntry' | 'unlocking' | 'revealed'

const props = defineProps<{
  phase: VaultPhase
  dialPulse: number
  errorPulse: number
}>()

const { scene, sizes } = useTres()
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const rootGroupRef = shallowRef<THREE.Group | null>(null)

// Door 7 placement in the 6x4 advent grid (authentic shuffled advent calendar layout)
const DOOR_COLS = 6
const DOOR_ROWS = 4
const COL_STEP = 1.14
const ROW_STEP = 1.14
const DOOR_W = 0.96
const DOOR_H = 0.96
const DOOR7_COL = 2
const DOOR7_ROW = 1
const DOOR7_X = (DOOR7_COL - 2.5) * COL_STEP // -0.57
const DOOR7_Y = (1.5 - DOOR7_ROW) * ROW_STEP // +0.57

const SHUFFLED_NUMBERS = [
  14, 3, 21, 9, 18, 5,
  24, 11, 7, 16, 2, 20,
  8, 19, 4, 23, 12, 1,
  17, 6, 15, 10, 22, 13
]

// Disposable resource tracking for clean unmount
const disposableGeos: THREE.BufferGeometry[] = []
const disposableMats: THREE.Material[] = []
const disposableTextures: THREE.CanvasTexture[] = []

function trackGeo<T extends THREE.BufferGeometry>(g: T): T {
  disposableGeos.push(g)
  return g
}
function trackMat<T extends THREE.Material>(m: T): T {
  disposableMats.push(m)
  return m
}
function trackTex(t: THREE.CanvasTexture): THREE.CanvasTexture {
  disposableTextures.push(t)
  return t
}

// Animated chalet & vault handles
const VAULT_ROOT_Z = -0.22
let door7Pivot: THREE.Group | null = null
let door7HaloMat: THREE.MeshBasicMaterial | null = null
let door7LockRing: THREE.Mesh | null = null
let door7LockRingMat: THREE.MeshBasicMaterial | null = null
let searchLightL: THREE.SpotLight | null = null
let searchLightR: THREE.SpotLight | null = null
let searchBeamL: THREE.Mesh | null = null
let searchBeamR: THREE.Mesh | null = null
let searchBeamMat: THREE.MeshBasicMaterial | null = null
let vaultDoorPivot: THREE.Group | null = null
let vaultWheel: THREE.Group | null = null
let vaultLedMat: THREE.MeshStandardMaterial | null = null
let vaultInnerLight: THREE.PointLight | null = null
let door7SpotLight: THREE.SpotLight | null = null
let vaultConeMat: THREE.MeshBasicMaterial | null = null
let vaultConeMesh: THREE.Mesh | null = null
let starTopMesh: THREE.Mesh | null = null
let candleLightL: THREE.PointLight | null = null
let candleLightR: THREE.PointLight | null = null
let backPortalSeal: THREE.Mesh | null = null

// Colossal 3D Hyperspace Racing Tunnel handles
const TUNNEL_LENGTH = 132
let tunnelGroup: THREE.Group | null = null
let tunnelBoostTex: THREE.CanvasTexture | null = null
let tunnelRiderLight: THREE.PointLight | null = null
let exitPortalRingA: THREE.Mesh | null = null
let exitPortalRingB: THREE.Mesh | null = null
let warpStreaksInst: THREE.InstancedMesh | null = null
const WARP_STREAK_COUNT = 460

interface TunnelArch {
  z: number
  neonMat: THREE.MeshBasicMaterial
  baseColor: THREE.Color
}
const tunnelArches: TunnelArch[] = []

interface BoostRing {
  mesh: THREE.Mesh
  z: number
  spinSpeed: number
  passed: boolean
}
const boostRings: BoostRing[] = []

interface WarpStreak {
  z: number
  angle: number
  radiusFrac: number
  speed: number
  len: number
}
const warpStreaks: WarpStreak[] = []

interface VaultBolt {
  mesh: THREE.Mesh
  restPos: THREE.Vector3
  retractDir: THREE.Vector3
  retracted: number
}
const vaultBolts: VaultBolt[] = []

interface FairyBulb {
  mat: THREE.MeshStandardMaterial
  phase: number
  baseIntensity: number
}
const fairyBulbs: FairyBulb[] = []

// Snow particles
let snowPoints: THREE.Points | null = null
let snowPositions: Float32Array | null = null
let snowSpeeds: Float32Array | null = null
const SNOW_COUNT = 260

// Vault unlock explosion sparks
let sparkPoints: THREE.Points | null = null
let sparkPositions: Float32Array | null = null
let sparkVelocities: Float32Array | null = null
let sparkMat: THREE.PointsMaterial | null = null
const SPARK_COUNT = 240
let sparksLaunched = false

// Reusable temp objects (zero per-frame GC)
const tmpMatrix = new THREE.Matrix4()
const tmpPos = new THREE.Vector3()
const tmpQuat = new THREE.Quaternion()
const tmpScale = new THREE.Vector3()
const tmpColor = new THREE.Color()
const whiteGoldColor = new THREE.Color('#fff7d6')
const winterBgColor = new THREE.Color('#070b15')
const tunnelBgColor = new THREE.Color('#0c0704')
const fogColorWork = new THREE.Color()

// Animation state
let elapsed = 0
let phaseElapsed = 0
let door7Angle = 0
let vaultDoorAngle = 0
let wheelAngle = 0
let wheelTargetOffset = 0
let wheelSpinVel = 0
let cameraShake = 0
let errorFlash = 0
let keyNudge = 0
let fovPunch = 0
let boltClunkTriggered = [false, false, false, false]
let titleDropTriggered = false
let lockOnTriggered = false
let doorBurstTriggered = false

const camPos = new THREE.Vector3(4.6, 3.5, 10.4)
const camLook = new THREE.Vector3(0.0, 1.4, 0)
const desiredCamPos = new THREE.Vector3()
const desiredCamLook = new THREE.Vector3()
const searchTargetL = new THREE.Vector3()
const searchTargetR = new THREE.Vector3()
let currentFov = 56
let currentRoll = -0.14

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return 1 - Math.pow(1 - c, 3)
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  const c1 = 1.45
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2)
}

/** Sweeping S-curve centerline for the 70-unit hyperspace racing tunnel (local to vaultRoot). */
function getTunnelOffset(localZ: number): { x: number, y: number, radius: number } {
  const dist = Math.max(0, -localZ)
  // Smooth flare from tiny vault opening (r = 0.54) into colossal stadium warp tunnel (r = 3.25)
  const flareT = Math.min(1, Math.max(0, (dist - 0.9) / 6.5))
  const radius = THREE.MathUtils.lerp(0.54, 3.25, easeInOutCubic(flareT))

  if (dist <= 3.5) {
    return { x: 0, y: 0, radius }
  }
  const d = dist - 3.5
  const ramp = Math.min(1, d / 9.0)
  const x = Math.sin(d * 0.105) * 2.65 * ramp
  const y = (Math.cos(d * 0.082) - 1) * 1.05 * ramp
  return { x, y, radius }
}

function createSoftGlowTexture(innerHex: string, outerHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30)
  grad.addColorStop(0, innerHex)
  grad.addColorStop(0.45, outerHex)
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 64)
  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.needsUpdate = true
  return tex
}

function createDoorTexture(num: number, isHero7: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!

  const palettes = [
    { bg1: '#7f1622', bg2: '#4c0b13', accent: '#e5b24c' },
    { bg1: '#154434', bg2: '#0b261d', accent: '#e5b24c' },
    { bg1: '#1b2b4a', bg2: '#0f182c', accent: '#d9b56c' },
    { bg1: '#591d2b', bg2: '#330e17', accent: '#f0c45c' }
  ]
  const pal = isHero7
    ? { bg1: '#9c1724', bg2: '#4f0811', accent: '#ffd56b' }
    : palettes[num % palettes.length]!

  const grad = ctx.createLinearGradient(0, 0, 256, 256)
  grad.addColorStop(0, pal.bg1)
  grad.addColorStop(1, pal.bg2)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  ctx.strokeStyle = isHero7 ? 'rgba(255, 218, 120, 0.24)' : 'rgba(255, 255, 255, 0.06)'
  ctx.lineWidth = isHero7 ? 3 : 2
  for (let i = -256; i < 512; i += 32) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i + 256, 256)
    ctx.stroke()
  }

  ctx.strokeStyle = pal.accent
  ctx.lineWidth = isHero7 ? 10 : 5
  ctx.strokeRect(14, 14, 228, 228)

  ctx.strokeStyle = isHero7 ? 'rgba(255, 236, 170, 0.7)' : 'rgba(255, 220, 150, 0.35)'
  ctx.lineWidth = 2
  ctx.strokeRect(26, 26, 204, 204)

  ctx.fillStyle = pal.accent
  for (const [cx, cy] of [[36, 36], [220, 36], [36, 220], [220, 220]]) {
    ctx.beginPath()
    ctx.arc(cx!, cy!, isHero7 ? 6 : 4, 0, Math.PI * 2)
    ctx.fill()
  }

  if (isHero7) {
    const halo = ctx.createRadialGradient(128, 128, 12, 128, 128, 92)
    halo.addColorStop(0, 'rgba(255, 210, 90, 0.5)')
    halo.addColorStop(1, 'rgba(255, 210, 90, 0)')
    ctx.fillStyle = halo
    ctx.fillRect(28, 28, 200, 200)
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = isHero7 ? '800 132px Georgia, serif' : '700 84px Georgia, serif'
  ctx.shadowColor = isHero7 ? 'rgba(255, 196, 60, 0.85)' : 'rgba(0, 0, 0, 0.65)'
  ctx.shadowBlur = isHero7 ? 20 : 8
  ctx.shadowOffsetY = 4
  ctx.fillStyle = isHero7 ? '#ffe89e' : '#f4e4bc'
  ctx.fillText(String(num), 128, isHero7 ? 132 : 134)

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function createBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 192
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 0, 192)
  grad.addColorStop(0, '#3e1a12')
  grad.addColorStop(0.5, '#260e0a')
  grad.addColorStop(1, '#1a0907')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 1024, 192)

  ctx.strokeStyle = '#e8b954'
  ctx.lineWidth = 8
  ctx.strokeRect(10, 10, 1004, 172)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '800 72px Georgia, serif'
  ctx.shadowColor = 'rgba(255, 190, 60, 0.55)'
  ctx.shadowBlur = 14
  ctx.fillStyle = '#fce5a4'
  ctx.fillText('ECG ADVENTSKALENDER', 512, 98)

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** High-contrast checkered asphalt + glowing arcade boost chevrons (`>>>`) for the tunnel track. */
function createBoostTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!

  // Dark metallic track bed
  ctx.fillStyle = '#0d0f18'
  ctx.fillRect(0, 0, 512, 512)

  // Checkered racing curb strips along left & right edges
  const curbW = 48
  const sq = 32
  for (let y = 0; y < 512; y += sq) {
    const odd = (y / sq) % 2 === 0
    ctx.fillStyle = odd ? '#f5b700' : '#181a24'
    ctx.fillRect(0, y, curbW, sq)
    ctx.fillRect(512 - curbW, y, curbW, sq)
    ctx.fillStyle = odd ? '#ef4444' : '#ffffff'
    ctx.fillRect(curbW, y, 16, sq)
    ctx.fillRect(512 - curbW - 16, y, 16, sq)
  }

  // Subtle racing lane lines
  ctx.fillStyle = 'rgba(245, 183, 0, 0.35)'
  ctx.fillRect(148, 0, 4, 512)
  ctx.fillRect(360, 0, 4, 512)

  // Glowing Arcade Boost Chevrons pointing down the tunnel (-Z -> upward on UV)
  const chevronColors = ['#ffe985', '#f5b700', '#38bdf8']
  for (let i = 0; i < 3; i++) {
    const cy = 96 + i * 168
    ctx.strokeStyle = chevronColors[i % chevronColors.length]!
    ctx.shadowColor = chevronColors[i % chevronColors.length]!
    ctx.shadowBlur = 18
    ctx.lineWidth = 22
    ctx.lineCap = 'square'
    ctx.lineJoin = 'miter'
    ctx.beginPath()
    ctx.moveTo(156, cy + 56)
    ctx.lineTo(256, cy - 32)
    ctx.lineTo(356, cy + 56)
    ctx.stroke()
  }

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1, 26)
  tex.anisotropy = 4
  return tex
}

function buildHyperspaceTunnel(vaultRoot: THREE.Group) {
  tunnelGroup = new THREE.Group()
  tunnelGroup.visible = false
  vaultRoot.add(tunnelGroup)

  const darkMetalMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#131722',
    roughness: 0.38,
    metalness: 0.86
  }))

  // 1. Continuous curved checkered boost track floor along the S-curve
  tunnelBoostTex = createBoostTrackTexture()
  const roadMat = trackMat(new THREE.MeshStandardMaterial({
    map: tunnelBoostTex,
    emissive: '#d97706',
    emissiveMap: tunnelBoostTex,
    emissiveIntensity: 0.85,
    roughness: 0.35,
    metalness: 0.45,
    side: THREE.DoubleSide
  }))

  const segCount = 128
  const roadPositions: number[] = []
  const roadUvs: number[] = []
  const roadIndices: number[] = []

  for (let i = 0; i <= segCount; i++) {
    const u = i / segCount
    const z = -0.35 - u * TUNNEL_LENGTH
    const { x, y, radius } = getTunnelOffset(z)
    const halfW = radius * 0.72
    const floorY = y - radius * 0.62

    roadPositions.push(x - halfW, floorY, z)
    roadPositions.push(x + halfW, floorY, z)
    roadUvs.push(0, u)
    roadUvs.push(1, u)

    if (i < segCount) {
      const a = i * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      roadIndices.push(a, c, b, b, c, d)
    }
  }
  const roadGeo = trackGeo(new THREE.BufferGeometry())
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3))
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2))
  roadGeo.setIndex(roadIndices)
  roadGeo.computeVertexNormals()
  const roadMesh = new THREE.Mesh(roadGeo, roadMat)
  tunnelGroup.add(roadMesh)

  // 2. Curved Tunnel Outer Shell Wall (dark ribbed metallic cylinder following S-curve)
  const shellSides = 12
  const shellPos: number[] = []
  const shellIdx: number[] = []
  for (let i = 0; i <= segCount; i++) {
    const u = i / segCount
    const z = -0.35 - u * TUNNEL_LENGTH
    const { x, y, radius } = getTunnelOffset(z)
    const r = radius * 1.06
    for (let s = 0; s <= shellSides; s++) {
      const ang = (s / shellSides) * Math.PI * 2
      shellPos.push(x + Math.cos(ang) * r, y + Math.sin(ang) * r, z)
    }
    if (i < segCount) {
      const rowA = i * (shellSides + 1)
      const rowB = (i + 1) * (shellSides + 1)
      for (let s = 0; s < shellSides; s++) {
        shellIdx.push(rowA + s, rowA + s + 1, rowB + s)
        shellIdx.push(rowA + s + 1, rowB + s + 1, rowB + s)
      }
    }
  }
  const shellGeo = trackGeo(new THREE.BufferGeometry())
  shellGeo.setAttribute('position', new THREE.Float32BufferAttribute(shellPos, 3))
  shellGeo.setIndex(shellIdx)
  shellGeo.computeVertexNormals()
  const shellMesh = new THREE.Mesh(
    shellGeo,
    trackMat(new THREE.MeshStandardMaterial({
      color: '#090b12',
      roughness: 0.55,
      metalness: 0.78,
      side: THREE.BackSide
    }))
  )
  tunnelGroup.add(shellMesh)

  // 3. 62 Illuminated Octagonal Steel & Neon Portal Arches down the S-curve
  const archColors = ['#f5b700', '#ffaa22', '#ef4444', '#38bdf8']
  const archCount = 62
  for (let i = 0; i < archCount; i++) {
    const u = (i + 0.5) / archCount
    const z = -1.2 - u * (TUNNEL_LENGTH - 1.5)
    const { x, y, radius } = getTunnelOffset(z)

    const baseCol = new THREE.Color(archColors[i % archColors.length]!)
    const neonMat = trackMat(new THREE.MeshBasicMaterial({ color: baseCol.clone() }))

    // Heavy octagonal structural steel frame
    const frameMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(radius * 0.99, radius * 0.052, 6, 8)),
      darkMetalMat
    )
    frameMesh.position.set(x, y, z)
    frameMesh.rotation.z = Math.PI / 8
    tunnelGroup.add(frameMesh)

    // Glowing inner neon rim
    const neonRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(radius * 0.91, radius * 0.022, 6, 8)),
      neonMat
    )
    neonRing.position.set(x, y, z + 0.06)
    neonRing.rotation.z = Math.PI / 8
    tunnelGroup.add(neonRing)

    tunnelArches.push({ z, neonMat, baseColor: baseCol })
  }

  // 4. 18 Spinning Kinetic Energy Boost Rings (camera physically rockets through each!)
  const ringZs = Array.from({ length: 18 }, (_, i) => -7.5 - i * 6.9)
  ringZs.forEach((z, idx) => {
    const { x, y, radius } = getTunnelOffset(z)
    const isGold = idx % 2 === 0
    const mat = trackMat(new THREE.MeshBasicMaterial({
      color: isGold ? '#ffe066' : '#38bdf8',
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    }))
    const mesh = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(radius * 0.62, radius * 0.72, 6)),
      mat
    )
    mesh.position.set(x, y, z)
    tunnelGroup!.add(mesh)
    boostRings.push({
      mesh,
      z,
      spinSpeed: (idx % 2 === 0 ? 1 : -1) * (2.2 + idx * 0.25),
      passed: false
    })
  })

  // 5. 380 High-Speed 3D Warp Light-Streaks (1 single InstancedMesh draw call!)
  const streakGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.032, 2.4))
  const streakMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  warpStreaksInst = new THREE.InstancedMesh(streakGeo, streakMat, WARP_STREAK_COUNT)
  warpStreaksInst.frustumCulled = false
  const streakPalette = [
    new THREE.Color('#fff5c2'),
    new THREE.Color('#f5b700'),
    new THREE.Color('#38bdf8'),
    new THREE.Color('#fb7185')
  ]
  for (let i = 0; i < WARP_STREAK_COUNT; i++) {
    const s: WarpStreak = {
      z: -1.5 - Math.random() * (TUNNEL_LENGTH - 2),
      angle: Math.random() * Math.PI * 2,
      radiusFrac: 0.56 + Math.random() * 0.38,
      speed: 24 + Math.random() * 44,
      len: 0.7 + Math.random() * 1.9
    }
    warpStreaks.push(s)
    warpStreaksInst.setColorAt(i, streakPalette[i % streakPalette.length]!)
  }
  if (warpStreaksInst.instanceColor) {
    warpStreaksInst.instanceColor.needsUpdate = true
  }
  tunnelGroup.add(warpStreaksInst)

  // 6. Blazing Supernova Checkered Warp Exit at the end of the 70-unit tunnel
  const endZ = -TUNNEL_LENGTH - 0.5
  const endOff = getTunnelOffset(endZ)

  const exitCore = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(endOff.radius * 1.15, 48)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#fff7d6' }))
  )
  exitCore.position.set(endOff.x, endOff.y, endZ)
  tunnelGroup.add(exitCore)

  exitPortalRingA = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(endOff.radius * 0.45, endOff.radius * 0.78, 8)),
    trackMat(new THREE.MeshBasicMaterial({
      color: '#f5b700',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    }))
  )
  exitPortalRingA.position.set(endOff.x, endOff.y, endZ + 0.6)
  tunnelGroup.add(exitPortalRingA)

  exitPortalRingB = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(endOff.radius * 0.72, endOff.radius * 0.98, 6)),
    trackMat(new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    }))
  )
  exitPortalRingB.position.set(endOff.x, endOff.y, endZ + 1.2)
  tunnelGroup.add(exitPortalRingB)

  // Dynamic travelling rider light illuminating steel arches as we rocket past
  tunnelRiderLight = new THREE.PointLight('#ffcb55', 14, 18, 1.3)
  tunnelRiderLight.position.set(0, 0, -2)
  tunnelGroup.add(tunnelRiderLight)
}

function buildScene(root: THREE.Group) {
  const walnutMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#2d1710',
    roughness: 0.72,
    metalness: 0.12
  }))
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#1b0d09',
    roughness: 0.8,
    metalness: 0.08
  }))
  const crimsonTrimMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#6e141f',
    roughness: 0.55,
    metalness: 0.18
  }))
  const goldMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#e6b447',
    roughness: 0.28,
    metalness: 0.88
  }))
  const brightGoldMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ffd86b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.92
  }))
  const snowMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#e8f1ff',
    emissive: '#1e3a5f',
    emissiveIntensity: 0.18,
    roughness: 0.88,
    metalness: 0.04
  }))
  const steelMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#343c4a',
    roughness: 0.32,
    metalness: 0.88
  }))
  const darkSteelMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#181c24',
    roughness: 0.42,
    metalness: 0.82
  }))
  const chromeBoltMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.2,
    metalness: 0.95
  }))

  // =========================================================================
  // 1. ADVENT CALENDAR CHALET CABINET (with true recessed cutout behind Door 7)
  // =========================================================================
  const cabW = 7.45
  const cabH = 5.15
  const cabDepth = 1.25
  const cutoutHalfW = DOOR_W * 0.505
  const cutoutHalfH = DOOR_H * 0.505

  const leftEdge = -cabW / 2
  const rightEdge = cabW / 2
  const topEdge = cabH / 2
  const botEdge = -cabH / 2

  const holeL = DOOR7_X - cutoutHalfW
  const holeR = DOOR7_X + cutoutHalfW
  const holeT = DOOR7_Y + cutoutHalfH
  const holeB = DOOR7_Y - cutoutHalfH

  const addCabinetBlock = (x1: number, x2: number, y1: number, y2: number, zCenter = -cabDepth / 2, depth = cabDepth) => {
    const w = x2 - x1
    const h = y2 - y1
    if (w <= 0.001 || h <= 0.001) return
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, depth)), walnutMat)
    mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, zCenter)
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
  }

  addCabinetBlock(leftEdge, rightEdge, holeT, topEdge)
  addCabinetBlock(leftEdge, rightEdge, botEdge, holeB)
  addCabinetBlock(leftEdge, holeL, holeB, holeT)
  addCabinetBlock(holeR, rightEdge, holeB, holeT)

  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.32, cabH + 0.25, cabDepth + 0.14))
  for (const sx of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, crimsonTrimMat)
    pillar.position.set(sx * (cabW / 2 + 0.12), 0, -cabDepth / 2 + 0.03)
    pillar.castShadow = true
    pillar.receiveShadow = true
    root.add(pillar)

    const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, cabH + 0.15, 0.08)), goldMat)
    trim.position.set(sx * (cabW / 2 + 0.12), 0, 0.08)
    root.add(trim)
  }

  const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cabW + 0.72, 0.34, cabDepth + 0.35)), darkWoodMat)
  plinth.position.set(0, -cabH / 2 - 0.16, -cabDepth / 2 + 0.08)
  plinth.receiveShadow = true
  root.add(plinth)

  const cornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cabW + 0.64, 0.26, cabDepth + 0.26)), crimsonTrimMat)
  cornice.position.set(0, cabH / 2 + 0.12, -cabDepth / 2 + 0.06)
  root.add(cornice)

  const gableShape = new THREE.Shape()
  gableShape.moveTo(-cabW / 2 - 0.2, 0)
  gableShape.lineTo(cabW / 2 + 0.2, 0)
  gableShape.lineTo(0, 1.75)
  gableShape.closePath()
  const gableGeo = trackGeo(new THREE.ExtrudeGeometry(gableShape, {
    depth: cabDepth,
    bevelEnabled: false
  }))
  const gableMesh = new THREE.Mesh(gableGeo, walnutMat)
  gableMesh.position.set(0, cabH / 2 + 0.22, -cabDepth)
  gableMesh.castShadow = true
  root.add(gableMesh)

  const slopeLen = Math.hypot(cabW / 2 + 0.55, 1.85)
  const slopeAngle = Math.atan2(1.85, cabW / 2 + 0.55)
  const roofGeo = trackGeo(new THREE.BoxGeometry(slopeLen, 0.18, cabDepth + 0.65))
  const roofSnowGeo = trackGeo(new THREE.BoxGeometry(slopeLen + 0.08, 0.14, cabDepth + 0.72))

  for (const dir of [-1, 1]) {
    const roofSlope = new THREE.Mesh(roofGeo, darkWoodMat)
    roofSlope.position.set(dir * (cabW / 4 + 0.16), cabH / 2 + 1.15, -cabDepth / 2 + 0.14)
    roofSlope.rotation.z = -dir * slopeAngle
    roofSlope.castShadow = true
    root.add(roofSlope)

    const snowCap = new THREE.Mesh(roofSnowGeo, snowMat)
    snowCap.position.set(dir * (cabW / 4 + 0.16), cabH / 2 + 1.29, -cabDepth / 2 + 0.14)
    snowCap.rotation.z = -dir * slopeAngle
    root.add(snowCap)
  }

  const bannerTex = createBannerTexture()
  const bannerMat = trackMat(new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.45,
    metalness: 0.25
  }))
  const bannerMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.72, 0.1)), bannerMat)
  bannerMesh.position.set(0, cabH / 2 + 0.78, 0.06)
  root.add(bannerMesh)

  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.32, 0))
  starTopMesh = new THREE.Mesh(starGeo, brightGoldMat)
  starTopMesh.position.set(0, cabH / 2 + 2.28, 0.12)
  starTopMesh.scale.set(1, 1.2, 0.42)
  root.add(starTopMesh)

  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.062, 12, 12))
  const bulbColors = ['#ffd466', '#ff4d6d', '#34d399', '#ffe8a3']
  const bulbCountPerSide = 9
  for (const dir of [-1, 1]) {
    for (let i = 0; i < bulbCountPerSide; i++) {
      const u = (i + 0.5) / bulbCountPerSide
      const bx = dir * (0.28 + u * (cabW / 2 + 0.2))
      const by = cabH / 2 + 1.96 - u * 1.72
      const color = bulbColors[(i + (dir > 0 ? 1 : 0)) % bulbColors.length]!
      const mat = trackMat(new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.6,
        roughness: 0.2
      }))
      const bulb = new THREE.Mesh(bulbGeo, mat)
      bulb.position.set(bx, by, 0.36)
      root.add(bulb)
      fairyBulbs.push({ mat, phase: i * 0.75 + (dir > 0 ? 1.4 : 0), baseIntensity: 1.55 })
    }
  }

  const floorMesh = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(18, 48)),
    trackMat(new THREE.MeshStandardMaterial({ color: '#101829', roughness: 0.92, metalness: 0.06 }))
  )
  floorMesh.rotation.x = -Math.PI / 2
  floorMesh.position.set(0, -cabH / 2 - 0.34, 0)
  floorMesh.receiveShadow = true
  root.add(floorMesh)

  const lanternGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.36, 8))
  const flameGeo = trackGeo(new THREE.SphereGeometry(0.07, 10, 10))
  const flameMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffcf6e' }))
  for (const side of [-1, 1]) {
    const lx = side * (cabW / 2 + 0.85)
    const ly = -cabH / 2 - 0.14
    const lz = 0.55
    const lantern = new THREE.Mesh(lanternGeo, goldMat)
    lantern.position.set(lx, ly, lz)
    root.add(lantern)

    const flame = new THREE.Mesh(flameGeo, flameMat)
    flame.position.set(lx, ly + 0.24, lz)
    root.add(flame)

    const light = new THREE.PointLight('#ffaa44', 2.4, 7.0, 1.8)
    light.position.set(lx, ly + 0.32, lz + 0.15)
    root.add(light)
    if (side < 0) candleLightL = light
    else candleLightR = light
  }

  // =========================================================================
  // 2. ALL 24 ADVENT DOORS (with hinged Hero Türchen 7)
  // =========================================================================
  const doorSlabGeo = trackGeo(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.065))
  const knobGeo = trackGeo(new THREE.SphereGeometry(0.04, 12, 12))

  let idx = 0
  for (let r = 0; r < DOOR_ROWS; r++) {
    for (let c = 0; c < DOOR_COLS; c++) {
      const num = SHUFFLED_NUMBERS[idx++] ?? idx
      const dx = (c - 2.5) * COL_STEP
      const dy = (1.5 - r) * ROW_STEP
      const isHero7 = c === DOOR7_COL && r === DOOR7_ROW

      const frontTex = createDoorTexture(num, isHero7)
      const faceMat = trackMat(new THREE.MeshStandardMaterial({
        map: frontTex,
        roughness: isHero7 ? 0.32 : 0.52,
        metalness: isHero7 ? 0.28 : 0.14,
        emissive: isHero7 ? '#5a3408' : '#000000',
        emissiveIntensity: isHero7 ? 0.35 : 0
      }))
      const edgeMat = isHero7 ? goldMat : darkWoodMat
      const doorMats = [edgeMat, edgeMat, edgeMat, edgeMat, faceMat, darkWoodMat]

      if (isHero7) {
        const bezelThickness = 0.065
        const bezelD = 0.12
        const topB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(DOOR_W + bezelThickness * 2, bezelThickness, bezelD)), brightGoldMat)
        topB.position.set(dx, dy + DOOR_H / 2 + bezelThickness / 2, 0.01)
        root.add(topB)
        const botB = topB.clone()
        botB.position.set(dx, dy - DOOR_H / 2 - bezelThickness / 2, 0.01)
        root.add(botB)
        const leftB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bezelThickness, DOOR_H, bezelD)), brightGoldMat)
        leftB.position.set(dx - DOOR_W / 2 - bezelThickness / 2, dy, 0.01)
        root.add(leftB)
        const rightB = leftB.clone()
        rightB.position.set(dx + DOOR_W / 2 + bezelThickness / 2, dy, 0.01)
        root.add(rightB)

        door7HaloMat = trackMat(new THREE.MeshBasicMaterial({
          map: createSoftGlowTexture('rgba(255, 224, 120, 0.85)', 'rgba(245, 160, 20, 0.28)'),
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        }))
        const haloMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.85, 1.85)), door7HaloMat)
        haloMesh.position.set(dx, dy, 0.005)
        root.add(haloMesh)

        door7Pivot = new THREE.Group()
        door7Pivot.position.set(dx - DOOR_W / 2, dy, 0.04)
        root.add(door7Pivot)

        const doorMesh = new THREE.Mesh(doorSlabGeo, doorMats)
        doorMesh.position.set(DOOR_W / 2, 0, 0)
        doorMesh.castShadow = true
        door7Pivot.add(doorMesh)

        const knob = new THREE.Mesh(knobGeo, brightGoldMat)
        knob.position.set(DOOR_W - 0.1, 0, 0.06)
        door7Pivot.add(knob)
      } else {
        const doorMesh = new THREE.Mesh(doorSlabGeo, doorMats)
        doorMesh.position.set(dx, dy, 0.032)
        doorMesh.castShadow = true
        doorMesh.receiveShadow = true
        root.add(doorMesh)

        const knob = new THREE.Mesh(knobGeo, goldMat)
        knob.position.set(dx + DOOR_W * 0.36, dy, 0.075)
        root.add(knob)
      }
    }
  }

  // =========================================================================
  // 3. ARMORED STEEL & BRASS VAULT SAFE + COLOSSAL HYPERSPACE TUNNEL
  // =========================================================================
  // Recessed wooden alcove walls bridging front cutout (z=0) to safe casing (z=VAULT_ROOT_Z)
  const alcoveDepth = Math.abs(VAULT_ROOT_Z) + 0.04
  const alcoveWallT = 0.03
  const alcoveW = DOOR_W * 0.99
  const alcoveH = DOOR_H * 0.99
  const alcoveTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(alcoveW, alcoveWallT, alcoveDepth)), darkWoodMat)
  alcoveTop.position.set(DOOR7_X, DOOR7_Y + alcoveH / 2, -alcoveDepth / 2 + 0.01)
  root.add(alcoveTop)
  const alcoveBot = alcoveTop.clone()
  alcoveBot.position.set(DOOR7_X, DOOR7_Y - alcoveH / 2, -alcoveDepth / 2 + 0.01)
  root.add(alcoveBot)
  const alcoveL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(alcoveWallT, alcoveH, alcoveDepth)), darkWoodMat)
  alcoveL.position.set(DOOR7_X - alcoveW / 2, DOOR7_Y, -alcoveDepth / 2 + 0.01)
  root.add(alcoveL)
  const alcoveR = alcoveL.clone()
  alcoveR.position.set(DOOR7_X + alcoveW / 2, DOOR7_Y, -alcoveDepth / 2 + 0.01)
  root.add(alcoveR)

  // Expanding golden lock-on ring around Türchen 7 during intro searchlight converge
  door7LockRingMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffe078',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  door7LockRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.56, 0.65, 32)), door7LockRingMat)
  door7LockRing.position.set(DOOR7_X, DOOR7_Y, 0.09)
  root.add(door7LockRing)

  // Two Theatrical Sweeping Premiere Searchlights (left & right flank)
  searchBeamMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffd670',
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  const beamConeGeo = trackGeo(new THREE.ConeGeometry(0.95, 11.5, 20, 1, true))
  // Shift cone so its apex is at local origin and opens along +Z for clean lookAt()
  beamConeGeo.translate(0, -5.75, 0)
  beamConeGeo.rotateX(-Math.PI / 2)

  searchLightL = new THREE.SpotLight('#ffd478', 11, 22, Math.PI * 0.16, 0.6, 1.2)
  searchLightL.position.set(-5.4, -3.2, 5.2)
  root.add(searchLightL)
  root.add(searchLightL.target)

  searchBeamL = new THREE.Mesh(beamConeGeo, searchBeamMat)
  searchBeamL.position.copy(searchLightL.position)
  root.add(searchBeamL)

  searchLightR = new THREE.SpotLight('#ffbe55', 11, 22, Math.PI * 0.16, 0.6, 1.2)
  searchLightR.position.set(5.4, -3.2, 5.2)
  root.add(searchLightR)
  root.add(searchLightR.target)

  searchBeamR = new THREE.Mesh(beamConeGeo, searchBeamMat)
  searchBeamR.position.copy(searchLightR.position)
  root.add(searchBeamR)

  // Vault Safe nested deeply inside Türchen 7's wooden alcove (zero wheel clipping!)
  const vaultRoot = new THREE.Group()
  vaultRoot.position.set(DOOR7_X, DOOR7_Y, VAULT_ROOT_Z)
  root.add(vaultRoot)

  // Build the 70-unit hyperspace racing tunnel behind the vault door
  buildHyperspaceTunnel(vaultRoot)

  const chamberW = DOOR_W * 0.96
  const chamberH = DOOR_H * 0.96

  // Dark seal directly behind vault door while locked (hides before tunnel activates)
  backPortalSeal = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(chamberW, chamberH)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#05070c' }))
  )
  backPortalSeal.position.set(0, 0, -0.3)
  vaultRoot.add(backPortalSeal)

  // Heavy Steel Safe Outer Casing Frame
  const frameT = 0.075
  const frameD = 0.28
  const frameTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(chamberW, frameT, frameD)), steelMat)
  frameTop.position.set(0, chamberH / 2 - frameT / 2, -frameD / 2 + 0.01)
  vaultRoot.add(frameTop)
  const frameBot = frameTop.clone()
  frameBot.position.set(0, -chamberH / 2 + frameT / 2, -frameD / 2 + 0.01)
  vaultRoot.add(frameBot)
  const frameL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frameT, chamberH - frameT * 2, frameD)), steelMat)
  frameL.position.set(-chamberW / 2 + frameT / 2, 0, -frameD / 2 + 0.01)
  vaultRoot.add(frameL)
  const frameR = frameL.clone()
  frameR.position.set(chamberW / 2 - frameT / 2, 0, -frameD / 2 + 0.01)
  vaultRoot.add(frameR)

  const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 10))
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rivet = new THREE.Mesh(rivetGeo, goldMat)
      rivet.rotation.x = Math.PI / 2
      rivet.position.set(sx * (chamberW / 2 - 0.036), sy * (chamberH / 2 - 0.036), 0.018)
      vaultRoot.add(rivet)
    }
  }

  // Heavy Armored Vault Door (hinged RIGHT -> swings outward right!)
  const vDoorW = chamberW - frameT * 2 + 0.015
  const vDoorH = chamberH - frameT * 2 + 0.015
  const vDoorD = 0.095
  vaultDoorPivot = new THREE.Group()
  vaultDoorPivot.position.set(vDoorW / 2, 0, -0.02)
  vaultRoot.add(vaultDoorPivot)

  const vDoorSlab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(vDoorW, vDoorH, vDoorD)), steelMat)
  vDoorSlab.position.set(-vDoorW / 2, 0, 0)
  vDoorSlab.castShadow = true
  vDoorSlab.receiveShadow = true
  vaultDoorPivot.add(vDoorSlab)

  const innerPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(vDoorW * 0.84, vDoorH * 0.82, 0.022)),
    darkSteelMat
  )
  innerPlate.position.set(-vDoorW / 2, 0, vDoorD / 2 + 0.008)
  vaultDoorPivot.add(innerPlate)

  const hingeGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.13, 12))
  for (const hy of [-0.24, 0.24]) {
    const hinge = new THREE.Mesh(hingeGeo, goldMat)
    hinge.position.set(-0.005, hy, vDoorD / 2 + 0.01)
    vaultDoorPivot.add(hinge)
  }

  vaultLedMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#f5b700',
    emissive: '#f5b700',
    emissiveIntensity: 2.0,
    roughness: 0.2
  }))
  const ledBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(vDoorW * 0.54, 0.036, 0.026)), vaultLedMat)
  ledBar.position.set(-vDoorW / 2, vDoorH * 0.35, vDoorD / 2 + 0.018)
  vaultDoorPivot.add(ledBar)

  const miniPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.16, 0.024)),
    trackMat(new THREE.MeshStandardMaterial({ color: '#11161f', roughness: 0.35, metalness: 0.7 }))
  )
  miniPad.position.set(-vDoorW * 0.2, -vDoorH * 0.25, vDoorD / 2 + 0.018)
  vaultDoorPivot.add(miniPad)

  // Central Spoked Brass Vault Wheel
  vaultWheel = new THREE.Group()
  vaultWheel.position.set(-vDoorW / 2 - 0.04, -0.02, vDoorD / 2 + 0.055)
  vaultDoorPivot.add(vaultWheel)

  const wheelRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.19, 0.022, 14, 36)), brightGoldMat)
  vaultWheel.add(wheelRim)

  const wheelHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.068, 0.055, 20)), goldMat)
  wheelHub.rotation.x = Math.PI / 2
  vaultWheel.add(wheelHub)

  const hubCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.068, 16)), chromeBoltMat)
  hubCap.rotation.x = Math.PI / 2
  vaultWheel.add(hubCap)

  const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.015, 0.185, 10))
  const gripGeo = trackGeo(new THREE.SphereGeometry(0.026, 10, 10))
  for (let s = 0; s < 5; s++) {
    const angle = (s / 5) * Math.PI * 2
    const spoke = new THREE.Mesh(spokeGeo, goldMat)
    spoke.position.set(Math.cos(angle) * 0.095, Math.sin(angle) * 0.095, 0)
    spoke.rotation.z = angle - Math.PI / 2
    vaultWheel.add(spoke)

    const grip = new THREE.Mesh(gripGeo, brightGoldMat)
    grip.position.set(Math.cos(angle) * 0.195, Math.sin(angle) * 0.195, 0.026)
    vaultWheel.add(grip)
  }

  // 4 Heavy Steel Locking Bolts
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 12))
  const boltConfigs: Array<{ pos: [number, number, number], rotZ: number, retract: [number, number, number] }> = [
    { pos: [-vDoorW - 0.02, 0.18, 0], rotZ: Math.PI / 2, retract: [0.11, 0, 0] },
    { pos: [-vDoorW - 0.02, -0.18, 0], rotZ: Math.PI / 2, retract: [0.11, 0, 0] },
    { pos: [-vDoorW / 2, vDoorH / 2 + 0.02, 0], rotZ: 0, retract: [0, -0.11, 0] },
    { pos: [-vDoorW / 2, -vDoorH / 2 - 0.02, 0], rotZ: 0, retract: [0, 0.11, 0] }
  ]
  for (const cfg of boltConfigs) {
    const mesh = new THREE.Mesh(boltGeo, chromeBoltMat)
    mesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2])
    mesh.rotation.z = cfg.rotZ
    vaultDoorPivot.add(mesh)
    vaultBolts.push({
      mesh,
      restPos: new THREE.Vector3(...cfg.pos),
      retractDir: new THREE.Vector3(...cfg.retract),
      retracted: 0
    })
  }

  vaultInnerLight = new THREE.PointLight('#ffbf47', 0.9, 8.5, 1.5)
  vaultInnerLight.position.set(0, 0, -0.55)
  vaultRoot.add(vaultInnerLight)

  // Volumetric God-Ray Cone bursting out of the open vault
  vaultConeMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffd566',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  const coneGeo = trackGeo(new THREE.ConeGeometry(1.25, 3.0, 28, 1, true))
  coneGeo.rotateX(-Math.PI / 2)
  vaultConeMesh = new THREE.Mesh(coneGeo, vaultConeMat)
  vaultConeMesh.position.set(0, 0, 1.15)
  vaultRoot.add(vaultConeMesh)

  door7SpotLight = new THREE.SpotLight('#ffd888', 7.5, 14, Math.PI * 0.24, 0.55, 1.4)
  door7SpotLight.position.set(DOOR7_X + 0.8, DOOR7_Y + 1.5, 3.8)
  door7SpotLight.target.position.set(DOOR7_X, DOOR7_Y, 0)
  door7SpotLight.castShadow = true
  root.add(door7SpotLight)
  root.add(door7SpotLight.target)

  // =========================================================================
  // 4. DRIFTING WINTER SNOWFLAKES
  // =========================================================================
  snowPositions = new Float32Array(SNOW_COUNT * 3)
  snowSpeeds = new Float32Array(SNOW_COUNT)
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 16
    snowPositions[i * 3 + 1] = (Math.random() - 0.5) * 10
    snowPositions[i * 3 + 2] = Math.random() * 8.5 - 1.2
    snowSpeeds[i] = 0.32 + Math.random() * 0.6
  }
  const snowParticlesGeo = trackGeo(new THREE.BufferGeometry())
  snowParticlesGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3))
  const snowPointMat = trackMat(new THREE.PointsMaterial({
    size: 0.088,
    map: createSoftGlowTexture('rgba(255,255,255,0.95)', 'rgba(200,228,255,0.45)'),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  snowPoints = new THREE.Points(snowParticlesGeo, snowPointMat)
  root.add(snowPoints)

  // =========================================================================
  // 5. EXPLOSIVE GOLDEN SPARK BURST (240 embers erupting from the safe!)
  // =========================================================================
  sparkPositions = new Float32Array(SPARK_COUNT * 3)
  sparkVelocities = new Float32Array(SPARK_COUNT * 3)
  const sparkColors = new Float32Array(SPARK_COUNT * 3)
  const palette = [
    new THREE.Color('#fff5c0'),
    new THREE.Color('#ffd045'),
    new THREE.Color('#ff8c1a'),
    new THREE.Color('#38bdf8')
  ]
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPositions[i * 3] = DOOR7_X
    sparkPositions[i * 3 + 1] = DOOR7_Y
    sparkPositions[i * 3 + 2] = -0.35
    const col = palette[i % palette.length]!
    sparkColors[i * 3] = col.r
    sparkColors[i * 3 + 1] = col.g
    sparkColors[i * 3 + 2] = col.b
  }
  const sparkGeo = trackGeo(new THREE.BufferGeometry())
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3))
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3))
  sparkMat = trackMat(new THREE.PointsMaterial({
    size: 0.15,
    map: createSoftGlowTexture('rgba(255,252,225,1)', 'rgba(255,180,35,0.55)'),
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  sparkPoints = new THREE.Points(sparkGeo, sparkMat)
  root.add(sparkPoints)
}

function launchVaultSparks(mode: 'doorDust' | 'vaultBlast' = 'vaultBlast') {
  if (!sparkPositions || !sparkVelocities) return
  sparksLaunched = true
  const isBlast = mode === 'vaultBlast'
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPositions[i * 3] = DOOR7_X + (Math.random() - 0.5) * 0.62
    sparkPositions[i * 3 + 1] = DOOR7_Y + (Math.random() - 0.5) * 0.62
    sparkPositions[i * 3 + 2] = (isBlast ? VAULT_ROOT_Z : 0.02) + Math.random() * 0.12

    const angle = Math.random() * Math.PI * 2
    const spread = isBlast ? (0.75 + Math.random() * 2.8) : (0.35 + Math.random() * 1.45)
    sparkVelocities[i * 3] = Math.cos(angle) * spread
    sparkVelocities[i * 3 + 1] = Math.sin(angle) * spread + (isBlast ? 0.65 : 0.4)
    sparkVelocities[i * 3 + 2] = isBlast ? (2.2 + Math.random() * 4.4) : (0.9 + Math.random() * 2.2)
  }
  if (sparkMat) {
    sparkMat.opacity = isBlast ? 1.0 : 0.82
  }
  if (sparkPoints) {
    ;(sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }
}

watch(() => props.phase, (next) => {
  phaseElapsed = 0
  if (next === 'ready') {
    door7Angle = 0
    vaultDoorAngle = 0
    sparksLaunched = false
    titleDropTriggered = false
    lockOnTriggered = false
    doorBurstTriggered = false
    boltClunkTriggered = [false, false, false, false]
    for (const b of vaultBolts) b.retracted = 0
    for (const r of boostRings) r.passed = false
    if (tunnelGroup) tunnelGroup.visible = false
    if (backPortalSeal) backPortalSeal.visible = true
  }
  if (next === 'intro') {
    door7Angle = 0
    vaultDoorAngle = 0
    sparksLaunched = false
    titleDropTriggered = false
    lockOnTriggered = false
    doorBurstTriggered = false
    boltClunkTriggered = [false, false, false, false]
    for (const b of vaultBolts) b.retracted = 0
    for (const r of boostRings) r.passed = false
    if (tunnelGroup) tunnelGroup.visible = false
    if (backPortalSeal) backPortalSeal.visible = true
    camPos.set(4.6, 3.5, 10.4)
    camLook.set(0.0, 1.4, 0)
    currentFov = 56
    currentRoll = -0.14
  }
  if (next === 'doorOpening') {
    doorBurstTriggered = false
  }
  if (next === 'pinEntry') {
    sparksLaunched = false
  }
  if (next === 'unlocking') {
    sparksLaunched = false
    titleDropTriggered = false
    boltClunkTriggered = [false, false, false, false]
    for (const r of boostRings) r.passed = false
    cameraShake = Math.max(cameraShake, 0.3)
  }
})

watch(() => props.dialPulse, () => {
  wheelTargetOffset += Math.PI / 5
  keyNudge = 1.0
})

watch(() => props.errorPulse, () => {
  errorFlash = 1.0
  cameraShake = 0.9
  wheelTargetOffset -= Math.PI * 0.65
})

onMounted(() => {
  if (scene.value) {
    scene.value.background = winterBgColor.clone()
    scene.value.fog = new THREE.FogExp2('#070b15', 0.044)
  }
  if (rootGroupRef.value) {
    buildScene(rootGroupRef.value)
  }
})

onUnmounted(() => {
  for (const g of disposableGeos) g.dispose()
  for (const m of disposableMats) m.dispose()
  for (const t of disposableTextures) t.dispose()
  disposableGeos.length = 0
  disposableMats.length = 0
  disposableTextures.length = 0
  vaultBolts.length = 0
  fairyBulbs.length = 0
  tunnelArches.length = 0
  boostRings.length = 0
  warpStreaks.length = 0
})

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const dt = Math.min(delta, 0.05)
  elapsed += dt
  phaseElapsed += dt

  const cam = cameraRef.value
  const aspect = sizes.aspectRatio.value || 1.5
  const isPortrait = aspect < 1.05

  // 1. Ambient festive lights
  for (const b of fairyBulbs) {
    b.mat.emissiveIntensity = b.baseIntensity + Math.sin(elapsed * 3.4 + b.phase) * 0.75
  }
  if (starTopMesh) {
    starTopMesh.rotation.y = Math.sin(elapsed * 1.1) * 0.38
  }
  if (candleLightL) {
    candleLightL.intensity = 2.2 + Math.sin(elapsed * 11.3) * 0.28 + Math.cos(elapsed * 17.7) * 0.14
  }
  if (candleLightR) {
    candleLightR.intensity = 2.2 + Math.cos(elapsed * 10.7) * 0.28 + Math.sin(elapsed * 15.9) * 0.14
  }

  // 2. Drifting 3D winter snow
  if (snowPositions && snowSpeeds && snowPoints) {
    for (let i = 0; i < SNOW_COUNT; i++) {
      let x = snowPositions[i * 3]! + Math.sin(elapsed * 0.75 + i) * 0.2 * dt
      let y = snowPositions[i * 3 + 1]! - snowSpeeds[i]! * dt
      if (y < -4.5) {
        y = 5.0
        x = (Math.random() - 0.5) * 16
      }
      snowPositions[i * 3] = x
      snowPositions[i * 3 + 1] = y
    }
    ;(snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  // 3. Decay transient pulses
  errorFlash = Math.max(0, errorFlash - dt * 1.75)
  keyNudge = Math.max(0, keyNudge - dt * 5.0)
  cameraShake = Math.max(0, cameraShake - dt * 2.1)
  fovPunch = Math.max(0, fovPunch - dt * 16)

  // 4. Phase choreography
  const phase = props.phase
  let targetFov = 44
  let targetRoll = 0
  let inTunnelFactor = 0

  if (phase === 'ready') {
    // Atmospheric live winter chalet establishing view awaiting user's Start gesture (audio unlock)
    desiredCamPos.set(
      Math.sin(elapsed * 0.28) * 1.9,
      1.15 + Math.cos(elapsed * 0.22) * 0.28,
      isPortrait ? 11.4 : 8.9
    )
    desiredCamLook.set(0, 0.55, 0)
    targetFov = 48
    targetRoll = Math.sin(elapsed * 0.2) * 0.015

    // Gentle distant searchlight patrol across the calendar
    searchTargetL.set(Math.sin(elapsed * 0.55) * 3.0, 0.6 + Math.cos(elapsed * 0.4) * 1.4, 0)
    searchTargetR.set(-Math.sin(elapsed * 0.48 + 0.8) * 3.0, 0.7 + Math.sin(elapsed * 0.44) * 1.4, 0)
    if (searchBeamMat) searchBeamMat.opacity = 0.08
    if (searchLightL && searchBeamL) {
      searchLightL.intensity = 7
      searchLightL.target.position.copy(searchTargetL)
      searchBeamL.lookAt(searchTargetL)
    }
    if (searchLightR && searchBeamR) {
      searchLightR.intensity = 7
      searchLightR.target.position.copy(searchTargetR)
      searchBeamR.lookAt(searchTargetR)
    }
    if (door7HaloMat) {
      door7HaloMat.opacity = 0.45 + Math.sin(elapsed * 3.2) * 0.2
    }
    if (door7LockRingMat) door7LockRingMat.opacity = 0
    if (vaultLedMat) vaultLedMat.emissiveIntensity = 0.1
  } else if (phase === 'intro') {
    // EPIC 2.55s TWO-STAGE BLOCKBUSTER INTRO:
    // Stage 1 (0.00s - 1.18s): High snowy rooftop swoop + crisscrossing premiere searchlights
    // Stage 2 (1.18s - 2.55s): Searchlights SNAP onto Türchen 7 -> banking drone dive straight in!
    if (phaseElapsed < 1.18) {
      const p1 = easeInOutCubic(phaseElapsed / 1.18)
      desiredCamPos.set(
        THREE.MathUtils.lerp(4.6, -2.15, p1),
        THREE.MathUtils.lerp(3.5, -0.25, p1),
        THREE.MathUtils.lerp(10.4, 5.45, p1)
      )
      desiredCamLook.set(
        THREE.MathUtils.lerp(0.2, DOOR7_X + 0.35, p1),
        THREE.MathUtils.lerp(1.45, DOOR7_Y + 0.15, p1),
        0
      )
      targetRoll = THREE.MathUtils.lerp(-0.14, 0.08, p1)
      targetFov = THREE.MathUtils.lerp(56, 48, p1)

      // Crisscrossing theatrical searchlights sweeping the 24 doors
      searchTargetL.set(
        Math.sin(phaseElapsed * 3.1) * 3.2,
        0.5 + Math.cos(phaseElapsed * 2.3) * 1.9,
        0
      )
      searchTargetR.set(
        -Math.sin(phaseElapsed * 2.8 + 0.6) * 3.2,
        0.6 + Math.sin(phaseElapsed * 2.5) * 1.8,
        0
      )
      if (searchBeamMat) searchBeamMat.opacity = 0.16
      if (searchLightL) searchLightL.intensity = 12
      if (searchLightR) searchLightR.intensity = 12
      if (door7LockRingMat) door7LockRingMat.opacity = 0
    } else {
      // 1.18s: SEARCHLIGHT LOCK-ON! Both beams converge onto Türchen 7 + banking dive in!
      if (!lockOnTriggered) {
        lockOnTriggered = true
        cameraShake = Math.max(cameraShake, 0.42)
        fovPunch = 5.5
      }
      const t2 = phaseElapsed - 1.18
      const p2 = easeInOutCubic(Math.min(1, t2 / 1.37))

      desiredCamPos.set(
        THREE.MathUtils.lerp(-2.15, DOOR7_X + 0.14, p2),
        THREE.MathUtils.lerp(-0.25, DOOR7_Y + 0.1, p2),
        THREE.MathUtils.lerp(5.45, 2.72, p2)
      )
      desiredCamLook.set(DOOR7_X, DOOR7_Y, 0)
      targetRoll = THREE.MathUtils.lerp(0.08, 0, easeOutCubic(p2))
      targetFov = THREE.MathUtils.lerp(48, 42, p2)

      // Ramp subtle anticipation tremor as the timpani roll builds into Door 7
      cameraShake = Math.max(cameraShake, 0.05 + p2 * p2 * 0.18)

      // Snap both searchlights dead-center onto Türchen 7!
      const snap = easeOutCubic(Math.min(1, t2 / 0.25))
      searchTargetL.lerp(tmpPos.set(DOOR7_X, DOOR7_Y, 0), Math.min(1, snap * 0.35 + dt * 14))
      searchTargetR.lerp(tmpPos.set(DOOR7_X, DOOR7_Y, 0), Math.min(1, snap * 0.35 + dt * 14))
      if (searchBeamMat) searchBeamMat.opacity = THREE.MathUtils.lerp(0.24, 0.11, p2)
      if (searchLightL) searchLightL.intensity = THREE.MathUtils.lerp(18, 8, p2)
      if (searchLightR) searchLightR.intensity = THREE.MathUtils.lerp(18, 8, p2)

      // Expanding golden shock-ring around Türchen 7 on lock-on!
      if (door7LockRing && door7LockRingMat) {
        const ringP = Math.min(1, t2 / 0.72)
        const s = 0.85 + easeOutCubic(ringP) * 2.4
        door7LockRing.scale.set(s, s, 1)
        door7LockRingMat.opacity = (1 - ringP) * 0.88
      }
    }

    if (searchLightL && searchBeamL) {
      searchLightL.target.position.copy(searchTargetL)
      searchBeamL.lookAt(searchTargetL)
    }
    if (searchLightR && searchBeamR) {
      searchLightR.target.position.copy(searchTargetR)
      searchBeamR.lookAt(searchTargetR)
    }

    if (door7HaloMat) {
      door7HaloMat.opacity = 0.65 + Math.sin(elapsed * 7.5) * 0.3
    }
    if (vaultLedMat) {
      vaultLedMat.emissiveIntensity = 0.1
    }
  } else if (phase === 'doorOpening') {
    // 0.00s - 0.34s: Frantic anticipation rattle as blinding gold spills around Door 7 seam!
    // 0.34s: BAM! Door 7 flings wide open (-136°) + golden dust burst + heroic safe reveal dolly!
    if (phaseElapsed < 0.34) {
      const rattleIntensity = 0.03 + (phaseElapsed / 0.34) * 0.055
      door7Angle = Math.sin(phaseElapsed * 115) * rattleIntensity
      cameraShake = Math.max(cameraShake, 0.14 + (phaseElapsed / 0.34) * 0.24)
      if (door7HaloMat) {
        door7HaloMat.opacity = 0.85 + Math.sin(phaseElapsed * 42) * 0.25
      }
    } else {
      if (!doorBurstTriggered) {
        doorBurstTriggered = true
        launchVaultSparks('doorDust')
        cameraShake = Math.max(cameraShake, 0.62)
        fovPunch = 5.0
      }
      const swing = easeOutBack(Math.min(1, (phaseElapsed - 0.34) / 0.98))
      door7Angle = -2.36 * swing
    }

    const dolly = easeInOutCubic(Math.min(1, Math.max(0, phaseElapsed - 0.25) / 1.48))
    const endX = isPortrait ? DOOR7_X : DOOR7_X + 0.36
    const endY = isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02
    const endZ = isPortrait ? 2.38 : 1.76

    desiredCamPos.set(
      THREE.MathUtils.lerp(DOOR7_X + 0.14, endX, dolly),
      THREE.MathUtils.lerp(DOOR7_Y + 0.1, endY, dolly),
      THREE.MathUtils.lerp(2.72, endZ, dolly)
    )
    desiredCamLook.set(
      THREE.MathUtils.lerp(DOOR7_X, isPortrait ? DOOR7_X : DOOR7_X + 0.34, dolly),
      THREE.MathUtils.lerp(DOOR7_Y, isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02, dolly),
      VAULT_ROOT_Z
    )
    targetFov = THREE.MathUtils.lerp(42, 44, dolly)

    // Fade premiere searchlight cones gracefully as we enter the safe close-up
    if (searchBeamMat) searchBeamMat.opacity = THREE.MathUtils.lerp(0.11, 0, Math.min(1, phaseElapsed / 0.6))
    if (searchLightL) searchLightL.intensity = THREE.MathUtils.lerp(8, 0, Math.min(1, phaseElapsed / 0.7))
    if (searchLightR) searchLightR.intensity = THREE.MathUtils.lerp(8, 0, Math.min(1, phaseElapsed / 0.7))
    if (door7LockRingMat) door7LockRingMat.opacity = 0

    if (door7HaloMat && phaseElapsed >= 0.34) {
      door7HaloMat.opacity = THREE.MathUtils.lerp(0.9, 0.2, dolly)
    }
    if (vaultInnerLight) {
      vaultInnerLight.intensity = THREE.MathUtils.lerp(0.9, 2.8, dolly)
    }
    // Electronic amber LED boot-up flicker on the safe door!
    if (vaultLedMat) {
      const boot = phaseElapsed > 1.12 ? (Math.sin(phaseElapsed * 48) > -0.2 ? 2.2 : 0.4) : 0.1
      vaultLedMat.color.set('#f5b700')
      vaultLedMat.emissive.set('#f5b700')
      vaultLedMat.emissiveIntensity = phaseElapsed > 1.38 ? 2.0 : boot
    }
  } else if (phase === 'pinEntry') {
    door7Angle = THREE.MathUtils.lerp(door7Angle, -2.36, Math.min(1, dt * 8))
    if (searchBeamMat) searchBeamMat.opacity = 0
    if (searchLightL) searchLightL.intensity = 0
    if (searchLightR) searchLightR.intensity = 0
    if (door7LockRingMat) door7LockRingMat.opacity = 0

    const baseX = isPortrait ? DOOR7_X : DOOR7_X + 0.36
    const baseY = isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02
    const baseZ = isPortrait ? 2.38 : 1.76

    const swayX = Math.sin(elapsed * 0.65) * 0.032
    const swayY = Math.cos(elapsed * 0.5) * 0.02
    const nudgeZ = -keyNudge * 0.045

    desiredCamPos.set(baseX + swayX, baseY + swayY, baseZ + nudgeZ)
    desiredCamLook.set(
      isPortrait ? DOOR7_X : DOOR7_X + 0.34,
      isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02,
      VAULT_ROOT_Z
    )

    if (door7HaloMat) {
      door7HaloMat.opacity = 0.2 + Math.sin(elapsed * 3.0) * 0.08
    }
    if (vaultLedMat) {
      if (errorFlash > 0.02) {
        vaultLedMat.color.set('#ef4444')
        vaultLedMat.emissive.set('#ef4444')
        vaultLedMat.emissiveIntensity = 2.0 + errorFlash * 5.2
      } else {
        vaultLedMat.color.set('#f5b700')
        vaultLedMat.emissive.set('#f5b700')
        vaultLedMat.emissiveIntensity = 1.6 + Math.sin(elapsed * 4.0) * 0.45 + keyNudge * 1.4
      }
    }
  } else if (phase === 'unlocking' || phase === 'revealed') {
    const t = phaseElapsed
    door7Angle = THREE.MathUtils.lerp(door7Angle, -2.36, Math.min(1, dt * 8))

    // Blazing emerald LED
    if (vaultLedMat) {
      vaultLedMat.color.set('#22c55e')
      vaultLedMat.emissive.set('#22c55e')
      vaultLedMat.emissiveIntensity = 5.0 + Math.sin(elapsed * 24) * 0.9
    }

    // 0.18s - 1.25s: Furious brass wheel spin + rising camera rumble
    if (t >= 0.18 && t < 1.32) {
      const spinProgress = (t - 0.18) / 1.14
      wheelSpinVel = THREE.MathUtils.lerp(5.5, 28.0, spinProgress)
      wheelTargetOffset += wheelSpinVel * dt
      cameraShake = Math.max(cameraShake, 0.14 + spinProgress * 0.42)
    }

    // 0.68s, 0.84s, 1.00s, 1.16s: 4 heavy steel locking bolts slam open!
    const boltTimes = [0.68, 0.84, 1.0, 1.16]
    for (let i = 0; i < vaultBolts.length; i++) {
      const bt = boltTimes[i] ?? 1.0
      if (t >= bt) {
        if (!boltClunkTriggered[i]) {
          boltClunkTriggered[i] = true
          cameraShake = Math.max(cameraShake, 0.55)
        }
        const b = vaultBolts[i]!
        b.retracted = Math.min(1, b.retracted + dt * 13)
      }
    }

    // 1.38s: BOOM! Heavy vault door blasts wide open + colossal hyperspace tunnel reveals!
    if (t >= 1.32) {
      if (tunnelGroup) tunnelGroup.visible = true
      if (backPortalSeal) backPortalSeal.visible = false
    }

    if (t >= 1.38) {
      if (!sparksLaunched) {
        launchVaultSparks()
        cameraShake = 0.85
        fovPunch = 6
      }
      const openP = easeOutCubic(Math.min(1, (t - 1.38) / 0.52))
      vaultDoorAngle = 2.24 * openP

      if (vaultInnerLight) {
        vaultInnerLight.intensity = THREE.MathUtils.lerp(3.0, 20.0, openP)
      }
      if (vaultConeMat && vaultConeMesh) {
        // Cone flares brightly at door open, then dissolves cleanly as we fly inside
        const fadeOut = t > 1.9 ? Math.max(0, 1 - (t - 1.9) / 0.55) : 1
        vaultConeMat.opacity = Math.min(0.62, openP * 0.68) * fadeOut
        const s = 0.65 + openP * 1.1
        vaultConeMesh.scale.set(s, s, 1 + openP * 0.7)
      }
    }

    // 4.72s: Hero "SUPER MASUCH KART" title slam camera impact!
    if (t >= 4.72 && !titleDropTriggered) {
      titleDropTriggered = true
      cameraShake = Math.max(cameraShake, 1.05)
      fovPunch = 14
    }

    // --- CAMERA CHOREOGRAPHY ---
    if (t < 1.62) {
      // Snap dead center onto the opening vault
      const centerP = easeOutCubic(Math.min(1, t / 0.5))
      desiredCamPos.set(
        THREE.MathUtils.lerp(camPos.x, DOOR7_X, centerP),
        THREE.MathUtils.lerp(camPos.y, DOOR7_Y, centerP),
        THREE.MathUtils.lerp(1.76, 1.34, easeInOutCubic(Math.min(1, t / 1.38)))
      )
      desiredCamLook.set(DOOR7_X, DOOR7_Y, -3.5)
      targetFov = THREE.MathUtils.lerp(44, 52, Math.min(1, t / 1.38))
    } else {
      // EPIC 8.3-SECOND HYPERSPACE RACING TUNNEL RUN (t: 1.62s -> 9.94s, holding SUPER MASUCH KART for 5s!)
      const runDur = 8.32
      const u = Math.min(1, (t - 1.62) / runDur)
      const inChorus = t >= 4.72 ? Math.min(1, (t - 4.72) / 0.6) : 0
      // Smooth launch accelerating into blistering hyper-warp across the 132-unit S-curve!
      const travelU = 0.24 * u + 0.76 * Math.pow(u, 1.62)
      inTunnelFactor = Math.min(1, u * 7.5)

      const localZ = THREE.MathUtils.lerp(1.34, -TUNNEL_LENGTH + 0.9, travelU)
      const curOff = getTunnelOffset(localZ)
      const lookZ = localZ - (5.2 + u * 6.8)
      const aheadOff = getTunnelOffset(lookZ)

      // Dip slightly toward the glowing checkered boost floor for thrilling racing perspective!
      const lowRide = -curOff.radius * 0.16 * inTunnelFactor
      desiredCamPos.set(
        DOOR7_X + curOff.x,
        DOOR7_Y + curOff.y + lowRide,
        VAULT_ROOT_Z + localZ
      )
      desiredCamLook.set(
        DOOR7_X + aheadOff.x,
        DOOR7_Y + aheadOff.y + lowRide * 0.35,
        VAULT_ROOT_Z + lookZ
      )

      // Dynamic banking into the S-curve turns (feels like drifting a turbo kart!)
      const lateralSlope = (aheadOff.x - curOff.x) / 6.0
      targetRoll = THREE.MathUtils.clamp(-lateralSlope * 0.7, -0.34, 0.34) + Math.sin(u * Math.PI * 5) * (0.04 + inChorus * 0.03)

      // Insane FOV surge from 52° -> 114° as speed approaches hyper-warp!
      targetFov = THREE.MathUtils.lerp(52, 114, Math.pow(u, 0.95))

      // Sustained high-speed engine vibration escalating through the 5-second title anthem
      cameraShake = Math.max(cameraShake, 0.14 + Math.pow(u, 1.35) * 0.45 + inChorus * 0.12)

      // Update travelling tunnel rider light right in front of the camera
      if (tunnelRiderLight) {
        tunnelRiderLight.position.set(curOff.x, curOff.y + 0.4, localZ - 2.6)
        tunnelRiderLight.intensity = 14 + u * 26
      }

      // Trigger FOV boost punch + shake every time camera rockets through a kinetic boost ring!
      for (const ring of boostRings) {
        if (!ring.passed && localZ <= ring.z + 0.7) {
          ring.passed = true
          fovPunch = Math.max(fovPunch, 5.2)
          cameraShake = Math.max(cameraShake, 0.48)
        }
      }

      // Animate scrolling glowing boost chevrons on the track floor
      if (tunnelBoostTex) {
        tunnelBoostTex.offset.y -= dt * (4.0 + u * 20.0 + inChorus * 5.0)
      }

      // Animate travelling neon light wave pulsing down the 62 arches
      for (let i = 0; i < tunnelArches.length; i++) {
        const arch = tunnelArches[i]!
        const distAhead = localZ - arch.z
        const proximity = distAhead > -1 && distAhead < 9 ? 1 - Math.abs(distAhead - 2.8) / 6.2 : 0
        const wave = 0.5 + 0.5 * Math.sin(elapsed * (14 + inChorus * 8) - i * 0.65)
        const boostGlow = Math.max(proximity, wave * (0.45 + inChorus * 0.25))
        tmpColor.copy(arch.baseColor).lerp(whiteGoldColor, Math.min(1, boostGlow * 0.8))
        arch.neonMat.color.copy(tmpColor)
      }

      // Animate 460 high-speed 3D warp light-streaks whipping past along the S-curve!
      if (warpStreaksInst) {
        const speedMult = 0.7 + u * 2.9 + inChorus * 0.55
        for (let i = 0; i < WARP_STREAK_COUNT; i++) {
          const s = warpStreaks[i]!
          s.z += s.speed * speedMult * dt
          // Wrap streaks cleanly ahead of the camera so the tunnel stays packed with warp trails!
          if (s.z > localZ + 3.5) {
            s.z = localZ - 14 - Math.random() * 28
            s.angle = Math.random() * Math.PI * 2
          }
          const off = getTunnelOffset(s.z)
          const r = off.radius * s.radiusFrac
          tmpPos.set(
            off.x + Math.cos(s.angle) * r,
            off.y + Math.sin(s.angle) * r,
            s.z
          )
          tmpQuat.identity()
          tmpScale.set(1, 1, s.len * (0.7 + u * 2.2))
          tmpMatrix.compose(tmpPos, tmpQuat, tmpScale)
          warpStreaksInst.setMatrixAt(i, tmpMatrix)
        }
        warpStreaksInst.instanceMatrix.needsUpdate = true
      }
    }

    // Spin kinetic boost rings & supernova exit portal rings
    for (const r of boostRings) {
      r.mesh.rotation.z += dt * r.spinSpeed
    }
    if (exitPortalRingA) exitPortalRingA.rotation.z += dt * 3.8
    if (exitPortalRingB) exitPortalRingB.rotation.z -= dt * 5.2
  }

  // Smoothly shift scene background & fog density when entering the hyperspace tunnel
  if (scene.value && scene.value.fog instanceof THREE.FogExp2) {
    fogColorWork.copy(winterBgColor).lerp(tunnelBgColor, inTunnelFactor)
    scene.value.fog.color.copy(fogColorWork)
    scene.value.fog.density = THREE.MathUtils.lerp(0.044, 0.022, inTunnelFactor)
    if (scene.value.background instanceof THREE.Color) {
      scene.value.background.copy(fogColorWork)
    }
  }

  // 5. Apply animated transforms to doors, wheel, and locking bolts
  if (door7Pivot) {
    door7Pivot.rotation.y = door7Angle
  }
  if (vaultDoorPivot) {
    vaultDoorPivot.rotation.y = vaultDoorAngle
  }
  if (vaultWheel) {
    wheelAngle = THREE.MathUtils.lerp(wheelAngle, wheelTargetOffset, Math.min(1, dt * 14))
    vaultWheel.rotation.z = -wheelAngle
  }
  for (const b of vaultBolts) {
    b.mesh.position.copy(b.restPos).addScaledVector(b.retractDir, b.retracted)
  }

  // 6. Simulate golden spark explosion / Door 7 winter-gold dust puff
  if (sparksLaunched && sparkPositions && sparkVelocities && sparkPoints && sparkMat) {
    if (phase === 'doorOpening') {
      sparkMat.opacity = Math.max(0, sparkMat.opacity - dt * 0.55)
    } else {
      sparkMat.opacity = Math.min(1, sparkMat.opacity + dt * 7)
    }
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparkVelocities[i * 3]! *= 1 - dt * 0.85
      sparkVelocities[i * 3 + 1]! -= dt * (phase === 'doorOpening' ? 0.9 : 2.2)
      sparkVelocities[i * 3 + 2]! *= 1 - dt * 0.55

      sparkPositions[i * 3]! += sparkVelocities[i * 3]! * dt
      sparkPositions[i * 3 + 1]! += sparkVelocities[i * 3 + 1]! * dt
      sparkPositions[i * 3 + 2]! += sparkVelocities[i * 3 + 2]! * dt
    }
    ;(sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  } else if (sparkMat) {
    sparkMat.opacity = 0
  }

  // 7. Smooth camera tracking + trauma shake + banking roll + dynamic FOV
  if (cam) {
    const smooth = inTunnelFactor > 0.1 ? 16 : 6.5
    camPos.lerp(desiredCamPos, Math.min(1, dt * smooth))
    camLook.lerp(desiredCamLook, Math.min(1, dt * (smooth + 2)))

    const shakeAmp = cameraShake * cameraShake * 0.068
    const sx = (Math.random() - 0.5) * 2 * shakeAmp
    const sy = (Math.random() - 0.5) * 2 * shakeAmp

    cam.position.set(camPos.x + sx, camPos.y + sy, camPos.z)
    cam.lookAt(camLook)

    currentRoll = THREE.MathUtils.lerp(currentRoll, targetRoll, Math.min(1, dt * 7.5))
    if (Math.abs(currentRoll) > 0.0005) {
      cam.rotation.z += currentRoll
    }

    const combinedFov = Math.min(122, targetFov + fovPunch)
    currentFov = THREE.MathUtils.lerp(currentFov, combinedFov, Math.min(1, dt * 8.5))
    if (Math.abs(cam.fov - currentFov) > 0.05) {
      cam.fov = currentFov
      cam.updateProjectionMatrix()
    }
  }
})
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[4.6, 3.5, 10.4]"
    :fov="56"
    :near="0.05"
    :far="160"
  />

  <!-- Winter night ambient + cool moonlight + warm festive fill -->
  <TresAmbientLight
    color="#3b4d78"
    :intensity="0.95"
  />
  <TresHemisphereLight
    color="#93c5fd"
    ground-color="#2b1710"
    :intensity="0.7"
  />
  <TresDirectionalLight
    color="#c7dfff"
    :intensity="1.45"
    :position="[-5, 7, 6]"
    cast-shadow
  />
  <TresPointLight
    color="#ffb85c"
    :intensity="2.8"
    :distance="14"
    :position="[2.6, 1.8, 4.2]"
  />

  <TresGroup ref="rootGroupRef" />
</template>
