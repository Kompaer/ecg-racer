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

export interface CourseMeta {
  id: string
  name: string
  laps: number
  gravity: Vec3Tuple
  /** Optional whitelist of Game Modes supported by this track. Empty/omitted = supports all modes. */
  supportedModes?: GameModeId[]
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
}

export type EditorCategory = 'meshes' | 'colliders' | 'items' | 'checkpoints' | 'start_pos'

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
    ]
  }
}
