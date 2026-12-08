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

// Centered Monumental Campus Duisburg (Gebäude LE) Secret Vault Bay coordinates
const VAULT_X = 0
const VAULT_Y = 0.18
const VAULT_ROOT_Z = -0.26
const BAY_W = 1.24
const BAY_H = 1.24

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

// Animated Campus Duisburg & Blast Door handles
let blastDoorLeft: THREE.Group | null = null
let blastDoorRight: THREE.Group | null = null
let bayHaloMat: THREE.MeshBasicMaterial | null = null
let bayLockRingA: THREE.Mesh | null = null
let bayLockRingAMat: THREE.MeshBasicMaterial | null = null
let bayLockRingB: THREE.Mesh | null = null
let bayLockRingBMat: THREE.MeshBasicMaterial | null = null
let beaconHeadL: THREE.Group | null = null
let beaconHeadR: THREE.Group | null = null
let beaconLightL: THREE.PointLight | null = null
let beaconLightR: THREE.PointLight | null = null
let searchLightL: THREE.SpotLight | null = null
let searchLightR: THREE.SpotLight | null = null
let searchBeamL: THREE.Mesh | null = null
let searchBeamR: THREE.Mesh | null = null
let searchBeamMatL: THREE.MeshBasicMaterial | null = null
let searchBeamMatR: THREE.MeshBasicMaterial | null = null
let marqueeGlowMat: THREE.MeshBasicMaterial | null = null

// Armored Safe & Hyperspace Warp Tunnel handles
let vaultDoorPivot: THREE.Group | null = null
let vaultWheel: THREE.Group | null = null
let vaultLedMat: THREE.MeshStandardMaterial | null = null
let vaultInnerLight: THREE.PointLight | null = null
let baySpotLight: THREE.SpotLight | null = null
let vaultConeMat: THREE.MeshBasicMaterial | null = null
let vaultConeMesh: THREE.Mesh | null = null
let backPortalSeal: THREE.Mesh | null = null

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

interface PulsingBeacon {
  mat: THREE.MeshBasicMaterial
  phase: number
  speed: number
}
const aviationBeacons: PulsingBeacon[] = []

interface PartyWindow {
  mat: THREE.MeshBasicMaterial
  phase: number
  baseColor: THREE.Color
}
const partyWindows: PartyWindow[] = []

// Floating neon campus firefly / party light-motes over the Duisburger Stadtwald
let motePoints: THREE.Points | null = null
let motePositions: Float32Array | null = null
let moteSpeeds: Float32Array | null = null
const MOTE_COUNT = 220

// Vault & blast-door spark/steam burst particles
let sparkPoints: THREE.Points | null = null
let sparkPositions: Float32Array | null = null
let sparkVelocities: Float32Array | null = null
let sparkMat: THREE.PointsMaterial | null = null
const SPARK_COUNT = 260
let sparksLaunched = false

// Reusable temp objects (zero per-frame GC)
const tmpMatrix = new THREE.Matrix4()
const tmpPos = new THREE.Vector3()
const tmpQuat = new THREE.Quaternion()
const tmpScale = new THREE.Vector3()
const tmpColor = new THREE.Color()
const whiteHotColor = new THREE.Color('#fffbe6')
const campusBgColor = new THREE.Color('#090d1c')
const tunnelBgColor = new THREE.Color('#0b0616')
const fogColorWork = new THREE.Color()

// Animation state
let elapsed = 0
let phaseElapsed = 0
let blastSlide = 0 // 0 = closed, 1 = wide open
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

const camPos = new THREE.Vector3(7.4, 5.6, 14.2)
const camLook = new THREE.Vector3(0.0, 2.0, 0)
const desiredCamPos = new THREE.Vector3()
const desiredCamLook = new THREE.Vector3()
const searchTargetL = new THREE.Vector3()
const searchTargetR = new THREE.Vector3()
let currentFov = 58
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
  const c1 = 1.25
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2)
}

/** Sweeping S-curve centerline for the 132-unit hyperspace racing tunnel (local to vaultRoot). */
function getTunnelOffset(localZ: number): { x: number, y: number, radius: number } {
  const dist = Math.max(0, -localZ)
  const flareT = Math.min(1, Math.max(0, (dist - 0.9) / 6.5))
  const radius = THREE.MathUtils.lerp(0.62, 3.35, easeInOutCubic(flareT))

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

/** Monumental glowing Universität Duisburg-Essen • Campus Duisburg rooftop marquee sign. */
function createUdeMarqueeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 256
  const ctx = canvas.getContext('2d')!

  const bg = ctx.createLinearGradient(0, 0, 1024, 256)
  bg.addColorStop(0, '#002e5c')
  bg.addColorStop(0.5, '#004b93')
  bg.addColorStop(1, '#00264d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 1024, 256)

  ctx.strokeStyle = '#ffd60a'
  ctx.lineWidth = 10
  ctx.strokeRect(10, 10, 1004, 236)

  ctx.fillStyle = '#00e5ff'
  ctx.fillRect(24, 24, 976, 8)
  ctx.fillStyle = '#ff2e63'
  ctx.fillRect(24, 224, 976, 8)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 58px "Barlow Condensed", "Arial Black", sans-serif'
  ctx.shadowColor = 'rgba(0, 229, 255, 0.7)'
  ctx.shadowBlur = 18
  ctx.fillStyle = '#ffffff'
  ctx.fillText('UNIVERSITÄT DUISBURG-ESSEN', 512, 102)

  ctx.font = '800 32px "JetBrains Mono", monospace'
  ctx.shadowColor = 'rgba(255, 214, 10, 0.85)'
  ctx.shadowBlur = 14
  ctx.fillStyle = '#ffd60a'
  ctx.fillText('CAMPUS DUISBURG  //  OFFEN IM DENKEN', 512, 174)

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Signage directly above the Campus Duisburg Gebäude LE Blast Bay. */
function createSectorPlaqueTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 128
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#111624'
  ctx.fillRect(0, 0, 768, 128)

  const drawHazard = (x0: number, w: number) => {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0, 0, w, 128)
    ctx.clip()
    ctx.fillStyle = '#ffd60a'
    ctx.fillRect(x0, 0, w, 128)
    ctx.fillStyle = '#11131a'
    for (let x = x0 - 128; x < x0 + w + 128; x += 36) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x + 18, 0)
      ctx.lineTo(x - 46, 128)
      ctx.lineTo(x - 64, 128)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }
  drawHazard(0, 84)
  drawHazard(684, 84)

  ctx.strokeStyle = '#ffd60a'
  ctx.lineWidth = 5
  ctx.strokeRect(86, 6, 596, 116)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 44px "Barlow Condensed", "Arial Black", sans-serif'
  ctx.fillStyle = '#ffffff'
  ctx.fillText('CAMPUS DUISBURG  •  GEBÄUDE LE', 384, 52)

  ctx.font = '700 22px "JetBrains Mono", monospace'
  ctx.fillStyle = '#00e5ff'
  ctx.fillText('LOTHARSTRASSE  //  GEHEIM-GARAGE', 384, 96)

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Stenciled industrial armor blast-door leaf texture (Left = "DU", Right = "LE"). */
function createBlastDoorTexture(side: 'left' | 'right'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 512
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 256, 512)
  grad.addColorStop(0, '#2a3347')
  grad.addColorStop(0.5, '#1b2233')
  grad.addColorStop(1, '#121724')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 512)

  // Bold UDE Cobalt structural horizontal band
  ctx.fillStyle = '#00539b'
  ctx.fillRect(0, 152, 256, 208)

  const drawStrip = (y: number, h: number) => {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, y, 256, h)
    ctx.clip()
    ctx.fillStyle = '#ffd60a'
    ctx.fillRect(0, y, 256, h)
    ctx.fillStyle = '#11141d'
    for (let x = -128; x < 384; x += 42) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + 21, y)
      ctx.lineTo(x - 16, y + h)
      ctx.lineTo(x - 37, y + h)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }
  drawStrip(16, 46)
  drawStrip(450, 46)

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.lineWidth = 4
  ctx.strokeRect(8, 8, 240, 496)

  ctx.fillStyle = '#94a3b8'
  for (const ry of [92, 132, 380, 420]) {
    for (const rx of [24, 232]) {
      ctx.beginPath()
      ctx.arc(rx, ry, 5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const seamX = side === 'left' ? 242 : 4
  ctx.fillStyle = '#00e5ff'
  ctx.shadowColor = '#00e5ff'
  ctx.shadowBlur = 16
  ctx.fillRect(seamX, 68, 10, 376)
  ctx.shadowBlur = 0

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 112px "Barlow Condensed", "Arial Black", sans-serif'
  ctx.fillStyle = '#ffd60a'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)'
  ctx.shadowBlur = 12
  ctx.shadowOffsetY = 6
  ctx.fillText(side === 'left' ? 'DU' : 'LE', 128, 254)

  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
  ctx.font = '800 22px "JetBrains Mono", monospace'
  ctx.fillStyle = '#ffffff'
  ctx.fillText(side === 'left' ? 'UDE // DUISBURG' : 'GEHEIM-TRESOR', 128, 326)

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Iconic Campus Duisburg Hexagonal Universitätsbibliothek smoked-glass & horizontal floor grid texture. */
function createBibFacetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 512
  const ctx = canvas.getContext('2d')!

  // Dark steel & smoked glass base
  ctx.fillStyle = '#141c2c'
  ctx.fillRect(0, 0, 256, 512)

  // 6 floors of wide library study windows with warm amber / UDE cyan reading-room glow
  const winColors = ['#ffd60a', '#38bdf8', '#fde047', '#0e172a', '#ff2e63', '#00e5ff']
  for (let f = 0; f < 6; f++) {
    const y0 = 18 + f * 82
    // Dark horizontal spandrel
    ctx.fillStyle = '#252f45'
    ctx.fillRect(0, y0, 256, 18)

    // 4 glass bays per hexagonal facet
    for (let b = 0; b < 4; b++) {
      const x0 = 12 + b * 60
      const lit = (f * 3 + b * 5) % 7 !== 0
      ctx.fillStyle = lit ? winColors[(f + b) % winColors.length]! : '#0f1628'
      ctx.globalAlpha = lit ? 0.85 : 1
      ctx.fillRect(x0, y0 + 22, 48, 52)
      ctx.globalAlpha = 1
      // Window mullion
      ctx.strokeStyle = '#1e293b'
      ctx.lineWidth = 3
      ctx.strokeRect(x0, y0 + 22, 48, 52)
    }
  }

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Historic Gesellschaftswissenschaften warm red-brick & arched windows facade texture. */
function createHistoricWingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!

  // Warm terracotta / salmon-sandstone brick from the photo
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#c88c72')
  grad.addColorStop(1, '#9e624c')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 256)

  // Stone cornice bands
  ctx.fillStyle = '#e2c9b8'
  ctx.fillRect(0, 0, 512, 16)
  ctx.fillRect(0, 128, 512, 10)

  // 3 rows of regular classic seminar-room windows
  for (let row = 0; row < 3; row++) {
    const wy = 28 + row * 74
    for (let col = 0; col < 10; col++) {
      const wx = 18 + col * 48
      const isLit = (row + col * 2) % 3 !== 0
      ctx.fillStyle = isLit ? (col % 4 === 0 ? '#00e5ff' : '#ffe58f') : '#1c2438'
      ctx.fillRect(wx, wy, 28, 44)
      // White window frame cross
      ctx.strokeStyle = '#f1e5dc'
      ctx.lineWidth = 3
      ctx.strokeRect(wx, wy, 28, 44)
    }
  }

  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** High-contrast checkered asphalt + glowing arcade party boost chevrons (`>>>`) for the tunnel track. */
function createBoostTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#0b0d1b'
  ctx.fillRect(0, 0, 512, 512)

  const curbW = 48
  const sq = 32
  for (let y = 0; y < 512; y += sq) {
    const odd = (y / sq) % 2 === 0
    ctx.fillStyle = odd ? '#ffd60a' : '#14182b'
    ctx.fillRect(0, y, curbW, sq)
    ctx.fillRect(512 - curbW, y, curbW, sq)
    ctx.fillStyle = odd ? '#ff2e63' : '#ffffff'
    ctx.fillRect(curbW, y, 16, sq)
    ctx.fillRect(512 - curbW - 16, y, 16, sq)
  }

  ctx.fillStyle = 'rgba(0, 229, 255, 0.45)'
  ctx.fillRect(148, 0, 5, 512)
  ctx.fillRect(359, 0, 5, 512)

  const chevronColors = ['#ffd60a', '#00e5ff', '#ff2e63']
  for (let i = 0; i < 3; i++) {
    const cy = 96 + i * 168
    ctx.strokeStyle = chevronColors[i % chevronColors.length]!
    ctx.shadowColor = chevronColors[i % chevronColors.length]!
    ctx.shadowBlur = 20
    ctx.lineWidth = 24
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
    color: '#14192b',
    roughness: 0.36,
    metalness: 0.86
  }))

  tunnelBoostTex = createBoostTrackTexture()
  const roadMat = trackMat(new THREE.MeshStandardMaterial({
    map: tunnelBoostTex,
    emissive: '#ffd60a',
    emissiveMap: tunnelBoostTex,
    emissiveIntensity: 0.82,
    roughness: 0.32,
    metalness: 0.42,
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
  tunnelGroup.add(new THREE.Mesh(roadGeo, roadMat))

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
  tunnelGroup.add(new THREE.Mesh(
    shellGeo,
    trackMat(new THREE.MeshStandardMaterial({
      color: '#080b18',
      roughness: 0.52,
      metalness: 0.78,
      side: THREE.BackSide
    }))
  ))

  const archColors = ['#ffd60a', '#ff2e63', '#00e5ff', '#2563eb']
  const archCount = 62
  for (let i = 0; i < archCount; i++) {
    const u = (i + 0.5) / archCount
    const z = -1.2 - u * (TUNNEL_LENGTH - 1.5)
    const { x, y, radius } = getTunnelOffset(z)

    const baseCol = new THREE.Color(archColors[i % archColors.length]!)
    const neonMat = trackMat(new THREE.MeshBasicMaterial({ color: baseCol.clone() }))

    const frameMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(radius * 0.99, radius * 0.052, 6, 8)),
      darkMetalMat
    )
    frameMesh.position.set(x, y, z)
    frameMesh.rotation.z = Math.PI / 8
    tunnelGroup.add(frameMesh)

    const neonRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(radius * 0.91, radius * 0.025, 6, 8)),
      neonMat
    )
    neonRing.position.set(x, y, z + 0.06)
    neonRing.rotation.z = Math.PI / 8
    tunnelGroup.add(neonRing)

    tunnelArches.push({ z, neonMat, baseColor: baseCol })
  }

  const ringColors = ['#ffd60a', '#00e5ff', '#ff2e63']
  const ringZs = Array.from({ length: 18 }, (_, i) => -7.5 - i * 6.9)
  ringZs.forEach((z, idx) => {
    const { x, y, radius } = getTunnelOffset(z)
    const mat = trackMat(new THREE.MeshBasicMaterial({
      color: ringColors[idx % ringColors.length]!,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    }))
    const mesh = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(radius * 0.62, radius * 0.73, 6)),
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

  const streakGeo = trackGeo(new THREE.BoxGeometry(0.034, 0.034, 2.4))
  const streakMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  warpStreaksInst = new THREE.InstancedMesh(streakGeo, streakMat, WARP_STREAK_COUNT)
  warpStreaksInst.frustumCulled = false
  const streakPalette = [
    new THREE.Color('#ffd60a'),
    new THREE.Color('#00e5ff'),
    new THREE.Color('#ff2e63'),
    new THREE.Color('#ffffff')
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

  const endZ = -TUNNEL_LENGTH - 0.5
  const endOff = getTunnelOffset(endZ)

  const exitCore = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(endOff.radius * 1.15, 48)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#fff9db' }))
  )
  exitCore.position.set(endOff.x, endOff.y, endZ)
  tunnelGroup.add(exitCore)

  exitPortalRingA = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(endOff.radius * 0.45, endOff.radius * 0.78, 8)),
    trackMat(new THREE.MeshBasicMaterial({
      color: '#ffd60a',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    }))
  )
  exitPortalRingA.position.set(endOff.x, endOff.y, endZ + 0.6)
  tunnelGroup.add(exitPortalRingA)

  exitPortalRingB = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(endOff.radius * 0.72, endOff.radius * 0.98, 6)),
    trackMat(new THREE.MeshBasicMaterial({
      color: '#ff2e63',
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    }))
  )
  exitPortalRingB.position.set(endOff.x, endOff.y, endZ + 1.2)
  tunnelGroup.add(exitPortalRingB)

  tunnelRiderLight = new THREE.PointLight('#ffd60a', 14, 18, 1.3)
  tunnelRiderLight.position.set(0, 0, -2)
  tunnelGroup.add(tunnelRiderLight)
}

function buildScene(root: THREE.Group) {
  // Campus Duisburg Palette: Crisp White Stepped Concrete, Terracotta Red Brick,
  // Smoked Library Glass, Slate Roof, Lush Duisburger Stadtwald Pine, and Neon Party Accents!
  const whiteConcreteMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#dce3ee',
    roughness: 0.72,
    metalness: 0.08
  }))
  const lightConcreteMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#aeb8c9',
    roughness: 0.78,
    metalness: 0.1
  }))
  const darkRecessMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#121828',
    roughness: 0.4,
    metalness: 0.5
  }))
  const redBrickMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#a84438',
    roughness: 0.82,
    metalness: 0.06
  }))
  const chimneyBrickMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#8f362d',
    roughness: 0.85,
    metalness: 0.05
  }))
  const slateRoofMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.72,
    metalness: 0.22
  }))
  const udeBlueMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#00539b',
    emissive: '#00284d',
    emissiveIntensity: 0.35,
    roughness: 0.36,
    metalness: 0.3
  }))
  const yellowPaintMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ffd60a',
    emissive: '#ca8a04',
    emissiveIntensity: 0.32,
    roughness: 0.32,
    metalness: 0.35
  }))
  const cyanNeonMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#00e5ff',
    emissive: '#00e5ff',
    emissiveIntensity: 1.85,
    roughness: 0.2
  }))
  const goldMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#e8b948',
    roughness: 0.26,
    metalness: 0.88
  }))
  const brightGoldMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ffd60a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.92
  }))
  const steelMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#364156',
    roughness: 0.32,
    metalness: 0.88
  }))
  const darkSteelMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#171c29',
    roughness: 0.42,
    metalness: 0.82
  }))
  const chromeBoltMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.18,
    metalness: 0.95
  }))

  // =========================================================================
  // 1. CAMPUS DUISBURG HERO BUILDING — ICONIC WHITE-RIBBED GEBÄUDE LE
  //    (Matching the long horizontal white-terrace main building with twin
  //     protruding end-towers & true recessed cutout dead-center for the Safe!)
  // =========================================================================
  const wallW = 10.6
  const wallH = 6.2
  const wallDepth = 2.6
  const floorY = -2.25

  const holeHalfW = BAY_W * 0.505
  const holeHalfH = BAY_H * 0.505
  const leftEdge = -wallW / 2
  const rightEdge = wallW / 2
  const topEdge = floorY + wallH
  const botEdge = floorY

  const holeL = VAULT_X - holeHalfW
  const holeR = VAULT_X + holeHalfW
  const holeT = VAULT_Y + holeHalfH
  const holeB = VAULT_Y - holeHalfH

  const addWallBlock = (x1: number, x2: number, y1: number, y2: number, zCenter = -wallDepth / 2, depth = wallDepth) => {
    const w = x2 - x1
    const h = y2 - y1
    if (w <= 0.001 || h <= 0.001) return
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, depth)), darkRecessMat)
    mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, zCenter)
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
  }

  addWallBlock(leftEdge, rightEdge, holeT, topEdge)
  addWallBlock(leftEdge, rightEdge, botEdge, holeB)
  addWallBlock(leftEdge, holeL, holeB, holeT)
  addWallBlock(holeR, rightEdge, holeB, holeT)

  // Signature Horizontal White-Concrete Stepped Terrace Bands (the iconic LE look from the photo!)
  const numFloors = 7
  const floorSpacing = (wallH - 0.5) / numFloors
  const partyPalette = ['#ffd60a', '#00e5ff', '#ff2e63', '#fde047', '#38bdf8']

  for (let f = 0; f <= numFloors; f++) {
    const fy = floorY + 0.32 + f * floorSpacing
    // Stepped slight overhang on upper floors, keeping clear of the central Blast Bay!
    const zOut = 0.22 + (f / numFloors) * 0.14
    const inBayHeight = fy > holeB - 0.18 && fy < holeT + 0.18

    if (inBayHeight) {
      // Split horizontal concrete ribbon left & right of the Blast Bay
      const segW = wallW / 2 - holeHalfW - 0.22
      const segGeo = trackGeo(new THREE.BoxGeometry(segW, 0.24, 0.42))
      for (const side of [-1, 1]) {
        const rib = new THREE.Mesh(segGeo, whiteConcreteMat)
        rib.position.set(side * (holeHalfW + 0.22 + segW / 2), fy, zOut)
        rib.castShadow = true
        rib.receiveShadow = true
        root.add(rib)
      }
    } else {
      const fullRib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wallW + 0.2, 0.26, 0.46)), whiteConcreteMat)
      fullRib.position.set(0, fy, zOut)
      fullRib.castShadow = true
      fullRib.receiveShadow = true
      root.add(fullRib)
    }

    // Lit Ribbon Windows tucked between each white horizontal terrace slab!
    if (f < numFloors) {
      const wy = fy + floorSpacing * 0.5
      const winInBay = wy > holeB - 0.25 && wy < holeT + 0.25
      const winGeo = trackGeo(new THREE.BoxGeometry(0.95, floorSpacing * 0.46, 0.08))
      for (let col = -4; col <= 4; col++) {
        const wx = col * 1.12
        if (winInBay && Math.abs(wx) < holeHalfW + 0.9) continue
        const isDark = ((f * 5 + col * 3 + 17) % 5) === 0
        const baseColor = new THREE.Color(
          isDark ? '#141c2e' : partyPalette[Math.abs(f * 2 + col) % partyPalette.length]!
        )
        const wMat = trackMat(new THREE.MeshBasicMaterial({ color: baseColor.clone() }))
        const win = new THREE.Mesh(winGeo, wMat)
        win.position.set(wx, wy, 0.06)
        root.add(win)
        if (!isDark) {
          partyWindows.push({ mat: wMat, phase: f * 0.9 + col * 0.7, baseColor })
        }
      }
    }
  }

  // Twin Iconic Protruding White Stair-Core End Towers on Left & Right of Gebäude LE!
  const endTowerW = 1.65
  const endTowerH = wallH + 0.75
  const endTowerD = wallDepth + 0.75
  for (const side of [-1, 1]) {
    const tx = side * (wallW / 2 + endTowerW * 0.42)
    const tower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(endTowerW, endTowerH, endTowerD)),
      whiteConcreteMat
    )
    tower.position.set(tx, floorY + endTowerH / 2, -wallDepth / 2 + 0.16)
    tower.castShadow = true
    tower.receiveShadow = true
    root.add(tower)

    // Horizontal dark staircase louver stripes wrapping each end-tower
    for (let s = 0; s < 7; s++) {
      const band = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(endTowerW + 0.06, 0.14, endTowerD + 0.06)),
        lightConcreteMat
      )
      band.position.set(tx, floorY + 0.65 + s * 0.85, -wallDepth / 2 + 0.16)
      root.add(band)
    }

    // Rooftop UDE Cobalt trim cap on each end-tower
    const cap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(endTowerW + 0.12, 0.22, endTowerD + 0.12)),
      udeBlueMat
    )
    cap.position.set(tx, floorY + endTowerH + 0.1, -wallDepth / 2 + 0.16)
    root.add(cap)
  }

  // Rooftop Mechanical Penthouse along top of Gebäude LE
  const penthouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(wallW - 0.8, 0.65, 1.5)),
    lightConcreteMat
  )
  penthouse.position.set(0, topEdge + 0.32, -0.95)
  root.add(penthouse)

  // Monumental Glowing Rooftop Marquee: "UNIVERSITÄT DUISBURG-ESSEN // CAMPUS DUISBURG"
  const marqueeTex = createUdeMarqueeTexture()
  const marqueeFaceMat = trackMat(new THREE.MeshStandardMaterial({
    map: marqueeTex,
    emissive: '#ffffff',
    emissiveMap: marqueeTex,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.2
  }))
  const marqueeBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(7.2, 1.62, 0.26)),
    [darkSteelMat, darkSteelMat, darkSteelMat, darkSteelMat, marqueeFaceMat, darkSteelMat]
  )
  marqueeBody.position.set(0, topEdge + 1.55, 0.22)
  root.add(marqueeBody)

  const trussGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.85, 0.18))
  for (const tx of [-2.5, -0.85, 0.85, 2.5]) {
    const truss = new THREE.Mesh(trussGeo, steelMat)
    truss.position.set(tx, topEdge + 0.62, 0.16)
    root.add(truss)
  }

  marqueeGlowMat = trackMat(new THREE.MeshBasicMaterial({
    map: createSoftGlowTexture('rgba(0, 229, 255, 0.45)', 'rgba(0, 83, 155, 0.15)'),
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  const marqueeHalo = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.9, 3.1)), marqueeGlowMat)
  marqueeHalo.position.set(0, topEdge + 1.55, 0.04)
  root.add(marqueeHalo)

  // Plaque directly above the Blast Bay ("CAMPUS DUISBURG • GEBÄUDE LE")
  const plaqueTex = createSectorPlaqueTexture()
  const plaqueMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.75, 0.46, 0.12)),
    trackMat(new THREE.MeshStandardMaterial({
      map: plaqueTex,
      emissive: '#ffffff',
      emissiveMap: plaqueTex,
      emissiveIntensity: 0.5,
      roughness: 0.35
    }))
  )
  plaqueMesh.position.set(VAULT_X, VAULT_Y + BAY_H / 2 + 0.49, 0.24)
  root.add(plaqueMesh)

  // =========================================================================
  // 2. ICONIC CAMPUS DUISBURG LANDMARKS FROM THE PHOTO!
  //    (A) RIGHT: Hexagonal Honeycomb "Universitätsbibliothek" (LK) + Mathematik
  //    (B) LEFT: Historic Red-Brick "Gesellschaftswissenschaften" Wing + Turret
  //    (C) BACK-LEFT: Tall Red-Brick Smokestack Chimney + Boiler House + Radio Mast
  //    (D) SURROUNDING: Lush Duisburger Stadtwald Forest!
  // =========================================================================

  // (A) ICONIC HEXAGONAL HONEYCOMB UNIVERSITÄTSBIBLIOTHEK (LK) on the Right!
  const bibTex = createBibFacetTexture()
  const bibGlassMat = trackMat(new THREE.MeshStandardMaterial({
    map: bibTex,
    emissive: '#ffffff',
    emissiveMap: bibTex,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    metalness: 0.45
  }))

  const buildHexModule = (cx: number, cz: number, radius: number, height: number, addCrown = false) => {
    const hexGroup = new THREE.Group()
    hexGroup.position.set(cx, floorY, cz)
    root.add(hexGroup)

    // 6-sided smoked-glass & horizontal-ribbon hexagonal drum
    const drum = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(radius, radius, height, 6)),
      [bibGlassMat, slateRoofMat, slateRoofMat]
    )
    drum.position.y = height / 2
    drum.castShadow = true
    drum.receiveShadow = true
    hexGroup.add(drum)

    // 6 Iconic Terracotta Red-Brick Corner Piers wrapping the hexagon!
    const pierGeo = trackGeo(new THREE.BoxGeometry(radius * 0.26, height + 0.14, radius * 0.26))
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + Math.PI / 6
      const pier = new THREE.Mesh(pierGeo, redBrickMat)
      pier.position.set(Math.cos(ang) * radius * 0.96, height / 2, Math.sin(ang) * radius * 0.96)
      pier.rotation.y = -ang
      pier.castShadow = true
      hexGroup.add(pier)
    }

    // Stepped dark rooftop parapet
    const rim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(radius * 1.04, radius * 1.04, 0.22, 6)),
      slateRoofMat
    )
    rim.position.y = height + 0.1
    hexGroup.add(rim)

    if (addCrown) {
      // Signature stepped rooftop hexagonal lantern crown from the photo!
      const crown = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(radius * 0.48, radius * 0.54, 0.85, 6)),
        slateRoofMat
      )
      crown.position.y = height + 0.55
      hexGroup.add(crown)

      const neonRing = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(radius * 0.56, 0.055, 6, 6)),
        cyanNeonMat
      )
      neonRing.rotation.x = Math.PI / 2
      neonRing.position.y = height + 0.25
      hexGroup.add(neonRing)
    }
  }

  // Main tall Hexagonal Universitätsbibliothek + clustered lower Mathematik/Bib hexagons!
  buildHexModule(7.9, 1.4, 2.35, 4.9, true)
  buildHexModule(5.4, 3.1, 1.45, 2.9, false)
  buildHexModule(9.9, 3.6, 1.5, 3.1, false)
  buildHexModule(9.6, -0.9, 1.55, 3.3, false)

  // (B) HISTORIC WARM RED-BRICK "GESELLSCHAFTSWISSENSCHAFTEN" WING + CONICAL TURRET on the Left!
  const histTex = createHistoricWingTexture()
  const histWallMat = trackMat(new THREE.MeshStandardMaterial({
    map: histTex,
    emissive: '#ffffff',
    emissiveMap: histTex,
    emissiveIntensity: 0.28,
    roughness: 0.78,
    metalness: 0.08
  }))
  const histGroup = new THREE.Group()
  histGroup.position.set(-8.6, floorY, 2.1)
  histGroup.rotation.y = 0.24
  root.add(histGroup)

  const histW = 6.4
  const histH = 3.1
  const histD = 2.4
  const histBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(histW, histH, histD)),
    [histWallMat, histWallMat, slateRoofMat, slateRoofMat, histWallMat, histWallMat]
  )
  histBody.position.y = histH / 2
  histBody.castShadow = true
  histBody.receiveShadow = true
  histGroup.add(histBody)

  // Pitched gray slate hip roof
  const histRoof = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.12, histD * 0.72, histW + 0.2, 4)),
    slateRoofMat
  )
  histRoof.rotation.z = Math.PI / 2
  histRoof.rotation.x = Math.PI / 4
  histRoof.scale.set(0.68, 1, 1.05)
  histRoof.position.y = histH + 0.58
  histGroup.add(histRoof)

  // Signature Cylindrical Brick Corner Tower + Pointed Conical Roof from the photo!
  const turretBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.75, 0.78, histH + 0.45, 16)),
    redBrickMat
  )
  turretBody.position.set(histW / 2 - 0.5, (histH + 0.45) / 2, -histD / 2 + 0.25)
  histGroup.add(turretBody)

  const turretCone = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.88, 1.35, 16)),
    slateRoofMat
  )
  turretCone.position.set(histW / 2 - 0.5, histH + 1.1, -histD / 2 + 0.25)
  histGroup.add(turretCone)

  // (C) ICONIC TALL RED-BRICK SMOKESTACK CHIMNEY ("Heizkraftwerk") + RADIO MAST behind-left of LE!
  const beaconBulbGeo = trackGeo(new THREE.SphereGeometry(0.14, 10, 10))

  // Red-brick Heating Plant Boiler House
  const boilerHouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.2, 3.0, 2.6)),
    chimneyBrickMat
  )
  boilerHouse.position.set(-7.6, floorY + 1.5, -5.2)
  root.add(boilerHouse)

  // Towering Tapered Red-Brick Smokestack Chimney (super recognizable in the photo!)
  const chimneyH = 12.6
  const chimney = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.42, 0.72, chimneyH, 16)),
    chimneyBrickMat
  )
  chimney.position.set(-5.8, floorY + chimneyH / 2, -5.6)
  chimney.castShadow = true
  root.add(chimney)

  const chimneyRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.48, 0.46, 0.35, 16)),
    darkSteelMat
  )
  chimneyRim.position.set(-5.8, floorY + chimneyH + 0.1, -5.6)
  root.add(chimneyRim)

  const chimneyBeaconMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ff2e63' }))
  const chimneyBeacon = new THREE.Mesh(beaconBulbGeo, chimneyBeaconMat)
  chimneyBeacon.position.set(-5.8, floorY + chimneyH + 0.45, -5.6)
  root.add(chimneyBeacon)
  aviationBeacons.push({ mat: chimneyBeaconMat, phase: 0, speed: 3.2 })

  // White Lattice Radio / Telecom Mast right next to the smokestack (visible in the photo!)
  const radioH = 11.8
  const radioMast = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.26, radioH, 4)),
    whiteConcreteMat
  )
  radioMast.position.set(-3.1, floorY + radioH / 2, -7.2)
  root.add(radioMast)

  const dishRing = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.18, 12)),
    lightConcreteMat
  )
  dishRing.position.set(-3.1, floorY + radioH - 1.6, -7.2)
  root.add(dishRing)

  const radioBeaconMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ff2e63' }))
  const radioBeacon = new THREE.Mesh(beaconBulbGeo, radioBeaconMat)
  radioBeacon.position.set(-3.1, floorY + radioH + 0.25, -7.2)
  root.add(radioBeacon)
  aviationBeacons.push({ mat: radioBeaconMat, phase: 1.8, speed: 3.6 })

  // Secondary rooftop aviation beacon on right end-tower of LE
  const lfBeaconMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ff2e63' }))
  const lfMast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.06, 1.8, 8)), steelMat)
  lfMast.position.set(wallW / 2 + endTowerW * 0.42, floorY + endTowerH + 1.0, -wallDepth / 2 + 0.16)
  root.add(lfMast)
  const lfBeacon = new THREE.Mesh(beaconBulbGeo, lfBeaconMat)
  lfBeacon.position.set(wallW / 2 + endTowerW * 0.42, floorY + endTowerH + 1.95, -wallDepth / 2 + 0.16)
  root.add(lfBeacon)
  aviationBeacons.push({ mat: lfBeaconMat, phase: 3.1, speed: 2.9 })

  // (D) LUSH DUISBURGER STADTWALD FOREST RING (wrapping behind & flanking the entire campus!)
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.92 }))
  const foliageMats = [
    trackMat(new THREE.MeshStandardMaterial({ color: '#144931', roughness: 0.88 })),
    trackMat(new THREE.MeshStandardMaterial({ color: '#1d5e3b', roughness: 0.85 })),
    trackMat(new THREE.MeshStandardMaterial({ color: '#0f3827', roughness: 0.9 }))
  ]
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 1.35, 7))
  const crownGeoA = trackGeo(new THREE.DodecahedronGeometry(1.15, 0))
  const crownGeoB = trackGeo(new THREE.ConeGeometry(1.1, 2.3, 7))

  const treeCoords: Array<[number, number, number, boolean]> = [
    // Lush wooded hillside behind Gebäude LE & Chimney
    [-13.5, -5.5, 1.45, false], [-11.0, -7.2, 1.65, true], [-8.8, -8.8, 1.7, false],
    [-4.6, -9.8, 1.8, true], [-1.2, -10.5, 1.75, false], [2.4, -10.2, 1.85, true],
    [5.8, -9.2, 1.7, false], [9.4, -7.6, 1.65, true], [12.8, -5.8, 1.55, false],
    [14.2, -2.5, 1.45, true], [-14.2, -1.8, 1.4, false],
    // Campus courtyard trees flanking the walkway (just like the photo!)
    [-5.9, 1.5, 1.05, false], [-4.4, 4.6, 0.95, false],
    [4.4, 5.2, 0.95, false], [11.6, 1.2, 1.25, true],
    [-12.2, 4.8, 1.3, false], [12.4, 5.4, 1.3, false]
  ]

  treeCoords.forEach(([tx, tz, sc, isPine], idx) => {
    const fMat = foliageMats[idx % foliageMats.length]!
    const trunk = new THREE.Mesh(trunkGeo, trunkMat)
    trunk.position.set(tx, floorY + 0.65 * sc, tz)
    trunk.scale.setScalar(sc)
    root.add(trunk)

    if (isPine) {
      const cone1 = new THREE.Mesh(crownGeoB, fMat)
      cone1.position.set(tx, floorY + 2.15 * sc, tz)
      cone1.scale.setScalar(sc)
      root.add(cone1)
      const cone2 = new THREE.Mesh(crownGeoB, fMat)
      cone2.position.set(tx, floorY + 3.15 * sc, tz)
      cone2.scale.setScalar(sc * 0.78)
      root.add(cone2)
    } else {
      const crown = new THREE.Mesh(crownGeoA, fMat)
      crown.position.set(tx, floorY + 2.05 * sc, tz)
      crown.scale.set(sc * 1.15, sc * 0.95, sc * 1.15)
      crown.rotation.y = idx * 0.9
      root.add(crown)
    }
  })

  // Campus Duisburg Paved Courtyard Ground with Racing Grid Lane
  const plazaCanvas = document.createElement('canvas')
  plazaCanvas.width = 512
  plazaCanvas.height = 512
  const pCtx = plazaCanvas.getContext('2d')!
  pCtx.fillStyle = '#121824'
  pCtx.fillRect(0, 0, 512, 512)
  pCtx.strokeStyle = 'rgba(255, 255, 255, 0.06)'
  pCtx.lineWidth = 2
  for (let i = 0; i <= 512; i += 64) {
    pCtx.beginPath()
    pCtx.moveTo(i, 0)
    pCtx.lineTo(i, 512)
    pCtx.stroke()
    pCtx.beginPath()
    pCtx.moveTo(0, i)
    pCtx.lineTo(512, i)
    pCtx.stroke()
  }
  pCtx.fillStyle = 'rgba(255, 214, 10, 0.44)'
  pCtx.fillRect(248, 0, 16, 512)
  pCtx.fillStyle = 'rgba(0, 229, 255, 0.36)'
  pCtx.fillRect(200, 0, 5, 512)
  pCtx.fillRect(307, 0, 5, 512)

  const plazaTex = trackTex(new THREE.CanvasTexture(plazaCanvas))
  plazaTex.colorSpace = THREE.SRGBColorSpace
  plazaTex.wrapS = THREE.RepeatWrapping
  plazaTex.wrapT = THREE.RepeatWrapping
  plazaTex.repeat.set(6, 6)

  const plazaMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(54, 54)),
    trackMat(new THREE.MeshStandardMaterial({
      map: plazaTex,
      roughness: 0.65,
      metalness: 0.22
    }))
  )
  plazaMesh.rotation.x = -Math.PI / 2
  plazaMesh.position.set(0, floorY, 2)
  plazaMesh.receiveShadow = true
  root.add(plazaMesh)

  // Glowing Campus Plaza Security Bollards leading to the LE Blast Bay
  const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.82, 12))
  const bollardCapGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.12, 12))
  for (const side of [-1, 1]) {
    for (let b = 0; b < 3; b++) {
      const bz = 1.7 + b * 2.1
      const bx = side * (1.85 + b * 0.45)
      const bollard = new THREE.Mesh(bollardGeo, darkSteelMat)
      bollard.position.set(bx, floorY + 0.41, bz)
      root.add(bollard)

      const cap = new THREE.Mesh(bollardCapGeo, b % 2 === 0 ? cyanNeonMat : yellowPaintMat)
      cap.position.set(bx, floorY + 0.85, bz)
      root.add(cap)
    }
  }

  // =========================================================================
  // 3. TWIN HYDRAULIC ARMORED CAMPUS BLAST DOORS (DU // LE)
  // =========================================================================
  const bezelT = 0.11
  const bezelD = 0.24
  const bayFrameTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(BAY_W + bezelT * 2, bezelT, bezelD)), yellowPaintMat)
  bayFrameTop.position.set(VAULT_X, VAULT_Y + BAY_H / 2 + bezelT / 2, 0.08)
  root.add(bayFrameTop)
  const bayFrameBot = bayFrameTop.clone()
  bayFrameBot.position.set(VAULT_X, VAULT_Y - BAY_H / 2 - bezelT / 2, 0.08)
  root.add(bayFrameBot)
  const bayFrameL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bezelT, BAY_H, bezelD)), yellowPaintMat)
  bayFrameL.position.set(VAULT_X - BAY_W / 2 - bezelT / 2, VAULT_Y, 0.08)
  root.add(bayFrameL)
  const bayFrameR = bayFrameL.clone()
  bayFrameR.position.set(VAULT_X + BAY_W / 2 + bezelT / 2, VAULT_Y, 0.08)
  root.add(bayFrameR)

  const railGeo = trackGeo(new THREE.BoxGeometry(BAY_W * 2.45, 0.08, 0.14))
  const topRail = new THREE.Mesh(railGeo, steelMat)
  topRail.position.set(VAULT_X, VAULT_Y + BAY_H / 2 + bezelT + 0.04, 0.12)
  root.add(topRail)
  const botRail = topRail.clone()
  botRail.position.set(VAULT_X, VAULT_Y - BAY_H / 2 - bezelT - 0.04, 0.12)
  root.add(botRail)

  // Twin Rotating Warning Strobe Beacons flanking the Blast Bay
  const buildWarningBeacon = (xPos: number): { head: THREE.Group, light: THREE.PointLight } => {
    const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 12)), darkSteelMat)
    base.position.set(xPos, VAULT_Y + BAY_H / 2 + 0.24, 0.18)
    root.add(base)

    const dome = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.18, 12)),
      trackMat(new THREE.MeshBasicMaterial({
        color: '#ffd60a',
        transparent: true,
        opacity: 0.55
      }))
    )
    dome.position.set(xPos, VAULT_Y + BAY_H / 2 + 0.38, 0.18)
    root.add(dome)

    const head = new THREE.Group()
    head.position.set(xPos, VAULT_Y + BAY_H / 2 + 0.38, 0.18)
    root.add(head)

    const beamGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.9, 10, 1, true))
    beamGeo.rotateZ(Math.PI / 2)
    const beamMat = trackMat(new THREE.MeshBasicMaterial({
      color: '#ffd60a',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    }))
    const b1 = new THREE.Mesh(beamGeo, beamMat)
    b1.position.x = 0.45
    head.add(b1)
    const b2 = new THREE.Mesh(beamGeo, beamMat)
    b2.rotation.z = Math.PI
    b2.position.x = -0.45
    head.add(b2)

    const light = new THREE.PointLight('#ffd60a', 1.8, 5.0, 1.8)
    light.position.set(xPos, VAULT_Y + BAY_H / 2 + 0.4, 0.38)
    root.add(light)

    return { head, light }
  }
  const bL = buildWarningBeacon(VAULT_X - BAY_W / 2 - 0.34)
  beaconHeadL = bL.head
  beaconLightL = bL.light
  const bR = buildWarningBeacon(VAULT_X + BAY_W / 2 + 0.34)
  beaconHeadR = bR.head
  beaconLightR = bR.light

  bayHaloMat = trackMat(new THREE.MeshBasicMaterial({
    map: createSoftGlowTexture('rgba(0, 229, 255, 0.9)', 'rgba(255, 214, 10, 0.35)'),
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  const haloMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.4, 2.4)), bayHaloMat)
  haloMesh.position.set(VAULT_X, VAULT_Y, 0.02)
  root.add(haloMesh)

  const leafW = BAY_W * 0.505
  const leafH = BAY_H * 1.01
  const leafD = 0.11
  const leafGeo = trackGeo(new THREE.BoxGeometry(leafW, leafH, leafD))

  const leftTex = createBlastDoorTexture('left')
  const rightTex = createBlastDoorTexture('right')
  const leftFaceMat = trackMat(new THREE.MeshStandardMaterial({
    map: leftTex,
    roughness: 0.35,
    metalness: 0.55
  }))
  const rightFaceMat = trackMat(new THREE.MeshStandardMaterial({
    map: rightTex,
    roughness: 0.35,
    metalness: 0.55
  }))

  blastDoorLeft = new THREE.Group()
  blastDoorLeft.position.set(VAULT_X - leafW / 2, VAULT_Y, 0.11)
  root.add(blastDoorLeft)
  const leftLeaf = new THREE.Mesh(leafGeo, [darkSteelMat, darkSteelMat, darkSteelMat, darkSteelMat, leftFaceMat, darkSteelMat])
  leftLeaf.castShadow = true
  blastDoorLeft.add(leftLeaf)

  blastDoorRight = new THREE.Group()
  blastDoorRight.position.set(VAULT_X + leafW / 2, VAULT_Y, 0.11)
  root.add(blastDoorRight)
  const rightLeaf = new THREE.Mesh(leafGeo, [darkSteelMat, darkSteelMat, darkSteelMat, darkSteelMat, rightFaceMat, darkSteelMat])
  rightLeaf.castShadow = true
  blastDoorRight.add(rightLeaf)

  bayLockRingAMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#00e5ff',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  bayLockRingA = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.72, 0.84, 8)), bayLockRingAMat)
  bayLockRingA.position.set(VAULT_X, VAULT_Y, 0.19)
  bayLockRingA.rotation.z = Math.PI / 8
  root.add(bayLockRingA)

  bayLockRingBMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffd60a',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  bayLockRingB = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.54, 0.62, 32)), bayLockRingBMat)
  bayLockRingB.position.set(VAULT_X, VAULT_Y, 0.2)
  root.add(bayLockRingB)

  // Two Sweeping Stadium Party Searchlights (Electric Cyan Left + Race Yellow Right!)
  const beamConeGeo = trackGeo(new THREE.ConeGeometry(1.15, 14.5, 20, 1, true))
  beamConeGeo.translate(0, -7.25, 0)
  beamConeGeo.rotateX(-Math.PI / 2)

  searchBeamMatL = trackMat(new THREE.MeshBasicMaterial({
    color: '#00e5ff',
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  searchLightL = new THREE.SpotLight('#00e5ff', 14, 28, Math.PI * 0.17, 0.6, 1.2)
  searchLightL.position.set(-6.5, floorY + 0.4, 6.4)
  root.add(searchLightL)
  root.add(searchLightL.target)
  searchBeamL = new THREE.Mesh(beamConeGeo, searchBeamMatL)
  searchBeamL.position.copy(searchLightL.position)
  root.add(searchBeamL)

  searchBeamMatR = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffd60a',
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  searchLightR = new THREE.SpotLight('#ffd60a', 14, 28, Math.PI * 0.17, 0.6, 1.2)
  searchLightR.position.set(6.5, floorY + 0.4, 6.4)
  root.add(searchLightR)
  root.add(searchLightR.target)
  searchBeamR = new THREE.Mesh(beamConeGeo, searchBeamMatR)
  searchBeamR.position.copy(searchLightR.position)
  root.add(searchBeamR)

  // =========================================================================
  // 4. RECESSED ARMORED STEEL & BRASS VAULT SAFE + 132-UNIT WARP TUNNEL
  // =========================================================================
  const alcoveDepth = Math.abs(VAULT_ROOT_Z) + 0.08
  const alcoveWallT = 0.04
  const alcoveW = BAY_W * 0.99
  const alcoveH = BAY_H * 0.99
  const alcoveTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(alcoveW, alcoveWallT, alcoveDepth)), darkSteelMat)
  alcoveTop.position.set(VAULT_X, VAULT_Y + alcoveH / 2, -alcoveDepth / 2 + 0.02)
  root.add(alcoveTop)
  const alcoveBot = alcoveTop.clone()
  alcoveBot.position.set(VAULT_X, VAULT_Y - alcoveH / 2, -alcoveDepth / 2 + 0.02)
  root.add(alcoveBot)
  const alcoveL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(alcoveWallT, alcoveH, alcoveDepth)), darkSteelMat)
  alcoveL.position.set(VAULT_X - alcoveW / 2, VAULT_Y, -alcoveDepth / 2 + 0.02)
  root.add(alcoveL)
  const alcoveR = alcoveL.clone()
  alcoveR.position.set(VAULT_X + alcoveW / 2, VAULT_Y, -alcoveDepth / 2 + 0.02)
  root.add(alcoveR)

  const vaultRoot = new THREE.Group()
  vaultRoot.position.set(VAULT_X, VAULT_Y, VAULT_ROOT_Z)
  root.add(vaultRoot)

  buildHyperspaceTunnel(vaultRoot)

  const chamberW = BAY_W * 0.95
  const chamberH = BAY_H * 0.95

  backPortalSeal = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(chamberW, chamberH)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#05070f' }))
  )
  backPortalSeal.position.set(0, 0, -0.3)
  vaultRoot.add(backPortalSeal)

  const frameT = 0.092
  const frameD = 0.3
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

  const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.028, 10))
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rivet = new THREE.Mesh(rivetGeo, goldMat)
      rivet.rotation.x = Math.PI / 2
      rivet.position.set(sx * (chamberW / 2 - 0.045), sy * (chamberH / 2 - 0.045), 0.02)
      vaultRoot.add(rivet)
    }
  }

  const vDoorW = chamberW - frameT * 2 + 0.018
  const vDoorH = chamberH - frameT * 2 + 0.018
  const vDoorD = 0.105
  vaultDoorPivot = new THREE.Group()
  vaultDoorPivot.position.set(vDoorW / 2, 0, -0.02)
  vaultRoot.add(vaultDoorPivot)

  const vDoorSlab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(vDoorW, vDoorH, vDoorD)), steelMat)
  vDoorSlab.position.set(-vDoorW / 2, 0, 0)
  vDoorSlab.castShadow = true
  vDoorSlab.receiveShadow = true
  vaultDoorPivot.add(vDoorSlab)

  const innerPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(vDoorW * 0.84, vDoorH * 0.82, 0.024)),
    darkSteelMat
  )
  innerPlate.position.set(-vDoorW / 2, 0, vDoorD / 2 + 0.009)
  vaultDoorPivot.add(innerPlate)

  const hingeGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 12))
  for (const hy of [-0.3, 0.3]) {
    const hinge = new THREE.Mesh(hingeGeo, goldMat)
    hinge.position.set(-0.006, hy, vDoorD / 2 + 0.012)
    vaultDoorPivot.add(hinge)
  }

  vaultLedMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ffd60a',
    emissive: '#ffd60a',
    emissiveIntensity: 2.0,
    roughness: 0.2
  }))
  const ledBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(vDoorW * 0.56, 0.045, 0.03)), vaultLedMat)
  ledBar.position.set(-vDoorW / 2, vDoorH * 0.35, vDoorD / 2 + 0.02)
  vaultDoorPivot.add(ledBar)

  const miniPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.17, 0.19, 0.026)),
    trackMat(new THREE.MeshStandardMaterial({ color: '#11161f', roughness: 0.35, metalness: 0.7 }))
  )
  miniPad.position.set(-vDoorW * 0.2, -vDoorH * 0.25, vDoorD / 2 + 0.02)
  vaultDoorPivot.add(miniPad)

  vaultWheel = new THREE.Group()
  vaultWheel.position.set(-vDoorW / 2 - 0.05, -0.02, vDoorD / 2 + 0.062)
  vaultDoorPivot.add(vaultWheel)

  const wheelRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.24, 0.027, 14, 36)), brightGoldMat)
  vaultWheel.add(wheelRim)

  const wheelHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.084, 0.062, 20)), goldMat)
  wheelHub.rotation.x = Math.PI / 2
  vaultWheel.add(wheelHub)

  const hubCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.076, 16)), chromeBoltMat)
  hubCap.rotation.x = Math.PI / 2
  vaultWheel.add(hubCap)

  const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.23, 10))
  const gripGeo = trackGeo(new THREE.SphereGeometry(0.032, 10, 10))
  for (let s = 0; s < 5; s++) {
    const angle = (s / 5) * Math.PI * 2
    const spoke = new THREE.Mesh(spokeGeo, goldMat)
    spoke.position.set(Math.cos(angle) * 0.12, Math.sin(angle) * 0.12, 0)
    spoke.rotation.z = angle - Math.PI / 2
    vaultWheel.add(spoke)

    const grip = new THREE.Mesh(gripGeo, brightGoldMat)
    grip.position.set(Math.cos(angle) * 0.245, Math.sin(angle) * 0.245, 0.03)
    vaultWheel.add(grip)
  }

  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.17, 12))
  const boltConfigs: Array<{ pos: [number, number, number], rotZ: number, retract: [number, number, number] }> = [
    { pos: [-vDoorW - 0.025, 0.22, 0], rotZ: Math.PI / 2, retract: [0.135, 0, 0] },
    { pos: [-vDoorW - 0.025, -0.22, 0], rotZ: Math.PI / 2, retract: [0.135, 0, 0] },
    { pos: [-vDoorW / 2, vDoorH / 2 + 0.025, 0], rotZ: 0, retract: [0, -0.135, 0] },
    { pos: [-vDoorW / 2, -vDoorH / 2 - 0.025, 0], rotZ: 0, retract: [0, 0.135, 0] }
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

  vaultInnerLight = new THREE.PointLight('#ffd60a', 1.2, 9.5, 1.5)
  vaultInnerLight.position.set(0, 0, -0.55)
  vaultRoot.add(vaultInnerLight)

  vaultConeMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffd60a',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  const coneGeo = trackGeo(new THREE.ConeGeometry(1.45, 3.3, 28, 1, true))
  coneGeo.rotateX(-Math.PI / 2)
  vaultConeMesh = new THREE.Mesh(coneGeo, vaultConeMat)
  vaultConeMesh.position.set(0, 0, 1.25)
  vaultRoot.add(vaultConeMesh)

  baySpotLight = new THREE.SpotLight('#e0f2fe', 8.5, 16, Math.PI * 0.25, 0.55, 1.35)
  baySpotLight.position.set(VAULT_X + 0.9, VAULT_Y + 2.1, 4.4)
  baySpotLight.target.position.set(VAULT_X, VAULT_Y, 0)
  baySpotLight.castShadow = true
  root.add(baySpotLight)
  root.add(baySpotLight.target)

  // =========================================================================
  // 5. RISING NEON CAMPUS LIGHT-MOTES OVER THE DUISBURGER STADTWALD
  // =========================================================================
  motePositions = new Float32Array(MOTE_COUNT * 3)
  moteSpeeds = new Float32Array(MOTE_COUNT)
  const moteColors = new Float32Array(MOTE_COUNT * 3)
  const motePalette = [
    new THREE.Color('#00e5ff'),
    new THREE.Color('#ffd60a'),
    new THREE.Color('#ff2e63'),
    new THREE.Color('#4ade80')
  ]
  for (let i = 0; i < MOTE_COUNT; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 22
    motePositions[i * 3 + 1] = floorY + Math.random() * 12
    motePositions[i * 3 + 2] = Math.random() * 12 - 4.0
    moteSpeeds[i] = 0.25 + Math.random() * 0.55
    const col = motePalette[i % motePalette.length]!
    moteColors[i * 3] = col.r
    moteColors[i * 3 + 1] = col.g
    moteColors[i * 3 + 2] = col.b
  }
  const moteGeo = trackGeo(new THREE.BufferGeometry())
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3))
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteColors, 3))
  const moteMat = trackMat(new THREE.PointsMaterial({
    size: 0.11,
    map: createSoftGlowTexture('rgba(255,255,255,0.95)', 'rgba(0,229,255,0.45)'),
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  motePoints = new THREE.Points(moteGeo, moteMat)
  root.add(motePoints)

  // =========================================================================
  // 6. EXPLOSIVE SPARK / HYDRAULIC STEAM BURST (260 particles!)
  // =========================================================================
  sparkPositions = new Float32Array(SPARK_COUNT * 3)
  sparkVelocities = new Float32Array(SPARK_COUNT * 3)
  const sparkColors = new Float32Array(SPARK_COUNT * 3)
  const sparkPalette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#ffd60a'),
    new THREE.Color('#00e5ff'),
    new THREE.Color('#ff2e63')
  ]
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPositions[i * 3] = VAULT_X
    sparkPositions[i * 3 + 1] = VAULT_Y
    sparkPositions[i * 3 + 2] = -0.35
    const col = sparkPalette[i % sparkPalette.length]!
    sparkColors[i * 3] = col.r
    sparkColors[i * 3 + 1] = col.g
    sparkColors[i * 3 + 2] = col.b
  }
  const sparkGeo = trackGeo(new THREE.BufferGeometry())
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3))
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3))
  sparkMat = trackMat(new THREE.PointsMaterial({
    size: 0.17,
    map: createSoftGlowTexture('rgba(255,255,255,1)', 'rgba(255,214,10,0.55)'),
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  sparkPoints = new THREE.Points(sparkGeo, sparkMat)
  root.add(sparkPoints)
}

function launchVaultSparks(mode: 'doorSteam' | 'vaultBlast' = 'vaultBlast') {
  if (!sparkPositions || !sparkVelocities) return
  sparksLaunched = true
  const isBlast = mode === 'vaultBlast'
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPositions[i * 3] = VAULT_X + (Math.random() - 0.5) * (isBlast ? 0.72 : 0.25)
    sparkPositions[i * 3 + 1] = VAULT_Y + (Math.random() - 0.5) * 0.95
    sparkPositions[i * 3 + 2] = (isBlast ? VAULT_ROOT_Z : 0.11) + Math.random() * 0.14

    const angle = Math.random() * Math.PI * 2
    const spread = isBlast ? (0.85 + Math.random() * 3.1) : (0.9 + Math.random() * 2.1)
    sparkVelocities[i * 3] = Math.cos(angle) * spread * (isBlast ? 1 : 1.35)
    sparkVelocities[i * 3 + 1] = Math.sin(angle) * spread + (isBlast ? 0.7 : 0.35)
    sparkVelocities[i * 3 + 2] = isBlast ? (2.5 + Math.random() * 4.8) : (1.1 + Math.random() * 2.4)
  }
  if (sparkMat) {
    sparkMat.opacity = isBlast ? 1.0 : 0.88
  }
  if (sparkPoints) {
    ;(sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }
}

watch(() => props.phase, (next) => {
  phaseElapsed = 0
  if (next === 'ready') {
    blastSlide = 0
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
    blastSlide = 0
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
    camPos.set(7.4, 5.6, 14.2)
    camLook.set(0.0, 2.0, 0)
    currentFov = 58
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
    scene.value.background = campusBgColor.clone()
    scene.value.fog = new THREE.FogExp2('#090d1c', 0.028)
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
  aviationBeacons.length = 0
  partyWindows.length = 0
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

  // 1. Living Campus Duisburg Skyline animations (chimney & radio beacons, party lecture windows)
  for (const b of aviationBeacons) {
    const pulse = Math.sin(elapsed * b.speed + b.phase) > 0.25 ? 1 : 0.18
    b.mat.color.setRGB(1.0 * pulse, 0.18 * pulse, 0.38 * pulse)
  }
  for (const w of partyWindows) {
    const shimmer = 0.68 + 0.32 * Math.sin(elapsed * 2.8 + w.phase)
    w.mat.color.copy(w.baseColor).multiplyScalar(shimmer)
  }
  if (marqueeGlowMat) {
    marqueeGlowMat.opacity = 0.55 + Math.sin(elapsed * 2.4) * 0.16
  }

  // 2. Rising neon campus light-motes
  if (motePositions && moteSpeeds && motePoints) {
    for (let i = 0; i < MOTE_COUNT; i++) {
      let x = motePositions[i * 3]! + Math.sin(elapsed * 0.8 + i) * 0.22 * dt
      let y = motePositions[i * 3 + 1]! + moteSpeeds[i]! * dt
      if (y > 9.8) {
        y = -2.2
        x = (Math.random() - 0.5) * 22
      }
      motePositions[i * 3] = x
      motePositions[i * 3 + 1] = y
    }
    ;(motePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  // 3. Decay transient pulses
  errorFlash = Math.max(0, errorFlash - dt * 1.75)
  keyNudge = Math.max(0, keyNudge - dt * 5.0)
  cameraShake = Math.max(0, cameraShake - dt * 2.1)
  fovPunch = Math.max(0, fovPunch - dt * 16)

  // 4. Phase choreography
  const phase = props.phase
  let targetFov = 46
  let targetRoll = 0
  let inTunnelFactor = 0
  let beaconSpinSpeed = 2.2
  let beaconIntensity = 1.6

  if (phase === 'ready') {
    // Sweeping panoramic view framing LE, Hexagonal Universitätsbibliothek, Gesellschaftswissenschaften, Chimney & Stadtwald!
    desiredCamPos.set(
      Math.sin(elapsed * 0.24) * 3.4,
      2.8 + Math.cos(elapsed * 0.2) * 0.5,
      isPortrait ? 16.5 : 13.0
    )
    desiredCamLook.set(0, 1.7, 0)
    targetFov = 52
    targetRoll = Math.sin(elapsed * 0.2) * 0.015

    searchTargetL.set(Math.sin(elapsed * 0.58) * 5.2, 2.5 + Math.cos(elapsed * 0.42) * 2.2, 0)
    searchTargetR.set(-Math.sin(elapsed * 0.52 + 0.9) * 5.2, 2.7 + Math.sin(elapsed * 0.46) * 2.2, 0)
    if (searchBeamMatL) searchBeamMatL.opacity = 0.14
    if (searchBeamMatR) searchBeamMatR.opacity = 0.14
    if (searchLightL && searchBeamL) {
      searchLightL.intensity = 10
      searchLightL.target.position.copy(searchTargetL)
      searchBeamL.lookAt(searchTargetL)
    }
    if (searchLightR && searchBeamR) {
      searchLightR.intensity = 10
      searchLightR.target.position.copy(searchTargetR)
      searchBeamR.lookAt(searchTargetR)
    }
    if (bayHaloMat) {
      bayHaloMat.opacity = 0.45 + Math.sin(elapsed * 3.4) * 0.18
    }
    if (bayLockRingAMat) bayLockRingAMat.opacity = 0
    if (bayLockRingBMat) bayLockRingBMat.opacity = 0
    if (vaultLedMat) vaultLedMat.emissiveIntensity = 0.1
  } else if (phase === 'intro') {
    // Stage 1 (0.00s - 1.18s): Aerial swoop over the Hexagonal Universitätsbibliothek & LE facade!
    // Stage 2 (1.18s - 2.55s): Searchlights SNAP onto DU // LE Blast Doors -> banking drone dive!
    if (phaseElapsed < 1.18) {
      const p1 = easeInOutCubic(phaseElapsed / 1.18)
      desiredCamPos.set(
        THREE.MathUtils.lerp(7.4, -2.5, p1),
        THREE.MathUtils.lerp(5.6, 0.85, p1),
        THREE.MathUtils.lerp(14.2, 6.6, p1)
      )
      desiredCamLook.set(
        THREE.MathUtils.lerp(0.6, VAULT_X, p1),
        THREE.MathUtils.lerp(2.5, VAULT_Y + 0.7, p1),
        0
      )
      targetRoll = THREE.MathUtils.lerp(-0.14, 0.09, p1)
      targetFov = THREE.MathUtils.lerp(58, 50, p1)

      searchTargetL.set(
        Math.sin(phaseElapsed * 3.3) * 4.8,
        1.8 + Math.cos(phaseElapsed * 2.4) * 2.2,
        0
      )
      searchTargetR.set(
        -Math.sin(phaseElapsed * 2.9 + 0.6) * 4.8,
        2.0 + Math.sin(phaseElapsed * 2.6) * 2.0,
        0
      )
      if (searchBeamMatL) searchBeamMatL.opacity = 0.2
      if (searchBeamMatR) searchBeamMatR.opacity = 0.2
      if (searchLightL) searchLightL.intensity = 14
      if (searchLightR) searchLightR.intensity = 14
      if (bayLockRingAMat) bayLockRingAMat.opacity = 0
      if (bayLockRingBMat) bayLockRingBMat.opacity = 0
      beaconSpinSpeed = 5.5
      beaconIntensity = 2.8
    } else {
      if (!lockOnTriggered) {
        lockOnTriggered = true
        cameraShake = Math.max(cameraShake, 0.45)
        fovPunch = 6.0
      }
      const t2 = phaseElapsed - 1.18
      const p2 = easeInOutCubic(Math.min(1, t2 / 1.37))

      desiredCamPos.set(
        THREE.MathUtils.lerp(-2.5, VAULT_X + 0.16, p2),
        THREE.MathUtils.lerp(0.85, VAULT_Y + 0.12, p2),
        THREE.MathUtils.lerp(6.6, 3.25, p2)
      )
      desiredCamLook.set(VAULT_X, VAULT_Y, 0)
      targetRoll = THREE.MathUtils.lerp(0.09, 0, easeOutCubic(p2))
      targetFov = THREE.MathUtils.lerp(50, 44, p2)

      cameraShake = Math.max(cameraShake, 0.06 + p2 * p2 * 0.2)
      beaconSpinSpeed = 12.0
      beaconIntensity = 5.5

      const snap = easeOutCubic(Math.min(1, t2 / 0.24))
      searchTargetL.lerp(tmpPos.set(VAULT_X, VAULT_Y, 0), Math.min(1, snap * 0.36 + dt * 14))
      searchTargetR.lerp(tmpPos.set(VAULT_X, VAULT_Y, 0), Math.min(1, snap * 0.36 + dt * 14))
      if (searchBeamMatL) searchBeamMatL.opacity = THREE.MathUtils.lerp(0.28, 0.12, p2)
      if (searchBeamMatR) searchBeamMatR.opacity = THREE.MathUtils.lerp(0.28, 0.12, p2)
      if (searchLightL) searchLightL.intensity = THREE.MathUtils.lerp(20, 9, p2)
      if (searchLightR) searchLightR.intensity = THREE.MathUtils.lerp(20, 9, p2)

      if (bayLockRingA && bayLockRingAMat) {
        const ringP = Math.min(1, t2 / 0.78)
        const s = 0.85 + easeOutCubic(ringP) * 2.65
        bayLockRingA.scale.set(s, s, 1)
        bayLockRingA.rotation.z += dt * 2.4
        bayLockRingAMat.opacity = (1 - ringP) * 0.92
      }
      if (bayLockRingB && bayLockRingBMat) {
        const ringP = Math.min(1, Math.max(0, t2 - 0.1) / 0.72)
        const s = 0.7 + easeOutCubic(ringP) * 2.2
        bayLockRingB.scale.set(s, s, 1)
        bayLockRingBMat.opacity = (1 - ringP) * 0.88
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
    if (bayHaloMat) {
      bayHaloMat.opacity = 0.72 + Math.sin(elapsed * 8.5) * 0.25
    }
    if (vaultLedMat) vaultLedMat.emissiveIntensity = 0.1
  } else if (phase === 'doorOpening') {
    beaconSpinSpeed = 16.0
    beaconIntensity = 6.5

    if (phaseElapsed < 0.34) {
      const rattle = 0.015 + (phaseElapsed / 0.34) * 0.032
      blastSlide = Math.abs(Math.sin(phaseElapsed * 95)) * rattle
      cameraShake = Math.max(cameraShake, 0.16 + (phaseElapsed / 0.34) * 0.26)
      if (bayHaloMat) bayHaloMat.opacity = 0.9 + Math.sin(phaseElapsed * 44) * 0.25
    } else {
      if (!doorBurstTriggered) {
        doorBurstTriggered = true
        launchVaultSparks('doorSteam')
        cameraShake = Math.max(cameraShake, 0.68)
        fovPunch = 5.5
      }
      blastSlide = easeOutBack(Math.min(1, (phaseElapsed - 0.34) / 0.92))
    }

    const dolly = easeInOutCubic(Math.min(1, Math.max(0, phaseElapsed - 0.25) / 1.48))
    const endX = isPortrait ? VAULT_X : VAULT_X + 0.44
    const endY = isPortrait ? VAULT_Y - 0.42 : VAULT_Y - 0.02
    const endZ = isPortrait ? 2.95 : 2.18

    desiredCamPos.set(
      THREE.MathUtils.lerp(VAULT_X + 0.16, endX, dolly),
      THREE.MathUtils.lerp(VAULT_Y + 0.12, endY, dolly),
      THREE.MathUtils.lerp(3.25, endZ, dolly)
    )
    desiredCamLook.set(
      THREE.MathUtils.lerp(VAULT_X, isPortrait ? VAULT_X : VAULT_X + 0.42, dolly),
      THREE.MathUtils.lerp(VAULT_Y, isPortrait ? VAULT_Y - 0.42 : VAULT_Y - 0.02, dolly),
      VAULT_ROOT_Z
    )
    targetFov = THREE.MathUtils.lerp(44, 46, dolly)

    if (searchBeamMatL) searchBeamMatL.opacity = THREE.MathUtils.lerp(0.12, 0, Math.min(1, phaseElapsed / 0.6))
    if (searchBeamMatR) searchBeamMatR.opacity = THREE.MathUtils.lerp(0.12, 0, Math.min(1, phaseElapsed / 0.6))
    if (searchLightL) searchLightL.intensity = THREE.MathUtils.lerp(9, 0, Math.min(1, phaseElapsed / 0.7))
    if (searchLightR) searchLightR.intensity = THREE.MathUtils.lerp(9, 0, Math.min(1, phaseElapsed / 0.7))
    if (bayLockRingAMat) bayLockRingAMat.opacity = 0
    if (bayLockRingBMat) bayLockRingBMat.opacity = 0

    if (bayHaloMat && phaseElapsed >= 0.34) {
      bayHaloMat.opacity = THREE.MathUtils.lerp(0.95, 0.22, dolly)
    }
    if (vaultInnerLight) {
      vaultInnerLight.intensity = THREE.MathUtils.lerp(1.2, 3.4, dolly)
    }
    if (vaultLedMat) {
      const boot = phaseElapsed > 1.12 ? (Math.sin(phaseElapsed * 48) > -0.2 ? 2.2 : 0.4) : 0.1
      vaultLedMat.color.set('#ffd60a')
      vaultLedMat.emissive.set('#ffd60a')
      vaultLedMat.emissiveIntensity = phaseElapsed > 1.38 ? 2.1 : boot
    }
  } else if (phase === 'pinEntry') {
    blastSlide = THREE.MathUtils.lerp(blastSlide, 1.0, Math.min(1, dt * 8))
    if (searchBeamMatL) searchBeamMatL.opacity = 0
    if (searchBeamMatR) searchBeamMatR.opacity = 0
    if (searchLightL) searchLightL.intensity = 0
    if (searchLightR) searchLightR.intensity = 0
    if (bayLockRingAMat) bayLockRingAMat.opacity = 0
    if (bayLockRingBMat) bayLockRingBMat.opacity = 0

    beaconSpinSpeed = 2.8
    beaconIntensity = 2.2

    const baseX = isPortrait ? VAULT_X : VAULT_X + 0.44
    const baseY = isPortrait ? VAULT_Y - 0.42 : VAULT_Y - 0.02
    const baseZ = isPortrait ? 2.95 : 2.18

    const swayX = Math.sin(elapsed * 0.65) * 0.036
    const swayY = Math.cos(elapsed * 0.5) * 0.024
    const nudgeZ = -keyNudge * 0.055

    desiredCamPos.set(baseX + swayX, baseY + swayY, baseZ + nudgeZ)
    desiredCamLook.set(
      isPortrait ? VAULT_X : VAULT_X + 0.42,
      isPortrait ? VAULT_Y - 0.42 : VAULT_Y - 0.02,
      VAULT_ROOT_Z
    )

    if (bayHaloMat) {
      bayHaloMat.opacity = 0.22 + Math.sin(elapsed * 3.0) * 0.08
    }
    if (vaultLedMat) {
      if (errorFlash > 0.02) {
        vaultLedMat.color.set('#ff2e63')
        vaultLedMat.emissive.set('#ff2e63')
        vaultLedMat.emissiveIntensity = 2.2 + errorFlash * 5.2
      } else {
        vaultLedMat.color.set('#ffd60a')
        vaultLedMat.emissive.set('#ffd60a')
        vaultLedMat.emissiveIntensity = 1.6 + Math.sin(elapsed * 4.0) * 0.45 + keyNudge * 1.4
      }
    }
  } else if (phase === 'unlocking' || phase === 'revealed') {
    const t = phaseElapsed
    blastSlide = THREE.MathUtils.lerp(blastSlide, 1.0, Math.min(1, dt * 8))
    beaconSpinSpeed = 14.0
    beaconIntensity = 5.0

    if (vaultLedMat) {
      vaultLedMat.color.set('#00e5ff')
      vaultLedMat.emissive.set('#00e5ff')
      vaultLedMat.emissiveIntensity = 5.2 + Math.sin(elapsed * 24) * 0.9
    }

    if (t >= 0.18 && t < 1.32) {
      const spinProgress = (t - 0.18) / 1.14
      wheelSpinVel = THREE.MathUtils.lerp(5.5, 28.0, spinProgress)
      wheelTargetOffset += wheelSpinVel * dt
      cameraShake = Math.max(cameraShake, 0.14 + spinProgress * 0.42)
    }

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

    if (t >= 1.32) {
      if (tunnelGroup) tunnelGroup.visible = true
      if (backPortalSeal) backPortalSeal.visible = false
    }

    if (t >= 1.38) {
      if (!sparksLaunched) {
        launchVaultSparks('vaultBlast')
        cameraShake = 0.85
        fovPunch = 6
      }
      const openP = easeOutCubic(Math.min(1, (t - 1.38) / 0.52))
      vaultDoorAngle = 2.24 * openP

      if (vaultInnerLight) {
        vaultInnerLight.intensity = THREE.MathUtils.lerp(3.2, 22.0, openP)
      }
      if (vaultConeMat && vaultConeMesh) {
        const fadeOut = t > 1.9 ? Math.max(0, 1 - (t - 1.9) / 0.55) : 1
        vaultConeMat.opacity = Math.min(0.65, openP * 0.72) * fadeOut
        const s = 0.65 + openP * 1.15
        vaultConeMesh.scale.set(s, s, 1 + openP * 0.7)
      }
    }

    if (t >= 4.72 && !titleDropTriggered) {
      titleDropTriggered = true
      cameraShake = Math.max(cameraShake, 1.05)
      fovPunch = 14
    }

    if (t < 1.62) {
      const centerP = easeOutCubic(Math.min(1, t / 0.5))
      desiredCamPos.set(
        THREE.MathUtils.lerp(camPos.x, VAULT_X, centerP),
        THREE.MathUtils.lerp(camPos.y, VAULT_Y, centerP),
        THREE.MathUtils.lerp(2.18, 1.56, easeInOutCubic(Math.min(1, t / 1.38)))
      )
      desiredCamLook.set(VAULT_X, VAULT_Y, -3.5)
      targetFov = THREE.MathUtils.lerp(46, 54, Math.min(1, t / 1.38))
    } else {
      const runDur = 8.32
      const u = Math.min(1, (t - 1.62) / runDur)
      const inChorus = t >= 4.72 ? Math.min(1, (t - 4.72) / 0.6) : 0
      const travelU = 0.24 * u + 0.76 * Math.pow(u, 1.62)
      inTunnelFactor = Math.min(1, u * 7.5)

      const localZ = THREE.MathUtils.lerp(1.56, -TUNNEL_LENGTH + 0.9, travelU)
      const curOff = getTunnelOffset(localZ)
      const lookZ = localZ - (5.2 + u * 6.8)
      const aheadOff = getTunnelOffset(lookZ)

      const lowRide = -curOff.radius * 0.16 * inTunnelFactor
      desiredCamPos.set(
        VAULT_X + curOff.x,
        VAULT_Y + curOff.y + lowRide,
        VAULT_ROOT_Z + localZ
      )
      desiredCamLook.set(
        VAULT_X + aheadOff.x,
        VAULT_Y + aheadOff.y + lowRide * 0.35,
        VAULT_ROOT_Z + lookZ
      )

      const lateralSlope = (aheadOff.x - curOff.x) / 6.0
      targetRoll = THREE.MathUtils.clamp(-lateralSlope * 0.7, -0.34, 0.34) + Math.sin(u * Math.PI * 5) * (0.04 + inChorus * 0.03)
      targetFov = THREE.MathUtils.lerp(54, 114, Math.pow(u, 0.95))
      cameraShake = Math.max(cameraShake, 0.14 + Math.pow(u, 1.35) * 0.45 + inChorus * 0.12)

      if (tunnelRiderLight) {
        tunnelRiderLight.position.set(curOff.x, curOff.y + 0.4, localZ - 2.6)
        tunnelRiderLight.intensity = 14 + u * 26
      }

      for (const ring of boostRings) {
        if (!ring.passed && localZ <= ring.z + 0.7) {
          ring.passed = true
          fovPunch = Math.max(fovPunch, 5.2)
          cameraShake = Math.max(cameraShake, 0.48)
        }
      }

      if (tunnelBoostTex) {
        tunnelBoostTex.offset.y -= dt * (4.0 + u * 20.0 + inChorus * 5.0)
      }

      for (let i = 0; i < tunnelArches.length; i++) {
        const arch = tunnelArches[i]!
        const distAhead = localZ - arch.z
        const proximity = distAhead > -1 && distAhead < 9 ? 1 - Math.abs(distAhead - 2.8) / 6.2 : 0
        const wave = 0.5 + 0.5 * Math.sin(elapsed * (14 + inChorus * 8) - i * 0.65)
        const boostGlow = Math.max(proximity, wave * (0.45 + inChorus * 0.25))
        tmpColor.copy(arch.baseColor).lerp(whiteHotColor, Math.min(1, boostGlow * 0.8))
        arch.neonMat.color.copy(tmpColor)
      }

      if (warpStreaksInst) {
        const speedMult = 0.7 + u * 2.9 + inChorus * 0.55
        for (let i = 0; i < WARP_STREAK_COUNT; i++) {
          const s = warpStreaks[i]!
          s.z += s.speed * speedMult * dt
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

    for (const r of boostRings) {
      r.mesh.rotation.z += dt * r.spinSpeed
    }
    if (exitPortalRingA) exitPortalRingA.rotation.z += dt * 3.8
    if (exitPortalRingB) exitPortalRingB.rotation.z -= dt * 5.2
  }

  if (beaconHeadL) beaconHeadL.rotation.y += dt * beaconSpinSpeed
  if (beaconHeadR) beaconHeadR.rotation.y -= dt * beaconSpinSpeed
  if (beaconLightL) beaconLightL.intensity = beaconIntensity * (0.7 + 0.3 * Math.sin(elapsed * beaconSpinSpeed))
  if (beaconLightR) beaconLightR.intensity = beaconIntensity * (0.7 + 0.3 * Math.cos(elapsed * beaconSpinSpeed))

  if (scene.value && scene.value.fog instanceof THREE.FogExp2) {
    fogColorWork.copy(campusBgColor).lerp(tunnelBgColor, inTunnelFactor)
    scene.value.fog.color.copy(fogColorWork)
    scene.value.fog.density = THREE.MathUtils.lerp(0.028, 0.022, inTunnelFactor)
    if (scene.value.background instanceof THREE.Color) {
      scene.value.background.copy(fogColorWork)
    }
  }

  const leafHalfW = (BAY_W * 0.505) / 2
  const slideOffset = blastSlide * (BAY_W * 0.58)
  if (blastDoorLeft) {
    blastDoorLeft.position.x = VAULT_X - leafHalfW - slideOffset
  }
  if (blastDoorRight) {
    blastDoorRight.position.x = VAULT_X + leafHalfW + slideOffset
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

  if (sparksLaunched && sparkPositions && sparkVelocities && sparkPoints && sparkMat) {
    if (phase === 'doorOpening') {
      sparkMat.opacity = Math.max(0, sparkMat.opacity - dt * 0.65)
    } else {
      sparkMat.opacity = Math.min(1, sparkMat.opacity + dt * 7)
    }
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparkVelocities[i * 3]! *= 1 - dt * 0.85
      sparkVelocities[i * 3 + 1]! -= dt * (phase === 'doorOpening' ? 0.6 : 2.2)
      sparkVelocities[i * 3 + 2]! *= 1 - dt * 0.55

      sparkPositions[i * 3]! += sparkVelocities[i * 3]! * dt
      sparkPositions[i * 3 + 1]! += sparkVelocities[i * 3 + 1]! * dt
      sparkPositions[i * 3 + 2]! += sparkVelocities[i * 3 + 2]! * dt
    }
    ;(sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  } else if (sparkMat) {
    sparkMat.opacity = 0
  }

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
    :position="[7.4, 5.6, 14.2]"
    :fov="58"
    :near="0.05"
    :far="180"
  />

  <!-- Campus Duisburg Stadtwald Twilight + Moonlight + Neon Party Rim Lights -->
  <TresAmbientLight
    color="#435584"
    :intensity="1.15"
  />
  <TresHemisphereLight
    color="#93c5fd"
    ground-color="#152b22"
    :intensity="0.95"
  />
  <TresDirectionalLight
    color="#e2efff"
    :intensity="1.6"
    :position="[-7, 10, 9]"
    cast-shadow
  />
  <TresPointLight
    color="#ff2e63"
    :intensity="4.2"
    :distance="24"
    :position="[-7.5, 4.5, 5.5]"
  />
  <TresPointLight
    color="#00e5ff"
    :intensity="4.4"
    :distance="24"
    :position="[7.5, 4.5, 5.5]"
  />

  <TresGroup ref="rootGroupRef" />
</template>
