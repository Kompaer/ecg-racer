import { GAME_MODES } from './gameModes'
import type { GameModeId } from './gameModes'

export type Vec3Tuple = [number, number, number]
export type QuatTuple = [number, number, number, number]

export interface TransformData {
  pos: Vec3Tuple
  rot: QuatTuple
  scale: Vec3Tuple
}

export type MeshPrimitiveType = 'box' | 'cylinder' | 'sphere' | 'plane'

export interface CourseMeshEntry {
  id: string
  name: string
  file: string
  primitive?: MeshPrimitiveType
  color?: string
  transform: TransformData
}

export type ColliderShapeType = 'cube' | 'sphere' | 'cylinder' | 'capsule' | 'mesh'

export type SurfaceType = 'road' | 'offroad' | 'ice' | 'wall' | 'out_of_bounds'

export interface ColliderPhysicsData {
  surface: SurfaceType
  slippiness: number
  speedMultiplier: number
  restitution: number
}

export interface ColliderBoostData {
  enabled: boolean
  direction: Vec3Tuple
  strength: number
  duration: number
  useLocalForward?: boolean
}

export interface CourseColliderEntry {
  id: string
  name: string
  type: ColliderShapeType
  file?: string
  isSensor?: boolean
  outOfBounds?: boolean
  transform: TransformData
  physics: ColliderPhysicsData
  boost: ColliderBoostData
}

export interface CourseItemEntry {
  id: string
  name: string
  respawnTime: number
  transform: TransformData
}

export interface CourseCheckpointEntry {
  id: string
  name: string
  order: number
  isFinishLine?: boolean
  transform: TransformData
}

export interface CourseStartPosEntry {
  id: string
  name: string
  gridIndex: number
  transform: TransformData
}

// ============================================================================
// SKYBOX, WEATHER & PLACEABLE TRACK ATMOSPHERE / FX
// ============================================================================

export type CourseSkyboxMode = 'gradient' | 'solid'

export type CourseWeatherType =
  | 'none'
  | 'cloudy'
  | 'rain'
  | 'heavy_rain'
  | 'snow'
  | 'autumn_leaves'

export interface CourseEnvironmentSettings {
  presetId?: string
  skybox: {
    mode: CourseSkyboxMode
    topColor: string
    midColor: string
    bottomColor: string
    sunElevation: number
    sunAzimuth: number
    sunColor: string
    showSun: boolean
    cloudCoverage: number
    cloudColor: string
    starsOpacity: number
  }
  weather: {
    type: CourseWeatherType
    intensity: number
    windX: number
    windZ: number
    lightning: boolean
  }
  lighting: {
    ambientIntensity: number
    sunIntensity: number
    ambientColor: string
  }
  globalFog: {
    enabled: boolean
    color: string
    near: number
    far: number
  }
}

export interface CourseEnvironmentPreset {
  id: string
  name: string
  icon: string
  badge: string
  settings: CourseEnvironmentSettings
}

export const COURSE_ENVIRONMENT_PRESETS: CourseEnvironmentPreset[] = [
  {
    id: 'campus_day',
    name: 'Campus Sunny Day',
    icon: 'i-lucide-sun',
    badge: 'CLEAR',
    settings: {
      presetId: 'campus_day',
      skybox: {
        mode: 'gradient',
        topColor: '#1d6fd8',
        midColor: '#9ad3ff',
        bottomColor: '#e2ecf5',
        sunElevation: 48,
        sunAzimuth: 52,
        sunColor: '#fff5d6',
        showSun: true,
        cloudCoverage: 0.36,
        cloudColor: '#ffffff',
        starsOpacity: 0
      },
      weather: { type: 'none', intensity: 0.8, windX: 1.5, windZ: 0.5, lightning: false },
      lighting: { ambientIntensity: 0.65, sunIntensity: 1.65, ambientColor: '#dbeafe' },
      globalFog: { enabled: false, color: '#c8dff5', near: 60, far: 260 }
    }
  },
  {
    id: 'duisburg_cloudy',
    name: 'Ruhrgebiet Cloudy',
    icon: 'i-lucide-cloud',
    badge: 'CLOUDY',
    settings: {
      presetId: 'duisburg_cloudy',
      skybox: {
        mode: 'gradient',
        topColor: '#475569',
        midColor: '#94a3b8',
        bottomColor: '#cbd5e1',
        sunElevation: 32,
        sunAzimuth: 110,
        sunColor: '#e2e8f0',
        showSun: false,
        cloudCoverage: 0.84,
        cloudColor: '#cbd5e1',
        starsOpacity: 0
      },
      weather: { type: 'cloudy', intensity: 0.9, windX: 3.5, windZ: 1.2, lightning: false },
      lighting: { ambientIntensity: 0.78, sunIntensity: 0.95, ambientColor: '#cbd5e1' },
      globalFog: { enabled: true, color: '#94a3b8', near: 42, far: 190 }
    }
  },
  {
    id: 'heavy_storm',
    name: 'Heavy Rainstorm',
    icon: 'i-lucide-cloud-lightning',
    badge: 'STORM',
    settings: {
      presetId: 'heavy_storm',
      skybox: {
        mode: 'gradient',
        topColor: '#0f172a',
        midColor: '#334155',
        bottomColor: '#1e293b',
        sunElevation: 24,
        sunAzimuth: 140,
        sunColor: '#94a3b8',
        showSun: false,
        cloudCoverage: 0.96,
        cloudColor: '#475569',
        starsOpacity: 0
      },
      weather: { type: 'heavy_rain', intensity: 1.25, windX: 6.5, windZ: 2.5, lightning: true },
      lighting: { ambientIntensity: 0.56, sunIntensity: 0.75, ambientColor: '#94a3b8' },
      globalFog: { enabled: true, color: '#334155', near: 26, far: 135 }
    }
  },
  {
    id: 'golden_sunset',
    name: 'Campus Golden Hour',
    icon: 'i-lucide-sunset',
    badge: 'SUNSET',
    settings: {
      presetId: 'golden_sunset',
      skybox: {
        mode: 'gradient',
        topColor: '#1e1b4b',
        midColor: '#fb923c',
        bottomColor: '#fde68a',
        sunElevation: 11,
        sunAzimuth: 245,
        sunColor: '#ffedd5',
        showSun: true,
        cloudCoverage: 0.48,
        cloudColor: '#fdba74',
        starsOpacity: 0.15
      },
      weather: { type: 'autumn_leaves', intensity: 0.85, windX: 2.6, windZ: -1.1, lightning: false },
      lighting: { ambientIntensity: 0.62, sunIntensity: 1.75, ambientColor: '#fed7aa' },
      globalFog: { enabled: true, color: '#fb923c', near: 55, far: 240 }
    }
  },
  {
    id: 'rainy_night',
    name: 'Rainy Campus Night',
    icon: 'i-lucide-cloud-rain',
    badge: 'NIGHT',
    settings: {
      presetId: 'rainy_night',
      skybox: {
        mode: 'gradient',
        topColor: '#040712',
        midColor: '#172554',
        bottomColor: '#0f172a',
        sunElevation: 28,
        sunAzimuth: 300,
        sunColor: '#bae6fd',
        showSun: true,
        cloudCoverage: 0.52,
        cloudColor: '#1e293b',
        starsOpacity: 0.65
      },
      weather: { type: 'rain', intensity: 0.95, windX: 2.5, windZ: 1.5, lightning: false },
      lighting: { ambientIntensity: 0.45, sunIntensity: 0.65, ambientColor: '#93c5fd' },
      globalFog: { enabled: true, color: '#0f172a', near: 32, far: 150 }
    }
  },
  {
    id: 'winter_snow',
    name: 'Winter Snowfall',
    icon: 'i-lucide-snowflake',
    badge: 'SNOW',
    settings: {
      presetId: 'winter_snow',
      skybox: {
        mode: 'gradient',
        topColor: '#64748b',
        midColor: '#cbd5e1',
        bottomColor: '#f1f5f9',
        sunElevation: 25,
        sunAzimuth: 80,
        sunColor: '#f8fafc',
        showSun: true,
        cloudCoverage: 0.72,
        cloudColor: '#e2e8f0',
        starsOpacity: 0
      },
      weather: { type: 'snow', intensity: 1.05, windX: 2.2, windZ: 1.0, lightning: false },
      lighting: { ambientIntensity: 0.85, sunIntensity: 1.2, ambientColor: '#e0f2fe' },
      globalFog: { enabled: true, color: '#cbd5e1', near: 35, far: 165 }
    }
  },
  {
    id: 'neon_arcade',
    name: 'Neon LE Night',
    icon: 'i-lucide-sparkles',
    badge: 'NEON',
    settings: {
      presetId: 'neon_arcade',
      skybox: {
        mode: 'gradient',
        topColor: '#06081a',
        midColor: '#3b0764',
        bottomColor: '#0e172a',
        sunElevation: 18,
        sunAzimuth: 205,
        sunColor: '#f472b6',
        showSun: true,
        cloudCoverage: 0.25,
        cloudColor: '#7e22ce',
        starsOpacity: 0.9
      },
      weather: { type: 'none', intensity: 0.8, windX: 1, windZ: 0, lightning: false },
      lighting: { ambientIntensity: 0.58, sunIntensity: 1.15, ambientColor: '#c084fc' },
      globalFog: { enabled: false, color: '#1e1b4b', near: 45, far: 210 }
    }
  }
]

export function createDefaultEnvironment(): CourseEnvironmentSettings {
  return JSON.parse(JSON.stringify(COURSE_ENVIRONMENT_PRESETS[0]!.settings)) as CourseEnvironmentSettings
}

export function resolveCourseEnvironment(
  meta?: { environment?: Partial<CourseEnvironmentSettings> | null } | null
): CourseEnvironmentSettings {
  const def = createDefaultEnvironment()
  const raw = meta?.environment
  if (!raw) return def
  return {
    presetId: raw.presetId ?? def.presetId,
    skybox: { ...def.skybox, ...(raw.skybox || {}) },
    weather: { ...def.weather, ...(raw.weather || {}) },
    lighting: { ...def.lighting, ...(raw.lighting || {}) },
    globalFog: { ...def.globalFog, ...(raw.globalFog || {}) }
  }
}

export type CourseEffectKind =
  | 'fog_zone'
  | 'puddle'
  | 'steam_vent'
  | 'spotlight'
  | 'wind_zone'
  | 'confetti_zone'

export interface CourseEffectEntry {
  id: string
  name: string
  kind: CourseEffectKind
  color: string
  /** Density / strength multiplier (0.2..2.0). */
  density: number
  /** Wind push force (for `wind_zone`) or slip intensity (for `puddle`). */
  strength?: number
  transform: TransformData
}

export interface CourseMeta {
  id: string
  name: string
  laps: number
  gravity: Vec3Tuple
  /** Optional whitelist of Game Modes supported by this track. Empty/omitted = supports all modes. */
  supportedModes?: GameModeId[]
  /** Skybox, weather, lighting & global fog settings for this track. */
  environment?: CourseEnvironmentSettings
  updatedAt?: string
}

const VALID_GAME_MODE_IDS = new Set<string>(GAME_MODES.map(m => m.id))

export function getCourseSupportedModes(meta?: { supportedModes?: GameModeId[] } | null): GameModeId[] {
  const raw = meta?.supportedModes
  if (Array.isArray(raw) && raw.length > 0) {
    const clean = raw.filter((m): m is GameModeId => typeof m === 'string' && VALID_GAME_MODE_IDS.has(m))
    if (clean.length > 0) return Array.from(new Set(clean))
  }
  return GAME_MODES.map(m => m.id)
}

export function isCourseCompatibleWithMode(
  course: { supportedModes?: GameModeId[] } | null | undefined,
  mode: GameModeId
): boolean {
  return getCourseSupportedModes(course).includes(mode)
}

export interface CourseData {
  version: number
  meta: CourseMeta
  meshes: CourseMeshEntry[]
  colliders: CourseColliderEntry[]
  items: CourseItemEntry[]
  checkpoints: CourseCheckpointEntry[]
  start_pos: CourseStartPosEntry[]
  /** Placeable atmosphere & track FX objects (Fog Volumes, Puddles, Steam Vents, Spotlights, Wind Zones, Confetti). */
  effects?: CourseEffectEntry[]
}

export type EditorCategory = 'meshes' | 'colliders' | 'items' | 'checkpoints' | 'start_pos' | 'effects'

export function createIdentityTransform(
  pos: Vec3Tuple = [0, 0, 0],
  scale: Vec3Tuple = [1, 1, 1],
  rot: QuatTuple = [0, 0, 0, 1]
): TransformData {
  return {
    pos: [...pos],
    rot: [...rot],
    scale: [...scale]
  }
}

export function createDefaultCourse(): CourseData {
  // 90-degree Y rotation quaternion: sin(pi/4) = 0.7071068
  const rotY90: QuatTuple = [0, 0.7071068, 0, 0.7071068]
  const rotY180: QuatTuple = [0, 1, 0, 0]
  const rotY270: QuatTuple = [0, -0.7071068, 0, 0.7071068]

  return {
    version: 1,
    meta: {
      id: 'mario-circuit-prototype',
      name: 'Mario Circuit Prototype',
      laps: 3,
      gravity: [0, -9.81, 0],
      updatedAt: new Date().toISOString()
    },
    meshes: [
      {
        id: 'mesh_ground_base',
        name: 'Grass Infield & Base',
        file: '',
        primitive: 'box',
        color: '#15803d',
        transform: createIdentityTransform([0, -0.3, 0], [180, 0.4, 180])
      },
      {
        id: 'mesh_straight_east',
        name: 'Main Straight (Start/Finish)',
        file: '',
        primitive: 'box',
        color: '#334155',
        transform: createIdentityTransform([30, -0.05, 0], [18, 0.2, 84])
      },
      {
        id: 'mesh_straight_west',
        name: 'Back Straight',
        file: '',
        primitive: 'box',
        color: '#334155',
        transform: createIdentityTransform([-30, -0.05, 0], [18, 0.2, 84])
      },
      {
        id: 'mesh_turn_north',
        name: 'North Turn',
        file: '',
        primitive: 'box',
        color: '#334155',
        transform: createIdentityTransform([0, -0.05, -42], [78, 0.2, 18])
      },
      {
        id: 'mesh_turn_south',
        name: 'South Turn',
        file: '',
        primitive: 'box',
        color: '#334155',
        transform: createIdentityTransform([0, -0.05, 42], [78, 0.2, 18])
      },
      {
        id: 'mesh_finish_arch_left',
        name: 'Finish Arch Left Pillar',
        file: '',
        primitive: 'cylinder',
        color: '#e63946',
        transform: createIdentityTransform([21, 3, 0], [1, 6, 1])
      },
      {
        id: 'mesh_finish_arch_right',
        name: 'Finish Arch Right Pillar',
        file: '',
        primitive: 'cylinder',
        color: '#e63946',
        transform: createIdentityTransform([39, 3, 0], [1, 6, 1])
      },
      {
        id: 'mesh_finish_banner',
        name: 'Finish Line Top Banner',
        file: '',
        primitive: 'box',
        color: '#f8fafc',
        transform: createIdentityTransform([30, 6.2, 0], [20, 1.2, 1])
      },
      {
        id: 'mesh_boost_pad_1',
        name: 'Back Straight Boost Visual',
        file: '',
        primitive: 'box',
        color: '#f97316',
        transform: createIdentityTransform([-30, 0.08, -10], [6, 0.1, 10], rotY180)
      },
      {
        id: 'mesh_ice_patch_visual',
        name: 'South Turn Ice Patch Visual',
        file: '',
        primitive: 'box',
        color: '#38bdf8',
        transform: createIdentityTransform([0, 0.06, 42], [24, 0.08, 14])
      }
    ],
    colliders: [
      {
        id: 'col_main_ground',
        name: 'Main Ground Road Collider',
        type: 'cube',
        isSensor: false,
        outOfBounds: false,
        transform: createIdentityTransform([0, -0.2, 0], [180, 0.4, 180]),
        physics: {
          surface: 'road',
          slippiness: 0.0,
          speedMultiplier: 1.0,
          restitution: 0.0
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      },
      {
        id: 'col_infield_grass',
        name: 'Center Infield Grass (Off-Road)',
        type: 'cube',
        isSensor: true,
        outOfBounds: false,
        transform: createIdentityTransform([0, 0.5, 0], [40, 1.5, 64]),
        physics: {
          surface: 'offroad',
          slippiness: 0.2,
          speedMultiplier: 0.55,
          restitution: 0.0
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      },
      {
        id: 'col_ice_patch',
        name: 'South Turn Ice Zone',
        type: 'cube',
        isSensor: true,
        outOfBounds: false,
        transform: createIdentityTransform([0, 0.5, 42], [24, 1.5, 14]),
        physics: {
          surface: 'ice',
          slippiness: 0.92,
          speedMultiplier: 1.05,
          restitution: 0.0
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      },
      {
        id: 'col_boost_pad_1',
        name: 'Back Straight Boost Pad',
        type: 'cube',
        isSensor: true,
        outOfBounds: false,
        transform: createIdentityTransform([-30, 0.6, -10], [6, 1.5, 10], rotY180),
        physics: {
          surface: 'road',
          slippiness: 0.0,
          speedMultiplier: 1.0,
          restitution: 0.0
        },
        boost: {
          enabled: true,
          direction: [0, 0, 1],
          strength: 34,
          duration: 1.2,
          useLocalForward: true
        }
      },
      {
        id: 'col_wall_north',
        name: 'North Outer Barrier',
        type: 'cube',
        isSensor: false,
        outOfBounds: false,
        transform: createIdentityTransform([0, 1.5, -54], [90, 3, 2]),
        physics: {
          surface: 'wall',
          slippiness: 0.0,
          speedMultiplier: 1.0,
          restitution: 0.4
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      },
      {
        id: 'col_wall_south',
        name: 'South Outer Barrier',
        type: 'cube',
        isSensor: false,
        outOfBounds: false,
        transform: createIdentityTransform([0, 1.5, 54], [90, 3, 2]),
        physics: {
          surface: 'wall',
          slippiness: 0.0,
          speedMultiplier: 1.0,
          restitution: 0.4
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      },
      {
        id: 'col_oob_below',
        name: 'Out of Bounds Catch Plane',
        type: 'cube',
        isSensor: true,
        outOfBounds: true,
        transform: createIdentityTransform([0, -6, 0], [400, 2, 400]),
        physics: {
          surface: 'out_of_bounds',
          slippiness: 0,
          speedMultiplier: 1,
          restitution: 0
        },
        boost: {
          enabled: false,
          direction: [0, 0, -1],
          strength: 0,
          duration: 0,
          useLocalForward: true
        }
      }
    ],
    items: [
      {
        id: 'item_01',
        name: 'North Turn Item Box 1',
        respawnTime: 5,
        transform: createIdentityTransform([10, 1.2, -42], [1.5, 1.5, 1.5])
      },
      {
        id: 'item_02',
        name: 'North Turn Item Box 2',
        respawnTime: 5,
        transform: createIdentityTransform([6, 1.2, -42], [1.5, 1.5, 1.5])
      },
      {
        id: 'item_03',
        name: 'North Turn Item Box 3',
        respawnTime: 5,
        transform: createIdentityTransform([2, 1.2, -42], [1.5, 1.5, 1.5])
      },
      {
        id: 'item_04',
        name: 'Back Straight Item Box',
        respawnTime: 5,
        transform: createIdentityTransform([-30, 1.2, 15], [1.5, 1.5, 1.5])
      }
    ],
    checkpoints: [
      {
        id: 'cp_0_finish',
        name: 'Finish Line (CP 0)',
        order: 0,
        isFinishLine: true,
        transform: createIdentityTransform([30, 2.5, 0], [18, 5, 2])
      },
      {
        id: 'cp_1_north',
        name: 'North Turn (CP 1)',
        order: 1,
        isFinishLine: false,
        transform: createIdentityTransform([0, 2.5, -42], [18, 5, 2], rotY90)
      },
      {
        id: 'cp_2_west',
        name: 'Back Straight (CP 2)',
        order: 2,
        isFinishLine: false,
        transform: createIdentityTransform([-30, 2.5, 0], [18, 5, 2], rotY180)
      },
      {
        id: 'cp_3_south',
        name: 'South Turn (CP 3)',
        order: 3,
        isFinishLine: false,
        transform: createIdentityTransform([0, 2.5, 42], [18, 5, 2], rotY270)
      }
    ],
    start_pos: [
      {
        id: 'start_0',
        name: 'Grid 1 (Pole)',
        gridIndex: 0,
        transform: createIdentityTransform([27, 1, 8], [1, 1, 1])
      },
      {
        id: 'start_1',
        name: 'Grid 2',
        gridIndex: 1,
        transform: createIdentityTransform([33, 1, 10], [1, 1, 1])
      },
      {
        id: 'start_2',
        name: 'Grid 3',
        gridIndex: 2,
        transform: createIdentityTransform([27, 1, 15], [1, 1, 1])
      },
      {
        id: 'start_3',
        name: 'Grid 4',
        gridIndex: 3,
        transform: createIdentityTransform([33, 1, 17], [1, 1, 1])
      }
    ],
    effects: []
  }
}
