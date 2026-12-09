<script setup lang="ts">
import { computed, shallowRef, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTresContext, useLoop } from '@tresjs/core'
import { resolveCourseEnvironment } from '~/types/course'
import type { CourseData, CourseEffectEntry, EditorCategory } from '~/types/course'
import { isPointInsideTransform } from '~/utils/raceMath'
import { useAudioSettings } from '~/composables/useAudioSettings'

/**
 * Unified Track Environment, Skybox, Weather & Placeable Atmosphere/FX Renderer.
 *
 * Renders identically across:
 *  - Track Editor (`EditorCanvas`)
 *  - Solo / Online Race (`CoursePlaytest`)
 *  - Local Splitscreen (`LocalSplitscreenPlaytest`)
 *  - Modular Minigames (`MinigameArenaPlaytest`)
 *  - Live Spectator / Watch Mode (`WaitingRoomView`)
 */
const props = withDefaults(
  defineProps<{
    course: CourseData
    /** True inside the Track Editor so fog/wind zones show subtle helper outlines & gizmo hooks. */
    isEditorMode?: boolean
    /** Toggle visibility of placeable FX objects (Editor layer toggle). */
    showEffects?: boolean
    /** Currently selected effect ID in Editor for highlight styling. */
    selectedEffectId?: string | null
    /** Optional Editor callback to register each effect group for click-selection & TransformControls. */
    onRegisterEffectRef?: (category: EditorCategory, id: string, el: unknown) => void
    /** Optional anchor world position for weather particles & sky dome (used in splitscreen where multiple cameras render). */
    anchorPos?: [number, number, number] | null
  }>(),
  {
    isEditorMode: false,
    showEffects: true,
    selectedEffectId: null,
    onRegisterEffectRef: undefined,
    anchorPos: null
  }
)

const { scene, camera } = useTresContext()
const { effectiveSfxGain } = useAudioSettings()
const env = computed(() => resolveCourseEnvironment(props.course.meta))
const effectsList = computed<CourseEffectEntry[]>(() => props.course.effects ?? [])

// ============================================================================
// AMBIENT THUNDER AUDIO (Synced with Storm Lightning Flashes!)
// ============================================================================
const CLOSE_THUNDER_CLIPS = [
  '/sounds/ambient/thunder/thunder_1(2).wav'
]
const DISTANT_THUNDER_CLIPS = [
  '/sounds/ambient/thunder/Distant%20Thunder%20Short%20A.wav',
  '/sounds/ambient/thunder/Distant%20Thunder%20Short%20C.wav',
  '/sounds/ambient/thunder/Distant%20Thunder%20Short%20D.wav'
]

const thunderAudioCache = new Map<string, HTMLAudioElement>()
const pendingThunderTimers = new Set<ReturnType<typeof setTimeout>>()
const activeThunderClips = new Set<HTMLAudioElement>()
let lastDistantIdx = -1

function stopAllThunderAudio() {
  for (const t of pendingThunderTimers) clearTimeout(t)
  pendingThunderTimers.clear()
  for (const clip of activeThunderClips) {
    try {
      clip.pause()
      clip.currentTime = 0
    } catch {
      // Ignore cleanup errors
    }
  }
  activeThunderClips.clear()
}

function scheduleThunderSound(isCloseStrike: boolean) {
  if (typeof window === 'undefined') return
  const sfxGain = effectiveSfxGain.value
  if (sfxGain <= 0.001) return

  let src: string
  if (isCloseStrike) {
    src = CLOSE_THUNDER_CLIPS[Math.floor(Math.random() * CLOSE_THUNDER_CLIPS.length)]!
  } else {
    let idx = Math.floor(Math.random() * DISTANT_THUNDER_CLIPS.length)
    if (DISTANT_THUNDER_CLIPS.length > 1 && idx === lastDistantIdx) {
      idx = (idx + 1) % DISTANT_THUNDER_CLIPS.length
    }
    lastDistantIdx = idx
    src = DISTANT_THUNDER_CLIPS[idx]!
  }

  // Realistic speed-of-sound delay: close strikes crack almost immediately, distant rumbles lag slightly
  const delayMs = isCloseStrike
    ? 80 + Math.random() * 200
    : 360 + Math.random() * 620

  const timer = setTimeout(() => {
    pendingThunderTimers.delete(timer)
    if (!env.value.weather.lightning) return
    const liveGain = effectiveSfxGain.value
    if (liveGain <= 0.001) return

    let base = thunderAudioCache.get(src)
    if (!base) {
      base = new Audio(src)
      base.preload = 'auto'
      thunderAudioCache.set(src, base)
    }

    const clip = base.cloneNode(true) as HTMLAudioElement
    const editorAtten = props.isEditorMode ? 0.42 : 1.0
    const baseVol = isCloseStrike ? 0.78 : (0.5 + Math.random() * 0.22)
    clip.volume = Math.min(1, Math.max(0, baseVol * editorAtten * liveGain))
    clip.playbackRate = 0.93 + Math.random() * 0.14
    activeThunderClips.add(clip)
    clip.addEventListener('ended', () => {
      activeThunderClips.delete(clip)
    }, { once: true })
    clip.play().catch(() => {
      activeThunderClips.delete(clip)
    })
  }, delayMs)

  pendingThunderTimers.add(timer)
}

const skyDomeRef = shallowRef<THREE.Mesh | null>(null)
const weatherGroupRef = shallowRef<THREE.Group | null>(null)
const sunLightRef = shallowRef<THREE.DirectionalLight | null>(null)

// ============================================================================
// 1. PROCEDURAL SOFT CLOUD / MIST / SNOW / CONFETTI CANVAS TEXTURES (CACHED)
// ============================================================================
function createSoftPuffTexture(tint = '#ffffff'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size * 0.48)
  g.addColorStop(0, `${tint}ee`)
  g.addColorStop(0.45, `${tint}88`)
  g.addColorStop(0.78, `${tint}28`)
  g.addColorStop(1, `${tint}00`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

const softPuffTex = createSoftPuffTexture('#ffffff')

// ============================================================================
// 2. CUSTOM GLSL SKY DOME SHADER (Gradient / Solid + Sun + Drifting Clouds + Stars + Lightning)
// ============================================================================
const skyUniforms = {
  uTopColor: { value: new THREE.Color('#1d6fd8') },
  uMidColor: { value: new THREE.Color('#9ad3ff') },
  uBottomColor: { value: new THREE.Color('#e2ecf5') },
  uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
  uSunColor: { value: new THREE.Color('#fff5d6') },
  uShowSun: { value: 1.0 },
  uCloudCoverage: { value: 0.36 },
  uCloudColor: { value: new THREE.Color('#ffffff') },
  uStarsOpacity: { value: 0.0 },
  uSolidMode: { value: 0.0 },
  uTime: { value: 0.0 },
  uWind: { value: new THREE.Vector2(1.0, 0.4) },
  uLightning: { value: 0.0 }
}

const skyMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: skyUniforms,
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uTopColor;
    uniform vec3 uMidColor;
    uniform vec3 uBottomColor;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uShowSun;
    uniform float uCloudCoverage;
    uniform vec3 uCloudColor;
    uniform float uStarsOpacity;
    uniform float uSolidMode;
    uniform float uTime;
    uniform vec2 uWind;
    uniform float uLightning;
    varying vec3 vDir;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    // Artifact-free 3D hash (no sin() periodic stripes) for organic starfields
    vec3 hash33(vec3 p3) {
      p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yxz + 33.33);
      return fract((p3.xxy + p3.yxx) * p3.zyx);
    }

    vec3 starLayer(vec3 dir, float scale, float density, float maxRadius, float seedOffset) {
      vec3 p = dir * scale;
      vec3 cell = floor(p);
      vec3 rndPos = hash33(cell + seedOffset);
      vec3 rndMeta = hash33(cell + seedOffset + 41.73);

      if (rndMeta.x < 1.0 - density) return vec3(0.0);

      // Jitter star randomly inside the cell (margin >= 0.18 prevents cell-edge clipping)
      // and project onto unit sphere for uniform circular stars at every viewing angle.
      vec3 starDir = normalize(cell + 0.18 + 0.64 * rndPos);
      float dist = length(dir - starDir) * scale;

      float radius = mix(maxRadius * 0.45, maxRadius, rndMeta.y);
      float core = smoothstep(radius, radius * 0.15, dist);
      float glow = exp(-dist * (5.2 / maxRadius)) * 0.25 * rndMeta.y;
      float starMask = core + glow * smoothstep(radius * 2.4, 0.0, dist);
      if (starMask <= 0.001) return vec3(0.0);

      // Subtle natural starlight color tint (cool blue-white -> pure white -> warm gold)
      vec3 coolTint = vec3(0.76, 0.86, 1.0);
      vec3 warmTint = vec3(1.0, 0.90, 0.74);
      vec3 tint = mix(coolTint, warmTint, rndMeta.z);
      tint = mix(tint, vec3(1.0), 0.45);

      float twinkleSpeed = mix(1.4, 4.2, fract(rndPos.x * 17.3));
      float twinklePhase = rndPos.y * 62.83 + rndMeta.z * 31.4;
      float twinkle = mix(0.68, 1.0, 0.5 + 0.5 * sin(uTime * twinkleSpeed + twinklePhase));
      float brightness = mix(0.45, 1.2, rndMeta.y * rndMeta.y);

      return tint * starMask * twinkle * brightness;
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.04 + vec2(13.7, 7.3);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;

      vec3 col;
      if (uSolidMode > 0.5) {
        col = uTopColor;
      } else if (h >= 0.0) {
        float t = pow(clamp(h, 0.0, 1.0), 0.58);
        col = mix(uMidColor, uTopColor, t);
      } else {
        float t = pow(clamp(-h, 0.0, 1.0), 0.55);
        col = mix(uMidColor, uBottomColor, t);
      }

      // Multi-layer organic 3D spherical starfield (zero grid lines or diamond pixels)
      if (uStarsOpacity > 0.01 && h > 0.02) {
        float horizonMask = smoothstep(0.02, 0.24, h);
        // Independent irrational rotations per layer eliminate any axis alignment
        mat3 rot1 = mat3(
          0.80, -0.48,  0.36,
          0.60,  0.64, -0.48,
          0.00,  0.60,  0.80
        );
        mat3 rot2 = mat3(
          0.36,  0.48, -0.80,
         -0.80,  0.60,  0.00,
          0.48,  0.64,  0.60
        );
        vec3 stars = vec3(0.0);
        // Layer 1: bright hero stars
        stars += starLayer(d, 58.0, 0.14, 0.105, 1.7) * 1.15;
        // Layer 2: medium scattered stars
        stars += starLayer(rot1 * d, 108.0, 0.22, 0.11, 19.4) * 0.85;
        // Layer 3: fine dense star dust
        stars += starLayer(rot2 * d, 185.0, 0.30, 0.12, 53.1) * 0.55;
        col += stars * uStarsOpacity * horizonMask;
      }

      // Sun / Moon disc & warm atmospheric halo
      if (uShowSun > 0.5) {
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, 10.0) * 0.38;
        float disc = smoothstep(0.9965, 0.9985, sunDot);
        col += uSunColor * (halo + disc * 1.15);
      }

      // Stylized semi-realistic drifting clouds projected on the upper sky plane
      if (uCloudCoverage > 0.02 && h > 0.01) {
        vec2 cloudUv = (d.xz / (h + 0.16)) * 1.15 + uWind * (uTime * 0.018);
        float c1 = fbm(cloudUv);
        float c2 = fbm(cloudUv * 1.9 - vec2(uTime * 0.012, 0.0));
        float cloudNoise = c1 * 0.72 + c2 * 0.28;
        float thresh = mix(0.84, 0.28, clamp(uCloudCoverage, 0.0, 1.0));
        float cloudMask = smoothstep(thresh, thresh + 0.26, cloudNoise);
        float horizonFade = smoothstep(0.01, 0.22, h);
        // Subtle sun-lit cloud shading
        vec3 cloudLit = mix(uCloudColor * 0.74, uCloudColor, clamp(c2 + 0.35, 0.0, 1.0));
        col = mix(col, cloudLit, cloudMask * horizonFade * (0.45 + uCloudCoverage * 0.5));
      }

      // Storm lightning flash illumination across clouds & sky
      if (uLightning > 0.01) {
        col += vec3(0.75, 0.85, 1.0) * uLightning * (0.35 + 0.55 * smoothstep(0.0, 0.6, h));
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `
})

const sunDirection = computed<[number, number, number]>(() => {
  const elev = THREE.MathUtils.degToRad(env.value.skybox.sunElevation)
  const az = THREE.MathUtils.degToRad(env.value.skybox.sunAzimuth)
  const cosE = Math.cos(elev)
  return [
    Math.cos(az) * cosE * 65,
    Math.max(12, Math.sin(elev) * 65 + 16),
    Math.sin(az) * cosE * 65
  ]
})

function syncSkyUniforms() {
  const e = env.value
  skyUniforms.uTopColor.value.set(e.skybox.topColor || '#1d6fd8')
  skyUniforms.uMidColor.value.set(e.skybox.midColor || '#9ad3ff')
  skyUniforms.uBottomColor.value.set(e.skybox.bottomColor || '#e2ecf5')
  skyUniforms.uSunColor.value.set(e.skybox.sunColor || '#fff5d6')
  skyUniforms.uShowSun.value = e.skybox.showSun ? 1.0 : 0.0
  // Weather boosts sky cloud deck automatically when cloudy / rainy
  const weatherCloudFloor = e.weather.type === 'heavy_rain'
    ? 0.92
    : e.weather.type === 'rain' || e.weather.type === 'cloudy'
      ? 0.76
      : e.weather.type === 'snow'
        ? 0.65
        : 0
  skyUniforms.uCloudCoverage.value = Math.max(e.skybox.cloudCoverage, weatherCloudFloor)
  skyUniforms.uCloudColor.value.set(e.skybox.cloudColor || '#ffffff')
  skyUniforms.uStarsOpacity.value = e.skybox.starsOpacity ?? 0
  skyUniforms.uSolidMode.value = e.skybox.mode === 'solid' ? 1.0 : 0.0
  skyUniforms.uWind.value.set(e.weather.windX || 1, e.weather.windZ || 0.3)

  const elev = THREE.MathUtils.degToRad(e.skybox.sunElevation)
  const az = THREE.MathUtils.degToRad(e.skybox.sunAzimuth)
  const cosE = Math.cos(elev)
  skyUniforms.uSunDir.value.set(Math.cos(az) * cosE, Math.sin(elev), Math.sin(az) * cosE).normalize()
}

// ============================================================================
// 3. IMPERATIVE WRAPPING WEATHER PARTICLE SYSTEM (Rain / Heavy Rain / Snow / Leaves)
// ============================================================================
interface WeatherParticle {
  x: number
  y: number
  z: number
  speed: number
  phase: number
  size: number
}

const WEATHER_BOX_XZ = 40
const WEATHER_BOX_Y = 24
let weatherMesh: THREE.Object3D | null = null
let weatherParticles: WeatherParticle[] = []
let builtWeatherKey = ''

function disposeWeatherMesh() {
  if (!weatherMesh) return
  weatherMesh.parent?.remove(weatherMesh)
  if ((weatherMesh as THREE.Points | THREE.LineSegments).geometry) {
    ;(weatherMesh as THREE.Points | THREE.LineSegments).geometry.dispose()
  }
  const mat = (weatherMesh as THREE.Points | THREE.LineSegments).material
  if (Array.isArray(mat)) mat.forEach(m => m.dispose())
  else mat?.dispose()
  weatherMesh = null
  weatherParticles = []
}

function rebuildWeatherSystem() {
  const grp = weatherGroupRef.value
  const wType = env.value.weather.type
  const intensity = Math.max(0.2, Math.min(1.8, env.value.weather.intensity || 1))
  const key = `${wType}:${Math.round(intensity * 10)}`
  if (key === builtWeatherKey && weatherMesh) return
  builtWeatherKey = key

  disposeWeatherMesh()
  if (!grp || wType === 'none' || wType === 'cloudy') return

  const isRain = wType === 'rain' || wType === 'heavy_rain'
  const baseCount = wType === 'heavy_rain' ? 1350 : wType === 'rain' ? 680 : wType === 'snow' ? 820 : 280
  const count = Math.round(baseCount * intensity)

  weatherParticles = []
  for (let i = 0; i < count; i++) {
    weatherParticles.push({
      x: (Math.random() - 0.5) * WEATHER_BOX_XZ,
      y: Math.random() * WEATHER_BOX_Y - 2,
      z: (Math.random() - 0.5) * WEATHER_BOX_XZ,
      speed: isRain
        ? (wType === 'heavy_rain' ? 28 + Math.random() * 10 : 19 + Math.random() * 7)
        : wType === 'snow'
          ? 2.2 + Math.random() * 2.0
          : 1.8 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      size: 0.7 + Math.random() * 0.6
    })
  }

  if (isRain) {
    const positions = new Float32Array(count * 2 * 3)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.LineBasicMaterial({
      color: wType === 'heavy_rain' ? '#cbd5e1' : '#dbeafe',
      transparent: true,
      opacity: wType === 'heavy_rain' ? 0.52 : 0.4,
      depthWrite: false
    })
    const lines = new THREE.LineSegments(geo, mat)
    lines.frustumCulled = false
    grp.add(lines)
    weatherMesh = lines
  } else {
    const positions = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)
    const leafPalette = [
      new THREE.Color('#f59e0b'),
      new THREE.Color('#ea580c'),
      new THREE.Color('#dc2626'),
      new THREE.Color('#eab308')
    ]
    for (let i = 0; i < count; i++) {
      const c = wType === 'snow' ? new THREE.Color('#ffffff') : leafPalette[i % leafPalette.length]!
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const mat = new THREE.PointsMaterial({
      size: wType === 'snow' ? 0.34 : 0.42,
      map: softPuffTex ?? undefined,
      vertexColors: true,
      transparent: true,
      opacity: wType === 'snow' ? 0.85 : 0.92,
      depthWrite: false
    })
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    grp.add(points)
    weatherMesh = points
  }
}

watch(
  () => env.value,
  () => {
    syncSkyUniforms()
    rebuildWeatherSystem()
  },
  { immediate: true, deep: true }
)

onMounted(() => {
  syncSkyUniforms()
  rebuildWeatherSystem()
})

onUnmounted(() => {
  stopAllThunderAudio()
  disposeWeatherMesh()
  skyMaterial.dispose()
  softPuffTex?.dispose()
  if (scene.value) {
    scene.value.fog = null
  }
})

// ============================================================================
// 4. PER-FRAME ANIMATION: SKY DRIFT, LIGHTNING, WEATHER PARTICLES & FOG VOLUMES
// ============================================================================
let envClock = 0
let lightningTimer = 4.2
let lightningFlash = 0
const camWorldPos = new THREE.Vector3()
const activeFogColor = new THREE.Color()
const targetFogColor = new THREE.Color()
let currentFogNear = 180
let currentFogFar = 500
let fogActive = false

// Reusable deterministic puff layout for Placeable Fog Zones & Steam Vents
const FOG_PUFF_OFFSETS: Array<[number, number, number, number]> = [
  [-0.32, -0.1, -0.28, 0.72],
  [0.28, -0.05, -0.22, 0.78],
  [0.0, 0.08, 0.02, 0.88],
  [-0.25, 0.12, 0.25, 0.74],
  [0.3, 0.02, 0.28, 0.7],
  [-0.08, -0.14, 0.32, 0.68],
  [0.14, 0.15, -0.3, 0.66],
  [-0.35, 0.05, 0.04, 0.64],
  [0.36, -0.1, -0.02, 0.65]
]

const STEAM_PUFF_INDICES = [0, 1, 2, 3, 4, 5]
const WIND_RIBBON_OFFSETS: Array<[number, number, number]> = [
  [-0.32, 0.25, 0.0],
  [0.0, 0.45, 0.35],
  [0.32, 0.28, 0.7],
  [-0.18, 0.65, 0.5],
  [0.2, 0.62, 0.15]
]
const CONFETTI_PIECES = Array.from({ length: 16 }, (_, i) => ({
  x: Math.sin(i * 2.3) * 0.42,
  z: Math.cos(i * 1.9) * 0.42,
  phase: i * 0.55,
  color: ['#ffd60a', '#00e5ff', '#ff2e63', '#4ade80', '#a855f7'][i % 5]!
}))

const animTick = shallowRef(0)

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  envClock += dt
  animTick.value = envClock
  skyUniforms.uTime.value = envClock

  if (props.anchorPos) {
    camWorldPos.set(props.anchorPos[0], props.anchorPos[1], props.anchorPos[2])
  } else {
    const activeCam = camera.activeCamera.value
    if (activeCam) {
      activeCam.getWorldPosition(camWorldPos)
    }
  }

  // Keep sky dome centered on camera so horizon is always infinitely distant
  if (skyDomeRef.value) {
    skyDomeRef.value.position.copy(camWorldPos)
  }

  // Storm Lightning Flashes + Synced Thunder SFX
  const w = env.value.weather
  if (w.lightning) {
    lightningTimer -= dt
    if (lightningTimer <= 0) {
      const isCloseStrike = Math.random() < (w.type === 'heavy_rain' ? 0.34 : 0.2)
      lightningFlash = isCloseStrike ? 1.25 : (0.72 + Math.random() * 0.28)
      lightningTimer = (w.type === 'heavy_rain' ? 4.8 : 6.8) + Math.random() * 7.5
      scheduleThunderSound(isCloseStrike)
    }
    lightningFlash = Math.max(0, lightningFlash - dt * 4.2)
  } else {
    if (lightningFlash > 0 || pendingThunderTimers.size > 0) {
      stopAllThunderAudio()
    }
    lightningFlash = 0
  }
  skyUniforms.uLightning.value = lightningFlash
  if (sunLightRef.value) {
    sunLightRef.value.intensity = env.value.lighting.sunIntensity + lightningFlash * 2.8
  }

  // Step wrapping weather particles around the camera
  if (weatherMesh && weatherParticles.length > 0) {
    const isRain = w.type === 'rain' || w.type === 'heavy_rain'
    const windX = w.windX || 0
    const windZ = w.windZ || 0
    const halfXZ = WEATHER_BOX_XZ * 0.5

    if (isRain) {
      const lines = weatherMesh as THREE.LineSegments
      const posAttr = lines.geometry.attributes.position as THREE.BufferAttribute
      const arr = posAttr.array as Float32Array
      const streakLen = w.type === 'heavy_rain' ? 0.95 : 0.65

      for (let i = 0; i < weatherParticles.length; i++) {
        const p = weatherParticles[i]!
        p.x += windX * dt
        p.y -= p.speed * dt
        p.z += windZ * dt

        if (p.y < camWorldPos.y - 6) p.y = camWorldPos.y + WEATHER_BOX_Y - 6 + Math.random() * 2
        if (p.y > camWorldPos.y + WEATHER_BOX_Y - 4) p.y = camWorldPos.y + WEATHER_BOX_Y - 6
        if (p.x - camWorldPos.x > halfXZ) p.x -= WEATHER_BOX_XZ
        else if (p.x - camWorldPos.x < -halfXZ) p.x += WEATHER_BOX_XZ
        if (p.z - camWorldPos.z > halfXZ) p.z -= WEATHER_BOX_XZ
        else if (p.z - camWorldPos.z < -halfXZ) p.z += WEATHER_BOX_XZ

        const idx = i * 6
        arr[idx] = p.x
        arr[idx + 1] = p.y
        arr[idx + 2] = p.z
        arr[idx + 3] = p.x - windX * 0.032
        arr[idx + 4] = p.y + streakLen
        arr[idx + 5] = p.z - windZ * 0.032
      }
      posAttr.needsUpdate = true
    } else {
      const pts = weatherMesh as THREE.Points
      const posAttr = pts.geometry.attributes.position as THREE.BufferAttribute
      const arr = posAttr.array as Float32Array
      const swayAmp = w.type === 'snow' ? 0.9 : 2.1

      for (let i = 0; i < weatherParticles.length; i++) {
        const p = weatherParticles[i]!
        p.x += (windX * 0.45 + Math.sin(envClock * 1.4 + p.phase) * swayAmp) * dt
        p.y -= p.speed * dt
        p.z += (windZ * 0.45 + Math.cos(envClock * 1.2 + p.phase) * swayAmp) * dt

        if (p.y < camWorldPos.y - 5) p.y = camWorldPos.y + WEATHER_BOX_Y - 5
        if (p.x - camWorldPos.x > halfXZ) p.x -= WEATHER_BOX_XZ
        else if (p.x - camWorldPos.x < -halfXZ) p.x += WEATHER_BOX_XZ
        if (p.z - camWorldPos.z > halfXZ) p.z -= WEATHER_BOX_XZ
        else if (p.z - camWorldPos.z < -halfXZ) p.z += WEATHER_BOX_XZ

        const idx = i * 3
        arr[idx] = p.x
        arr[idx + 1] = p.y
        arr[idx + 2] = p.z
      }
      posAttr.needsUpdate = true
    }
  }

  // Dynamic Scene Fog (Global Fog + seamless immersion when driving inside a Placeable Fog Volume!)
  const scn = scene.value
  if (scn) {
    let insideFogZone: CourseEffectEntry | null = null
    if (!props.isEditorMode && props.showEffects) {
      for (const fx of effectsList.value) {
        if (fx.kind !== 'fog_zone') continue
        if (isPointInsideTransform(camWorldPos, fx.transform, 1.8)) {
          insideFogZone = fx
          break
        }
      }
    }

    const applyFog = () => {
      if (scn.fog instanceof THREE.Fog) {
        scn.fog.color.copy(activeFogColor)
        scn.fog.near = currentFogNear
        scn.fog.far = currentFogFar
      } else {
        scn.fog = new THREE.Fog(activeFogColor.getHex(), currentFogNear, currentFogFar)
      }
    }

    const gf = env.value.globalFog
    if (insideFogZone) {
      const d = Math.max(0.25, insideFogZone.density || 1)
      targetFogColor.set(insideFogZone.color || '#cbd5e1')
      const targetNear = 1.5
      const targetFar = Math.max(10, 32 / d)
      if (!fogActive) {
        activeFogColor.copy(targetFogColor)
        currentFogNear = targetNear + 12
        currentFogFar = targetFar + 30
        fogActive = true
      }
      activeFogColor.lerp(targetFogColor, Math.min(1, dt * 4.5))
      currentFogNear += (targetNear - currentFogNear) * Math.min(1, dt * 4.5)
      currentFogFar += (targetFar - currentFogFar) * Math.min(1, dt * 4.5)
      applyFog()
    } else if (gf.enabled) {
      targetFogColor.set(gf.color || '#cbd5e1')
      if (!fogActive) {
        activeFogColor.copy(targetFogColor)
        currentFogNear = gf.near
        currentFogFar = gf.far
        fogActive = true
      }
      activeFogColor.lerp(targetFogColor, Math.min(1, dt * 3.5))
      currentFogNear += (gf.near - currentFogNear) * Math.min(1, dt * 3.5)
      currentFogFar += (gf.far - currentFogFar) * Math.min(1, dt * 3.5)
      applyFog()
    } else if (fogActive) {
      currentFogFar += (360 - currentFogFar) * Math.min(1, dt * 4.5)
      if (currentFogFar > 320) {
        scn.fog = null
        fogActive = false
      } else {
        applyFog()
      }
    }
  }
})
</script>

<template>
  <!-- 1. Procedural Sky Dome (Gradient / Solid + Sun + Drifting Clouds + Stars + Storm Lightning) -->
  <TresMesh
    ref="skyDomeRef"
    :material="skyMaterial"
    :render-order="-1000"
  >
    <TresSphereGeometry :args="[820, 32, 20]" />
  </TresMesh>

  <!-- 2. Cohesive Scene Lighting (Sun Directional + Ambient + Sky/Ground Hemisphere Bounce) -->
  <TresDirectionalLight
    ref="sunLightRef"
    :position="sunDirection"
    :color="env.skybox.sunColor"
    :intensity="env.lighting.sunIntensity"
    cast-shadow
  />
  <TresAmbientLight
    :color="env.lighting.ambientColor"
    :intensity="env.lighting.ambientIntensity"
  />
  <TresHemisphereLight
    :args="[env.skybox.midColor, env.skybox.bottomColor, 0.38]"
  />

  <!-- 3. Imperative Weather Particle Container -->
  <TresGroup ref="weatherGroupRef" />

  <!-- 4. Placeable Track Atmosphere & Interactive FX Objects -->
  <TresGroup v-if="showEffects && effectsList.length > 0">
    <TresGroup
      v-for="fx in effectsList"
      :key="fx.id"
      :ref="(el: unknown) => onRegisterEffectRef?.('effects', fx.id, el)"
      :position="fx.transform.pos"
      :quaternion="fx.transform.rot"
      :scale="fx.transform.scale"
    >
      <!-- A. PLACEABLE FOG VOLUME (Layered soft drifting mist puffs!) -->
      <template v-if="fx.kind === 'fog_zone'">
        <TresSprite
          v-for="(puff, idx) in FOG_PUFF_OFFSETS"
          :key="`fog-${fx.id}-${idx}`"
          :position="[
            puff[0] + Math.sin(animTick * 0.45 + idx * 1.3) * 0.08,
            puff[1] + Math.cos(animTick * 0.35 + idx) * 0.05,
            puff[2] + Math.cos(animTick * 0.4 + idx * 1.7) * 0.08
          ]"
          :scale="[puff[3], puff[3] * 0.65, 1]"
        >
          <TresSpriteMaterial
            :color="fx.color || '#cbd5e1'"
            :map="softPuffTex"
            transparent
            :opacity="Math.min(0.75, 0.24 * (fx.density || 1))"
            :depth-write="false"
          />
        </TresSprite>

        <!-- Editor Selection Helper Wireframe (invisible during gameplay!) -->
        <TresMesh v-if="isEditorMode">
          <TresBoxGeometry :args="[1, 1, 1]" />
          <TresMeshBasicMaterial
            :color="selectedEffectId === fx.id ? '#00e5ff' : fx.color || '#94a3b8'"
            wireframe
            transparent
            :opacity="selectedEffectId === fx.id ? 0.9 : 0.4"
          />
        </TresMesh>
      </template>

      <!-- B. GLOSSY WATER PUDDLE (Reflective rain puddle + animated ripples!) -->
      <template v-else-if="fx.kind === 'puddle'">
        <TresMesh
          :position="[0, 0.03, 0]"
          :rotation="[-Math.PI / 2, 0, 0]"
          receive-shadow
        >
          <TresCircleGeometry :args="[0.5, 28]" />
          <TresMeshStandardMaterial
            :color="fx.color || '#38bdf8'"
            :metalness="0.88"
            :roughness="0.06"
            transparent
            :opacity="Math.min(0.88, 0.58 * (fx.density || 1))"
          />
        </TresMesh>
        <!-- Animated Water Ripple Ring -->
        <TresMesh
          :position="[0, 0.045, 0]"
          :rotation="[-Math.PI / 2, 0, 0]"
          :scale="[0.2 + ((animTick * 0.65) % 0.72), 0.2 + ((animTick * 0.65) % 0.72), 1]"
        >
          <TresRingGeometry :args="[0.42, 0.49, 24]" />
          <TresMeshBasicMaterial
            color="#e0f2fe"
            transparent
            :opacity="(1 - ((animTick * 0.65) % 0.72) / 0.72) * 0.55"
            :depth-write="false"
          />
        </TresMesh>
      </template>

      <!-- C. INDUSTRIAL STEAM / EXHAUST VENT -->
      <template v-else-if="fx.kind === 'steam_vent'">
        <TresMesh
          :position="[0, 0.04, 0]"
          receive-shadow
        >
          <TresBoxGeometry :args="[0.95, 0.08, 0.95]" />
          <TresMeshStandardMaterial
            color="#334155"
            :metalness="0.7"
            :roughness="0.4"
          />
        </TresMesh>
        <TresSprite
          v-for="i in STEAM_PUFF_INDICES"
          :key="`steam-${fx.id}-${i}`"
          :position="[
            Math.sin(animTick * 1.3 + i * 1.4) * 0.14 * ((animTick * 0.65 + i / 6) % 1),
            0.2 + ((animTick * 0.65 + i / 6) % 1) * 1.85,
            Math.cos(animTick * 1.1 + i * 1.9) * 0.14 * ((animTick * 0.65 + i / 6) % 1)
          ]"
          :scale="[
            0.35 + ((animTick * 0.65 + i / 6) % 1) * 0.95,
            0.35 + ((animTick * 0.65 + i / 6) % 1) * 0.95,
            1
          ]"
        >
          <TresSpriteMaterial
            :color="fx.color || '#f1f5f9'"
            :map="softPuffTex"
            transparent
            :opacity="Math.sin(((animTick * 0.65 + i / 6) % 1) * Math.PI) * Math.min(0.68, 0.42 * (fx.density || 1))"
            :depth-write="false"
          />
        </TresSprite>
      </template>

      <!-- D. CAMPUS LAMP / VOLUMETRIC SPOTLIGHT -->
      <template v-else-if="fx.kind === 'spotlight'">
        <TresMesh :position="[0, 0.5, 0]">
          <TresCylinderGeometry :args="[0.16, 0.24, 0.26, 14]" />
          <TresMeshStandardMaterial
            color="#1e293b"
            :metalness="0.8"
            :roughness="0.3"
          />
        </TresMesh>
        <TresMesh :position="[0, 0.36, 0]">
          <TresSphereGeometry :args="[0.14, 12, 12]" />
          <TresMeshBasicMaterial :color="fx.color || '#fef08a'" />
        </TresMesh>
        <!-- Translucent Volumetric Light Cone -->
        <TresMesh :position="[0, -0.35, 0]">
          <TresConeGeometry :args="[0.72, 1.5, 20, 1, true]" />
          <TresMeshBasicMaterial
            :color="fx.color || '#fef08a'"
            transparent
            :opacity="Math.min(0.32, 0.16 * (fx.density || 1))"
            :side="2"
            :depth-write="false"
          />
        </TresMesh>
        <TresPointLight
          :position="[0, 0.15, 0]"
          :color="fx.color || '#fef08a'"
          :intensity="4.5 * (fx.density || 1)"
          :distance="18"
          :decay="1.8"
        />
      </template>

      <!-- E. WIND GUST / CROSSWIND ZONE (Pushes karts along local -Z!) -->
      <template v-else-if="fx.kind === 'wind_zone'">
        <TresMesh
          v-for="(r, idx) in WIND_RIBBON_OFFSETS"
          :key="`wind-${fx.id}-${idx}`"
          :position="[
            r[0],
            r[1] - 0.35,
            0.48 - ((animTick * 1.45 + r[2]) % 0.96)
          ]"
        >
          <TresBoxGeometry :args="[0.04, 0.04, 0.36]" />
          <TresMeshBasicMaterial
            :color="fx.color || '#7dd3fc'"
            transparent
            :opacity="0.62"
            :depth-write="false"
          />
        </TresMesh>
        <!-- Forward Arrow & Wireframe in Editor -->
        <TresMesh v-if="isEditorMode">
          <TresBoxGeometry :args="[1, 1, 1]" />
          <TresMeshBasicMaterial
            :color="selectedEffectId === fx.id ? '#00e5ff' : '#38bdf8'"
            wireframe
            transparent
            :opacity="selectedEffectId === fx.id ? 0.9 : 0.45"
          />
        </TresMesh>
        <TresMesh
          v-if="isEditorMode"
          :position="[0, 0, -0.65]"
          :rotation="[-Math.PI / 2, 0, 0]"
        >
          <TresConeGeometry :args="[0.16, 0.35, 10]" />
          <TresMeshBasicMaterial color="#38bdf8" />
        </TresMesh>
      </template>

      <!-- F. CAMPUS PARTY CONFETTI ZONE -->
      <template v-else-if="fx.kind === 'confetti_zone'">
        <TresMesh
          v-for="(c, idx) in CONFETTI_PIECES"
          :key="`conf-${fx.id}-${idx}`"
          :position="[
            c.x + Math.sin(animTick * 2.2 + c.phase) * 0.08,
            0.5 - ((animTick * 0.48 + c.phase) % 1.0),
            c.z + Math.cos(animTick * 2.0 + c.phase) * 0.08
          ]"
          :rotation="[animTick * 3.5 + c.phase, animTick * 2.4 + idx, 0]"
        >
          <TresPlaneGeometry :args="[0.08, 0.05]" />
          <TresMeshBasicMaterial
            :color="c.color"
            :side="2"
          />
        </TresMesh>
        <TresMesh v-if="isEditorMode">
          <TresBoxGeometry :args="[1, 1, 1]" />
          <TresMeshBasicMaterial
            :color="selectedEffectId === fx.id ? '#ffd60a' : '#f472b6'"
            wireframe
            transparent
            :opacity="selectedEffectId === fx.id ? 0.85 : 0.35"
          />
        </TresMesh>
      </template>
    </TresGroup>
  </TresGroup>
</template>
