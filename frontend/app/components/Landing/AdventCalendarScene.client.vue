<script setup lang="ts">
import { shallowRef, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTres, useLoop } from '@tresjs/core'

export type VaultPhase = 'intro' | 'doorOpening' | 'pinEntry' | 'unlocking' | 'revealed'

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

// Shuffled 1..24 calendar numbers with "7" placed at (col=2, row=1) -> index 8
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

// Animated scene handles
let door7Pivot: THREE.Group | null = null
let door7HaloMat: THREE.MeshBasicMaterial | null = null
let vaultDoorPivot: THREE.Group | null = null
let vaultWheel: THREE.Group | null = null
let vaultLedMat: THREE.MeshStandardMaterial | null = null
let vaultInnerLight: THREE.PointLight | null = null
let door7SpotLight: THREE.SpotLight | null = null
let vaultConeMat: THREE.MeshBasicMaterial | null = null
let vaultConeMesh: THREE.Mesh | null = null
let portalRing1: THREE.Mesh | null = null
let portalRing2: THREE.Mesh | null = null
let starTopMesh: THREE.Mesh | null = null
let candleLightL: THREE.PointLight | null = null
let candleLightR: THREE.PointLight | null = null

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
const SNOW_COUNT = 220

// Vault unlock explosion sparks
let sparkPoints: THREE.Points | null = null
let sparkPositions: Float32Array | null = null
let sparkVelocities: Float32Array | null = null
let sparkMat: THREE.PointsMaterial | null = null
const SPARK_COUNT = 160
let sparksLaunched = false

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
let boltClunkTriggered = [false, false, false, false]

const camPos = new THREE.Vector3(0.4, 0.9, 6.2)
const camLook = new THREE.Vector3(DOOR7_X, DOOR7_Y, 0)
const desiredCamPos = new THREE.Vector3()
const desiredCamLook = new THREE.Vector3()
let currentFov = 44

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
  const c1 = 1.35
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2)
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

  // Festive color palette per door
  const palettes = [
    { bg1: '#7f1622', bg2: '#4c0b13', accent: '#e5b24c' }, // Crimson
    { bg1: '#154434', bg2: '#0b261d', accent: '#e5b24c' }, // Pine green
    { bg1: '#1b2b4a', bg2: '#0f182c', accent: '#d9b56c' }, // Winter navy
    { bg1: '#591d2b', bg2: '#330e17', accent: '#f0c45c' } // Mulled wine
  ]
  const pal = isHero7
    ? { bg1: '#9c1724', bg2: '#4f0811', accent: '#ffd56b' }
    : palettes[num % palettes.length]!

  const grad = ctx.createLinearGradient(0, 0, 256, 256)
  grad.addColorStop(0, pal.bg1)
  grad.addColorStop(1, pal.bg2)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  // Subtle decorative diagonal winter sheen
  ctx.strokeStyle = isHero7 ? 'rgba(255, 218, 120, 0.22)' : 'rgba(255, 255, 255, 0.06)'
  ctx.lineWidth = isHero7 ? 3 : 2
  for (let i = -256; i < 512; i += 32) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i + 256, 256)
    ctx.stroke()
  }

  // Ornate border frame
  ctx.strokeStyle = pal.accent
  ctx.lineWidth = isHero7 ? 10 : 5
  ctx.strokeRect(14, 14, 228, 228)

  ctx.strokeStyle = isHero7 ? 'rgba(255, 236, 170, 0.7)' : 'rgba(255, 220, 150, 0.35)'
  ctx.lineWidth = 2
  ctx.strokeRect(26, 26, 204, 204)

  // Corner snowflake dots
  ctx.fillStyle = pal.accent
  const corners = [
    [36, 36],
    [220, 36],
    [36, 220],
    [220, 220]
  ]
  for (const [cx, cy] of corners) {
    ctx.beginPath()
    ctx.arc(cx!, cy!, isHero7 ? 6 : 4, 0, Math.PI * 2)
    ctx.fill()
  }

  // Hero 7 radial halo behind the numeral
  if (isHero7) {
    const halo = ctx.createRadialGradient(128, 128, 12, 128, 128, 92)
    halo.addColorStop(0, 'rgba(255, 210, 90, 0.45)')
    halo.addColorStop(1, 'rgba(255, 210, 90, 0)')
    ctx.fillStyle = halo
    ctx.fillRect(28, 28, 200, 200)
  }

  // Crisp festive numeral
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = isHero7 ? '800 132px Georgia, serif' : '700 84px Georgia, serif'
  ctx.shadowColor = isHero7 ? 'rgba(255, 196, 60, 0.85)' : 'rgba(0, 0, 0, 0.65)'
  ctx.shadowBlur = isHero7 ? 20 : 8
  ctx.shadowOffsetY = 4
  ctx.fillStyle = isHero7 ? '#ffe89e' : '#f4e4bc'
  ctx.fillText(String(num), 128, isHero7 ? 132 : 134)

  if (isHero7) {
    ctx.shadowBlur = 0
    ctx.font = '700 20px "Barlow Condensed", sans-serif'
    ctx.fillStyle = '#ffd56b'
    ctx.fillText('★ TÜRCHEN ★', 128, 52)
  }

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

function createCheckeredChamberTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const step = 32
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const even = ((x / step) + (y / step)) % 2 === 0
      ctx.fillStyle = even ? '#261b0c' : '#e0a92d'
      ctx.fillRect(x, y, step, step)
    }
  }
  const tex = trackTex(new THREE.CanvasTexture(canvas))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2, 2)
  return tex
}

function buildScene(root: THREE.Group) {
  // Shared PBR materials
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

  // Build front cabinet body out of 4 surrounding blocks around Door 7's cutout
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

  // Top strip, bottom strip, left strip, right strip
  addCabinetBlock(leftEdge, rightEdge, holeT, topEdge)
  addCabinetBlock(leftEdge, rightEdge, botEdge, holeB)
  addCabinetBlock(leftEdge, holeL, holeB, holeT)
  addCabinetBlock(holeR, rightEdge, holeB, holeT)

  // Outer ornamental pilasters & horizontal cornices
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.32, cabH + 0.25, cabDepth + 0.14))
  for (const sx of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, crimsonTrimMat)
    pillar.position.set(sx * (cabW / 2 + 0.12), 0, -cabDepth / 2 + 0.03)
    pillar.castShadow = true
    pillar.receiveShadow = true
    root.add(pillar)

    // Gold vertical beading on pillar
    const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, cabH + 0.15, 0.08)), goldMat)
    trim.position.set(sx * (cabW / 2 + 0.12), 0, 0.08)
    root.add(trim)
  }

  // Base plinth & top cornice
  const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cabW + 0.72, 0.34, cabDepth + 0.35)), darkWoodMat)
  plinth.position.set(0, -cabH / 2 - 0.16, -cabDepth / 2 + 0.08)
  plinth.receiveShadow = true
  root.add(plinth)

  const cornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cabW + 0.64, 0.26, cabDepth + 0.26)), crimsonTrimMat)
  cornice.position.set(0, cabH / 2 + 0.12, -cabDepth / 2 + 0.06)
  root.add(cornice)

  // Pitched Chalet Gable & Roof with Snow Drifts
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

  // Sloped roof eaves + thick winter snow cap
  const slopeLen = Math.hypot(cabW / 2 + 0.55, 1.85)
  const slopeAngle = Math.atan2(1.85, cabW / 2 + 0.55)
  const roofGeo = trackGeo(new THREE.BoxGeometry(slopeLen, 0.18, cabDepth + 0.65))
  const snowGeo = trackGeo(new THREE.BoxGeometry(slopeLen + 0.08, 0.14, cabDepth + 0.72))

  for (const dir of [-1, 1]) {
    const roofSlope = new THREE.Mesh(roofGeo, darkWoodMat)
    roofSlope.position.set(dir * (cabW / 4 + 0.16), cabH / 2 + 1.15, -cabDepth / 2 + 0.14)
    roofSlope.rotation.z = -dir * slopeAngle
    roofSlope.castShadow = true
    root.add(roofSlope)

    const snowCap = new THREE.Mesh(snowGeo, snowMat)
    snowCap.position.set(dir * (cabW / 4 + 0.16), cabH / 2 + 1.29, -cabDepth / 2 + 0.14)
    snowCap.rotation.z = -dir * slopeAngle
    root.add(snowCap)
  }

  // Header sign plaque ("ECG ADVENTSKALENDER")
  const bannerTex = createBannerTexture()
  const bannerMat = trackMat(new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.45,
    metalness: 0.25
  }))
  const bannerMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.72, 0.1)), bannerMat)
  bannerMesh.position.set(0, cabH / 2 + 0.78, 0.06)
  root.add(bannerMesh)

  // Glowing Golden Star perched at roof peak
  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.32, 0))
  starTopMesh = new THREE.Mesh(starGeo, brightGoldMat)
  starTopMesh.position.set(0, cabH / 2 + 2.28, 0.12)
  starTopMesh.scale.set(1, 1.2, 0.42)
  root.add(starTopMesh)

  // Twinkling Fairy Lights along the eaves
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

  // Snowy floor plane + festive warm lanterns flanking the cabinet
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

    const light = new THREE.PointLight('#ffaa44', 2.2, 6.5, 1.8)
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
        // Raised glowing golden surround bezel around Door 7's cutout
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

        // Subtle golden pulsing halo behind Door 7 frame
        door7HaloMat = trackMat(new THREE.MeshBasicMaterial({
          map: createSoftGlowTexture('rgba(255, 224, 120, 0.85)', 'rgba(245, 160, 20, 0.28)'),
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        }))
        const haloMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.75, 1.75)), door7HaloMat)
        haloMesh.position.set(dx, dy, 0.005)
        root.add(haloMesh)

        // Hinged Door 7 Pivot on the LEFT edge -> swings outward to the left
        door7Pivot = new THREE.Group()
        door7Pivot.position.set(dx - DOOR_W / 2, dy, 0.04)
        root.add(door7Pivot)

        const doorMesh = new THREE.Mesh(doorSlabGeo, doorMats)
        doorMesh.position.set(DOOR_W / 2, 0, 0)
        doorMesh.castShadow = true
        door7Pivot.add(doorMesh)

        // Ornate brass handle on Door 7 right edge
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
  // 3. SECRET ARMORED STEEL & BRASS VAULT SAFE BEHIND TÜRCHEN 7
  // =========================================================================
  const vaultRoot = new THREE.Group()
  vaultRoot.position.set(DOOR7_X, DOOR7_Y, -0.04)
  root.add(vaultRoot)

  // Deep interior racing-gold chamber behind the vault door
  const chamberD = 1.65
  const chamberW = DOOR_W * 0.96
  const chamberH = DOOR_H * 0.96
  const checkeredTex = createCheckeredChamberTexture()
  const chamberWallMat = trackMat(new THREE.MeshStandardMaterial({
    map: checkeredTex,
    roughness: 0.45,
    metalness: 0.35,
    emissive: '#3d2506',
    emissiveIntensity: 0.5
  }))

  const floorC = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(chamberW, 0.05, chamberD)), chamberWallMat)
  floorC.position.set(0, -chamberH / 2 + 0.025, -chamberD / 2 - 0.05)
  vaultRoot.add(floorC)
  const ceilC = floorC.clone()
  ceilC.position.set(0, chamberH / 2 - 0.025, -chamberD / 2 - 0.05)
  vaultRoot.add(ceilC)
  const leftC = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, chamberH, chamberD)), chamberWallMat)
  leftC.position.set(-chamberW / 2 + 0.025, 0, -chamberD / 2 - 0.05)
  vaultRoot.add(leftC)
  const rightC = leftC.clone()
  rightC.position.set(chamberW / 2 - 0.025, 0, -chamberD / 2 - 0.05)
  vaultRoot.add(rightC)

  // Radiant Golden Back Portal inside the chamber
  const backCoreMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffdf78' }))
  const backCore = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(chamberW, chamberH)), backCoreMat)
  backCore.position.set(0, 0, -chamberD - 0.02)
  vaultRoot.add(backCore)

  // Spinning golden energy rings inside the vault tunnel
  const ringMat1 = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffe27a',
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide
  }))
  const ringMat2 = trackMat(new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide
  }))
  portalRing1 = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.18, 0.26, 32)), ringMat1)
  portalRing1.position.set(0, 0, -0.78)
  vaultRoot.add(portalRing1)

  portalRing2 = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.28, 0.34, 6)), ringMat2)
  portalRing2.position.set(0, 0, -1.12)
  vaultRoot.add(portalRing2)

  // Heavy Steel Safe Outer Casing Frame
  const frameT = 0.075
  const frameD = 0.24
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

  // Corner steel rivets on the safe casing
  const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 10))
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rivet = new THREE.Mesh(rivetGeo, goldMat)
      rivet.rotation.x = Math.PI / 2
      rivet.position.set(sx * (chamberW / 2 - 0.036), sy * (chamberH / 2 - 0.036), 0.018)
      vaultRoot.add(rivet)
    }
  }

  // Heavy Armored Vault Door (hinged on the RIGHT side -> swings outward right!)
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

  // Inner armored recessed plate on front of vault door
  const innerPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(vDoorW * 0.84, vDoorH * 0.82, 0.022)),
    darkSteelMat
  )
  innerPlate.position.set(-vDoorW / 2, 0, vDoorD / 2 + 0.008)
  vaultDoorPivot.add(innerPlate)

  // Brass corner hinge barrels on right edge of vault door
  const hingeGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.13, 12))
  for (const hy of [-0.24, 0.24]) {
    const hinge = new THREE.Mesh(hingeGeo, goldMat)
    hinge.position.set(-0.005, hy, vDoorD / 2 + 0.01)
    vaultDoorPivot.add(hinge)
  }

  // Status LED Lightbar across top of vault door
  vaultLedMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#f5b700',
    emissive: '#f5b700',
    emissiveIntensity: 2.0,
    roughness: 0.2
  }))
  const ledBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(vDoorW * 0.54, 0.036, 0.026)), vaultLedMat)
  ledBar.position.set(-vDoorW / 2, vDoorH * 0.35, vDoorD / 2 + 0.018)
  vaultDoorPivot.add(ledBar)

  // Sculpted mini digital keypad plate on bottom-right of vault door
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

  // 4 Heavy Steel Locking Bolts that physically retract during unlock
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 12))
  const boltConfigs: Array<{ pos: [number, number, number], rotZ: number, retract: [number, number, number] }> = [
    // Left-upper bolt -> retracts right (+X)
    { pos: [-vDoorW - 0.02, 0.18, 0], rotZ: Math.PI / 2, retract: [0.11, 0, 0] },
    // Left-lower bolt -> retracts right (+X)
    { pos: [-vDoorW - 0.02, -0.18, 0], rotZ: Math.PI / 2, retract: [0.11, 0, 0] },
    // Top bolt -> retracts down (-Y)
    { pos: [-vDoorW / 2, vDoorH / 2 + 0.02, 0], rotZ: 0, retract: [0, -0.11, 0] },
    // Bottom bolt -> retracts up (+Y)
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

  // Interior Vault Golden Surge Light
  vaultInnerLight = new THREE.PointLight('#ffbf47', 0.8, 7.5, 1.5)
  vaultInnerLight.position.set(0, 0, -0.55)
  vaultRoot.add(vaultInnerLight)

  // Volumetric God-Ray Light Cone bursting out of the open vault
  vaultConeMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#ffd566',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }))
  const coneGeo = trackGeo(new THREE.ConeGeometry(1.15, 2.8, 28, 1, true))
  coneGeo.rotateX(-Math.PI / 2)
  vaultConeMesh = new THREE.Mesh(coneGeo, vaultConeMat)
  vaultConeMesh.position.set(0, 0, 1.05)
  vaultRoot.add(vaultConeMesh)

  // Focused Golden Spotlight onto Türchen 7
  door7SpotLight = new THREE.SpotLight('#ffd888', 6.5, 12, Math.PI * 0.24, 0.55, 1.4)
  door7SpotLight.position.set(DOOR7_X + 0.8, DOOR7_Y + 1.5, 3.6)
  door7SpotLight.target.position.set(DOOR7_X, DOOR7_Y, 0)
  door7SpotLight.castShadow = true
  root.add(door7SpotLight)
  root.add(door7SpotLight.target)

  // =========================================================================
  // 4. DRIFTING WINTER SNOWFLAKES & GOLDEN STARDUST
  // =========================================================================
  snowPositions = new Float32Array(SNOW_COUNT * 3)
  snowSpeeds = new Float32Array(SNOW_COUNT)
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 14
    snowPositions[i * 3 + 1] = (Math.random() - 0.5) * 9
    snowPositions[i * 3 + 2] = Math.random() * 7 - 1.2
    snowSpeeds[i] = 0.28 + Math.random() * 0.55
  }
  const snowParticlesGeo = trackGeo(new THREE.BufferGeometry())
  snowParticlesGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3))
  const snowPointMat = trackMat(new THREE.PointsMaterial({
    size: 0.085,
    map: createSoftGlowTexture('rgba(255,255,255,0.95)', 'rgba(200,228,255,0.45)'),
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  snowPoints = new THREE.Points(snowParticlesGeo, snowPointMat)
  root.add(snowPoints)

  // =========================================================================
  // 5. EXPLOSIVE GOLDEN SPARK BURST (fires when the safe opens!)
  // =========================================================================
  sparkPositions = new Float32Array(SPARK_COUNT * 3)
  sparkVelocities = new Float32Array(SPARK_COUNT * 3)
  const sparkColors = new Float32Array(SPARK_COUNT * 3)
  const palette = [
    new THREE.Color('#fff5c0'),
    new THREE.Color('#ffd045'),
    new THREE.Color('#ff8c1a'),
    new THREE.Color('#fde047')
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
    size: 0.14,
    map: createSoftGlowTexture('rgba(255,252,225,1)', 'rgba(255,180,35,0.5)'),
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }))
  sparkPoints = new THREE.Points(sparkGeo, sparkMat)
  root.add(sparkPoints)
}

function launchVaultSparks() {
  if (!sparkPositions || !sparkVelocities) return
  sparksLaunched = true
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPositions[i * 3] = DOOR7_X + (Math.random() - 0.5) * 0.55
    sparkPositions[i * 3 + 1] = DOOR7_Y + (Math.random() - 0.5) * 0.55
    sparkPositions[i * 3 + 2] = -0.25 + Math.random() * 0.15

    const angle = Math.random() * Math.PI * 2
    const spread = 0.65 + Math.random() * 2.2
    sparkVelocities[i * 3] = Math.cos(angle) * spread
    sparkVelocities[i * 3 + 1] = Math.sin(angle) * spread + 0.55
    sparkVelocities[i * 3 + 2] = 1.9 + Math.random() * 3.6
  }
  if (sparkPoints) {
    ;(sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }
}

watch(() => props.phase, (next) => {
  phaseElapsed = 0
  if (next === 'intro') {
    door7Angle = 0
    vaultDoorAngle = 0
    sparksLaunched = false
    boltClunkTriggered = [false, false, false, false]
    for (const b of vaultBolts) b.retracted = 0
  }
  if (next === 'unlocking') {
    sparksLaunched = false
    boltClunkTriggered = [false, false, false, false]
    cameraShake = Math.max(cameraShake, 0.25)
  }
})

watch(() => props.dialPulse, () => {
  wheelTargetOffset += Math.PI / 5 // +36° mechanical brass wheel click
  keyNudge = 1.0
})

watch(() => props.errorPulse, () => {
  errorFlash = 1.0
  cameraShake = 0.85
  wheelTargetOffset -= Math.PI * 0.65 // spring snapback
})

onMounted(() => {
  if (scene.value) {
    scene.value.background = new THREE.Color('#070b15')
    scene.value.fog = new THREE.FogExp2('#070b15', 0.048)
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
})

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const dt = Math.min(delta, 0.05)
  elapsed += dt
  phaseElapsed += dt

  const cam = cameraRef.value
  const aspect = sizes.aspectRatio.value || 1.5
  const isPortrait = aspect < 1.05

  // 1. Ambient festive lights, twinkling fairy bulbs, golden star & candlelight flicker
  for (const b of fairyBulbs) {
    b.mat.emissiveIntensity = b.baseIntensity + Math.sin(elapsed * 3.2 + b.phase) * 0.7
  }
  if (starTopMesh) {
    starTopMesh.rotation.y = Math.sin(elapsed * 1.1) * 0.35
  }
  if (candleLightL) {
    candleLightL.intensity = 2.0 + Math.sin(elapsed * 11.3) * 0.25 + Math.cos(elapsed * 17.7) * 0.14
  }
  if (candleLightR) {
    candleLightR.intensity = 2.0 + Math.cos(elapsed * 10.7) * 0.25 + Math.sin(elapsed * 15.9) * 0.14
  }
  if (portalRing1) portalRing1.rotation.z += dt * 1.4
  if (portalRing2) portalRing2.rotation.z -= dt * 2.1

  // 2. Drifting 3D winter snow
  if (snowPositions && snowSpeeds && snowPoints) {
    for (let i = 0; i < SNOW_COUNT; i++) {
      let x = snowPositions[i * 3]! + Math.sin(elapsed * 0.7 + i) * 0.16 * dt
      let y = snowPositions[i * 3 + 1]! - snowSpeeds[i]! * dt
      if (y < -4.2) {
        y = 4.6
        x = (Math.random() - 0.5) * 14
      }
      snowPositions[i * 3] = x
      snowPositions[i * 3 + 1] = y
    }
    ;(snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  // 3. Decay transient pulses
  errorFlash = Math.max(0, errorFlash - dt * 1.75)
  keyNudge = Math.max(0, keyNudge - dt * 5.0)
  cameraShake = Math.max(0, cameraShake - dt * 1.9)

  // 4. Phase-specific animation choreography
  const phase = props.phase
  let targetFov = 44
  let camRoll = 0

  if (phase === 'intro') {
    const p = easeOutCubic(phaseElapsed / 0.95)
    desiredCamPos.set(
      THREE.MathUtils.lerp(0.6, DOOR7_X + 0.12, p),
      THREE.MathUtils.lerp(1.15, DOOR7_Y + 0.14, p),
      THREE.MathUtils.lerp(6.4, 3.35, p)
    )
    desiredCamLook.set(DOOR7_X, DOOR7_Y, 0)

    if (door7HaloMat) {
      door7HaloMat.opacity = 0.55 + Math.sin(elapsed * 5.0) * 0.25
    }
  } else if (phase === 'doorOpening') {
    // Türchen 7 swings wide open (0 -> -130°) revealing the gleaming steel vault safe!
    const swing = easeOutBack(Math.min(1, phaseElapsed / 1.15))
    door7Angle = -2.26 * swing

    const dolly = easeInOutCubic(Math.min(1, phaseElapsed / 1.45))
    const endX = isPortrait ? DOOR7_X : DOOR7_X + 0.34
    const endY = isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02
    const endZ = isPortrait ? 2.38 : 1.78

    desiredCamPos.set(
      THREE.MathUtils.lerp(DOOR7_X + 0.12, endX, dolly),
      THREE.MathUtils.lerp(DOOR7_Y + 0.14, endY, dolly),
      THREE.MathUtils.lerp(3.35, endZ, dolly)
    )
    desiredCamLook.set(
      THREE.MathUtils.lerp(DOOR7_X, isPortrait ? DOOR7_X : DOOR7_X + 0.32, dolly),
      THREE.MathUtils.lerp(DOOR7_Y, isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02, dolly),
      -0.06
    )

    if (door7HaloMat) {
      door7HaloMat.opacity = THREE.MathUtils.lerp(0.75, 0.25, dolly)
    }
    if (vaultInnerLight) {
      vaultInnerLight.intensity = THREE.MathUtils.lerp(0.8, 2.2, dolly)
    }
  } else if (phase === 'pinEntry') {
    door7Angle = THREE.MathUtils.lerp(door7Angle, -2.26, Math.min(1, dt * 8))

    // Responsive framing so the 3D Safe stays cleanly visible alongside/above the keypad
    const baseX = isPortrait ? DOOR7_X : DOOR7_X + 0.34
    const baseY = isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02
    const baseZ = isPortrait ? 2.38 : 1.78

    const swayX = Math.sin(elapsed * 0.65) * 0.035
    const swayY = Math.cos(elapsed * 0.5) * 0.022
    const nudgeZ = -keyNudge * 0.045

    desiredCamPos.set(baseX + swayX, baseY + swayY, baseZ + nudgeZ)
    desiredCamLook.set(
      isPortrait ? DOOR7_X : DOOR7_X + 0.32,
      isPortrait ? DOOR7_Y - 0.34 : DOOR7_Y - 0.02,
      -0.06
    )

    if (door7HaloMat) {
      door7HaloMat.opacity = 0.2 + Math.sin(elapsed * 3.0) * 0.08
    }
    if (vaultLedMat) {
      if (errorFlash > 0.02) {
        vaultLedMat.color.set('#ef4444')
        vaultLedMat.emissive.set('#ef4444')
        vaultLedMat.emissiveIntensity = 2.0 + errorFlash * 5.0
      } else {
        vaultLedMat.color.set('#f5b700')
        vaultLedMat.emissive.set('#f5b700')
        vaultLedMat.emissiveIntensity = 1.6 + Math.sin(elapsed * 4.0) * 0.45 + keyNudge * 1.4
      }
    }
  } else if (phase === 'unlocking' || phase === 'revealed') {
    const t = phaseElapsed
    door7Angle = THREE.MathUtils.lerp(door7Angle, -2.32, Math.min(1, dt * 8))

    // Blazing emerald LED status bar
    if (vaultLedMat) {
      vaultLedMat.color.set('#22c55e')
      vaultLedMat.emissive.set('#22c55e')
      vaultLedMat.emissiveIntensity = 4.8 + Math.sin(elapsed * 22) * 0.8
    }

    // 0.25s - 1.30s: Accelerating brass wheel spin + rising camera rumble
    if (t >= 0.22 && t < 1.38) {
      const spinProgress = (t - 0.22) / 1.16
      wheelSpinVel = THREE.MathUtils.lerp(4.5, 22.0, spinProgress)
      wheelTargetOffset += wheelSpinVel * dt
      cameraShake = Math.max(cameraShake, 0.12 + spinProgress * 0.36)
    }

    // 0.82s, 0.98s, 1.14s, 1.30s: 4 staggered steel locking bolts retract!
    const boltTimes = [0.82, 0.98, 1.14, 1.3]
    for (let i = 0; i < vaultBolts.length; i++) {
      const bt = boltTimes[i] ?? 1.0
      if (t >= bt) {
        if (!boltClunkTriggered[i]) {
          boltClunkTriggered[i] = true
          cameraShake = Math.max(cameraShake, 0.48)
        }
        const b = vaultBolts[i]!
        b.retracted = Math.min(1, b.retracted + dt * 11)
      }
    }

    // 1.46s: Heavy vault door swings wide open + explosive golden burst!
    if (t >= 1.46) {
      if (!sparksLaunched) {
        launchVaultSparks()
        cameraShake = 0.72
      }
      const openP = easeOutCubic(Math.min(1, (t - 1.46) / 0.58))
      vaultDoorAngle = 2.18 * openP

      if (vaultInnerLight) {
        vaultInnerLight.intensity = THREE.MathUtils.lerp(2.5, 22.0, openP)
      }
      if (vaultConeMat && vaultConeMesh) {
        vaultConeMat.opacity = Math.min(0.68, openP * 0.72)
        const s = 0.65 + openP * 0.95
        vaultConeMesh.scale.set(s, s, 1 + openP * 0.6)
      }
    }

    // Camera choreography: snap center -> rush straight through the blazing vault!
    if (t < 1.65) {
      const centerP = easeOutCubic(Math.min(1, t / 0.55))
      desiredCamPos.set(
        THREE.MathUtils.lerp(camPos.x, DOOR7_X, centerP),
        THREE.MathUtils.lerp(camPos.y, DOOR7_Y, centerP),
        THREE.MathUtils.lerp(1.78, 1.42, easeInOutCubic(Math.min(1, t / 1.45)))
      )
      desiredCamLook.set(DOOR7_X, DOOR7_Y, -0.35)
      targetFov = THREE.MathUtils.lerp(44, 48, Math.min(1, t / 1.45))
    } else {
      const rushP = easeInOutCubic(Math.min(1, (t - 1.65) / 0.85))
      desiredCamPos.set(
        DOOR7_X,
        DOOR7_Y,
        THREE.MathUtils.lerp(1.42, -0.82, rushP)
      )
      desiredCamLook.set(DOOR7_X, DOOR7_Y, -2.5)
      targetFov = THREE.MathUtils.lerp(48, 86, rushP)
      camRoll = Math.sin(rushP * Math.PI) * 0.055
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

  // 6. Simulate golden spark explosion
  if (sparksLaunched && sparkPositions && sparkVelocities && sparkPoints && sparkMat) {
    sparkMat.opacity = Math.min(1, sparkMat.opacity + dt * 7)
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparkVelocities[i * 3]! *= 1 - dt * 0.9
      sparkVelocities[i * 3 + 1]! -= dt * 2.4
      sparkVelocities[i * 3 + 2]! *= 1 - dt * 0.6

      sparkPositions[i * 3]! += sparkVelocities[i * 3]! * dt
      sparkPositions[i * 3 + 1]! += sparkVelocities[i * 3 + 1]! * dt
      sparkPositions[i * 3 + 2]! += sparkVelocities[i * 3 + 2]! * dt
    }
    ;(sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  } else if (sparkMat) {
    sparkMat.opacity = 0
  }

  // 7. Smooth camera tracking + trauma shake + dynamic FOV
  if (cam) {
    const smooth = phase === 'unlocking' && phaseElapsed >= 1.65 ? 12 : 6.5
    camPos.lerp(desiredCamPos, Math.min(1, dt * smooth))
    camLook.lerp(desiredCamLook, Math.min(1, dt * (smooth + 1.5)))

    const shakeAmp = cameraShake * cameraShake * 0.065
    const sx = (Math.random() - 0.5) * 2 * shakeAmp
    const sy = (Math.random() - 0.5) * 2 * shakeAmp

    cam.position.set(camPos.x + sx, camPos.y + sy, camPos.z)
    cam.lookAt(camLook)
    if (camRoll !== 0) {
      cam.rotation.z += camRoll
    }

    currentFov = THREE.MathUtils.lerp(currentFov, targetFov, Math.min(1, dt * 7))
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
    :position="[0.4, 0.9, 6.2]"
    :fov="44"
    :near="0.05"
    :far="60"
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
