import type {
  Vec3Tuple,
  QuatTuple,
  TransformData,
  MeshPrimitiveType
} from './course'
import { createIdentityTransform } from './course'

export type { Vec3Tuple, QuatTuple, TransformData, MeshPrimitiveType }
export { createIdentityTransform }

export type WheelVisualStyle = 'caster' | 'standard' | 'roller' | 'sphere'

export interface CarModelEntry {
  id: string
  name: string
  file: string
  primitive?: MeshPrimitiveType
  color?: string
  transform: TransformData
}

export interface CarAvatarSlot {
  id: string
  name: string
  file: string
  showPreview: boolean
  transform: TransformData
}

export interface CarWheelEntry {
  id: string
  name: string
  file?: string
  style: WheelVisualStyle
  /** Unlimited wheel radius (world units) */
  radius: number
  /** Unlimited wheel width (world units) */
  width: number
  steerable: boolean
  powered: boolean
  maxSteerAngle: number
  spinSpeedMultiplier: number
  color: string
  rimColor: string
  transform: TransformData
}

export interface CarStatsData {
  maxSpeed: number
  acceleration: number
  turnSpeed: number
  mass: number
}

export interface CarColliderConfig {
  size: Vec3Tuple
  offset: Vec3Tuple
}

export interface CarMeta {
  id: string
  name: string
  archetype: string
  stats: CarStatsData
  collider: CarColliderConfig
  updatedAt?: string
}

export interface CarData {
  version: number
  meta: CarMeta
  models: CarModelEntry[]
  avatar: CarAvatarSlot
  wheels: CarWheelEntry[]
}

export type CarEditorCategory = 'models' | 'avatar' | 'wheels' | 'stats'

export function createDefaultOfficeChairCar(): CarData {
  const starCount = 5
  const starRadius = 0.65
  const wheels: CarWheelEntry[] = []
  const legModels: CarModelEntry[] = []

  for (let i = 0; i < starCount; i++) {
    const angle = (i / starCount) * Math.PI * 2
    const wx = Math.round(Math.sin(angle) * starRadius * 1000) / 1000
    const wz = Math.round(Math.cos(angle) * starRadius * 1000) / 1000

    // Caster wheel at the tip of each chair leg
    wheels.push({
      id: `wheel_caster_${i + 1}`,
      name: `Caster Wheel #${i + 1}`,
      file: '',
      style: 'caster',
      radius: 0.12,
      width: 0.08,
      steerable: true,
      powered: true,
      maxSteerAngle: 40,
      spinSpeedMultiplier: 1.0,
      color: '#1e293b',
      rimColor: '#94a3b8',
      transform: createIdentityTransform([wx, 0.12, wz], [1, 1, 1])
    })

    // Star base spoke arm
    const midX = Math.round((wx * 0.5) * 1000) / 1000
    const midZ = Math.round((wz * 0.5) * 1000) / 1000
    const halfYaw = angle * 0.5
    const qY: QuatTuple = [
      0,
      Math.round(Math.sin(halfYaw) * 10000) / 10000,
      0,
      Math.round(Math.cos(halfYaw) * 10000) / 10000
    ]

    legModels.push({
      id: `model_star_leg_${i + 1}`,
      name: `Chair Star Spoke #${i + 1}`,
      file: '',
      primitive: 'box',
      color: '#334155',
      transform: createIdentityTransform([midX, 0.24, midZ], [0.09, 0.06, starRadius], qY)
    })
  }

  return {
    version: 1,
    meta: {
      id: 'turbo-office-chair',
      name: 'Turbo Office Chair',
      archetype: 'office_chair',
      stats: {
        maxSpeed: 24,
        acceleration: 38,
        turnSpeed: 3.2,
        mass: 0.85
      },
      collider: {
        size: [1.4, 1.5, 1.4],
        offset: [0, 0.75, 0]
      },
      updatedAt: new Date().toISOString()
    },
    models: [
      ...legModels,
      {
        id: 'model_gas_cylinder',
        name: 'Pneumatic Gas Lift Cylinder',
        file: '',
        primitive: 'cylinder',
        color: '#94a3b8',
        transform: createIdentityTransform([0, 0.48, 0], [0.14, 0.5, 0.14])
      },
      {
        id: 'model_seat_cushion',
        name: 'Chair Seat Cushion',
        file: '',
        primitive: 'box',
        color: '#e63946',
        transform: createIdentityTransform([0, 0.75, 0], [0.85, 0.14, 0.85])
      },
      {
        id: 'model_backrest',
        name: 'Ergonomic Backrest',
        file: '',
        primitive: 'box',
        color: '#e63946',
        transform: createIdentityTransform([0, 1.28, 0.38], [0.8, 0.95, 0.12])
      },
      {
        id: 'model_armrest_left',
        name: 'Left Armrest',
        file: '',
        primitive: 'box',
        color: '#1e293b',
        transform: createIdentityTransform([-0.48, 0.98, 0.05], [0.1, 0.08, 0.55])
      },
      {
        id: 'model_armrest_right',
        name: 'Right Armrest',
        file: '',
        primitive: 'box',
        color: '#1e293b',
        transform: createIdentityTransform([0.48, 0.98, 0.05], [0.1, 0.08, 0.55])
      }
    ],
    avatar: {
      id: 'avatar_slot',
      name: 'Player Avatar Spot',
      file: '/models/TestAvatar.glb',
      showPreview: true,
      transform: createIdentityTransform([0, 0.82, -0.02], [1, 1, 1])
    },
    wheels
  }
}

export function createRollingShelfCar(): CarData {
  return {
    version: 1,
    meta: {
      id: 'rolling-warehouse-shelf',
      name: 'Heavy Rolling Shelf',
      archetype: 'shelf',
      stats: {
        maxSpeed: 26,
        acceleration: 30,
        turnSpeed: 2.5,
        mass: 1.4
      },
      collider: {
        size: [1.6, 2.2, 2.4],
        offset: [0, 1.1, 0]
      },
      updatedAt: new Date().toISOString()
    },
    models: [
      {
        id: 'shelf_level_1',
        name: 'Bottom Shelf Plank',
        file: '',
        primitive: 'box',
        color: '#d97706',
        transform: createIdentityTransform([0, 0.38, 0], [1.5, 0.08, 2.2])
      },
      {
        id: 'shelf_level_2',
        name: 'Middle Shelf Plank',
        file: '',
        primitive: 'box',
        color: '#d97706',
        transform: createIdentityTransform([0, 1.05, 0], [1.5, 0.08, 2.2])
      },
      {
        id: 'shelf_level_3',
        name: 'Top Deck Plank',
        file: '',
        primitive: 'box',
        color: '#b45309',
        transform: createIdentityTransform([0, 1.72, 0], [1.5, 0.08, 2.2])
      },
      {
        id: 'post_fl',
        name: 'Front-Left Steel Post',
        file: '',
        primitive: 'box',
        color: '#475569',
        transform: createIdentityTransform([-0.7, 1.1, -1.04], [0.08, 1.55, 0.08])
      },
      {
        id: 'post_fr',
        name: 'Front-Right Steel Post',
        file: '',
        primitive: 'box',
        color: '#475569',
        transform: createIdentityTransform([0.7, 1.1, -1.04], [0.08, 1.55, 0.08])
      },
      {
        id: 'post_bl',
        name: 'Rear-Left Steel Post',
        file: '',
        primitive: 'box',
        color: '#475569',
        transform: createIdentityTransform([-0.7, 1.1, 1.04], [0.08, 1.55, 0.08])
      },
      {
        id: 'post_br',
        name: 'Rear-Right Steel Post',
        file: '',
        primitive: 'box',
        color: '#475569',
        transform: createIdentityTransform([0.7, 1.1, 1.04], [0.08, 1.55, 0.08])
      }
    ],
    avatar: {
      id: 'avatar_slot',
      name: 'Player Avatar Spot',
      file: '/models/TestAvatar.glb',
      showPreview: true,
      transform: createIdentityTransform([0, 1.1, -0.2], [1, 1, 1])
    },
    wheels: [
      {
        id: 'wheel_fl',
        name: 'Front-Left Caster',
        file: '',
        style: 'caster',
        radius: 0.2,
        width: 0.12,
        steerable: true,
        powered: true,
        maxSteerAngle: 35,
        spinSpeedMultiplier: 1.0,
        color: '#0f172a',
        rimColor: '#f59e0b',
        transform: createIdentityTransform([-0.7, 0.2, -1.0], [1, 1, 1])
      },
      {
        id: 'wheel_fr',
        name: 'Front-Right Caster',
        file: '',
        style: 'caster',
        radius: 0.2,
        width: 0.12,
        steerable: true,
        powered: true,
        maxSteerAngle: 35,
        spinSpeedMultiplier: 1.0,
        color: '#0f172a',
        rimColor: '#f59e0b',
        transform: createIdentityTransform([0.7, 0.2, -1.0], [1, 1, 1])
      },
      {
        id: 'wheel_ml',
        name: 'Mid-Left Heavy Wheel',
        file: '',
        style: 'standard',
        radius: 0.22,
        width: 0.14,
        steerable: false,
        powered: true,
        maxSteerAngle: 0,
        spinSpeedMultiplier: 1.0,
        color: '#0f172a',
        rimColor: '#94a3b8',
        transform: createIdentityTransform([-0.75, 0.22, 0], [1, 1, 1])
      },
      {
        id: 'wheel_mr',
        name: 'Mid-Right Heavy Wheel',
        file: '',
        style: 'standard',
        radius: 0.22,
        width: 0.14,
        steerable: false,
        powered: true,
        maxSteerAngle: 0,
        spinSpeedMultiplier: 1.0,
        color: '#0f172a',
        rimColor: '#94a3b8',
        transform: createIdentityTransform([0.75, 0.22, 0], [1, 1, 1])
      },
      {
        id: 'wheel_bl',
        name: 'Rear-Left Caster',
        file: '',
        style: 'caster',
        radius: 0.2,
        width: 0.12,
        steerable: false,
        powered: true,
        maxSteerAngle: 0,
        spinSpeedMultiplier: 1.0,
        color: '#0f172a',
        rimColor: '#f59e0b',
        transform: createIdentityTransform([-0.7, 0.2, 1.0], [1, 1, 1])
      },
      {
        id: 'wheel_br',
        name: 'Rear-Right Caster',
        file: '',
        style: 'caster',
        radius: 0.2,
        width: 0.12,
        steerable: false,
        powered: true,
        maxSteerAngle: 0,
        spinSpeedMultiplier: 1.0,
        color: '#0f172a',
        rimColor: '#f59e0b',
        transform: createIdentityTransform([0.7, 0.2, 1.0], [1, 1, 1])
      }
    ]
  }
}

export function createBlankCar(): CarData {
  return {
    version: 1,
    meta: {
      id: `car-${Date.now().toString(36)}`,
      name: 'New Custom Ride',
      archetype: 'custom',
      stats: {
        maxSpeed: 22,
        acceleration: 35,
        turnSpeed: 2.8,
        mass: 1.0
      },
      collider: {
        size: [1.6, 1.2, 2.2],
        offset: [0, 0.6, 0]
      },
      updatedAt: new Date().toISOString()
    },
    models: [
      {
        id: 'model_chassis',
        name: 'Base Platform',
        file: '',
        primitive: 'box',
        color: '#3b82f6',
        transform: createIdentityTransform([0, 0.4, 0], [1.4, 0.2, 2.0])
      }
    ],
    avatar: {
      id: 'avatar_slot',
      name: 'Player Avatar Spot',
      file: '/models/TestAvatar.glb',
      showPreview: true,
      transform: createIdentityTransform([0, 0.5, 0], [1, 1, 1])
    },
    wheels: [
      {
        id: 'wheel_1',
        name: 'Front-Left Wheel',
        file: '',
        style: 'standard',
        radius: 0.3,
        width: 0.18,
        steerable: true,
        powered: true,
        maxSteerAngle: 32,
        spinSpeedMultiplier: 1.0,
        color: '#1e293b',
        rimColor: '#e2e8f0',
        transform: createIdentityTransform([-0.8, 0.3, -0.75], [1, 1, 1])
      },
      {
        id: 'wheel_2',
        name: 'Front-Right Wheel',
        file: '',
        style: 'standard',
        radius: 0.3,
        width: 0.18,
        steerable: true,
        powered: true,
        maxSteerAngle: 32,
        spinSpeedMultiplier: 1.0,
        color: '#1e293b',
        rimColor: '#e2e8f0',
        transform: createIdentityTransform([0.8, 0.3, -0.75], [1, 1, 1])
      },
      {
        id: 'wheel_3',
        name: 'Rear-Left Wheel',
        file: '',
        style: 'standard',
        radius: 0.3,
        width: 0.18,
        steerable: false,
        powered: true,
        maxSteerAngle: 0,
        spinSpeedMultiplier: 1.0,
        color: '#1e293b',
        rimColor: '#e2e8f0',
        transform: createIdentityTransform([-0.8, 0.3, 0.75], [1, 1, 1])
      },
      {
        id: 'wheel_4',
        name: 'Rear-Right Wheel',
        file: '',
        style: 'standard',
        radius: 0.3,
        width: 0.18,
        steerable: false,
        powered: true,
        maxSteerAngle: 0,
        spinSpeedMultiplier: 1.0,
        color: '#1e293b',
        rimColor: '#e2e8f0',
        transform: createIdentityTransform([0.8, 0.3, 0.75], [1, 1, 1])
      }
    ]
  }
}
