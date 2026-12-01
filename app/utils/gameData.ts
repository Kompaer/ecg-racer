import * as THREE from 'three'

export interface CharacterConfig {
  id: string
  name: string
  title: string
  tagline: string
  color: string
  accentColor: string
  emissiveColor: string
  kartModel: string
  altModel: string
  driverHatColor: string
  stats: {
    speed: number        // 1 - 10
    acceleration: number // 1 - 10
    handling: number     // 1 - 10
    drift: number        // 1 - 10
    weight: number       // 1 - 10
  }
  physics: {
    maxSpeed: number
    accel: number
    turnSpeed: number
    driftChargeRate: number
    mass: number
  }
}

export interface BoostPadDef {
  t: number       // 0..1 along spline
  offset: number  // lateral offset (-1..1 ratio of halfWidth)
  length: number
}

export interface RampDef {
  t: number       // 0..1 along spline
  offset: number  // lateral offset (-1..1 ratio of halfWidth)
  width: number
  length: number
  height: number
}

export interface TrackConfig {
  id: string
  name: string
  cup: string
  difficulty: 'Easy' | 'Medium' | 'Hard'
  difficultyColor: string
  laps: number
  roadWidth: number
  description: string
  previewGradient: string
  theme: {
    skyTop: string
    skyBottom: string
    fogColor: string
    groundColor: string
    roadColor: string
    roadStripeColor: string
    curbColorA: string
    curbColorB: string
    wallColor: string
    ambientIntensity: number
    sunColor: string
    isRainbow?: boolean
    hasSpaceStars?: boolean
  }
  waypoints: [number, number, number][]
  boostPads: BoostPadDef[]
  ramps: RampDef[]
  itemBoxClusters: number[] // t values along track (0..1)
  coinClusters: { tStart: number; count: number; offset: number }[]
}

export type ItemType =
  | 'mushroom'
  | 'green_shell'
  | 'red_shell'
  | 'banana'
  | 'star'
  | 'lightning'

export interface ItemMetadata {
  id: ItemType
  name: string
  emoji: string
  color: string
  description: string
}

export const ITEMS: Record<ItemType, ItemMetadata> = {
  mushroom: {
    id: 'mushroom',
    name: 'Turbo Mushroom',
    emoji: '🍄',
    color: '#ef4444',
    description: 'Instant high-speed rocket burst & ignores off-road slowdown!'
  },
  green_shell: {
    id: 'green_shell',
    name: 'Green Shell',
    emoji: '🐢',
    color: '#10b981',
    description: 'Fires forward at high speed, ricocheting off track walls!'
  },
  red_shell: {
    id: 'red_shell',
    name: 'Homing Red Shell',
    emoji: '🎯',
    color: '#f43f5e',
    description: 'Locks onto the next racer ahead and hunts them down!'
  },
  banana: {
    id: 'banana',
    name: 'Giant Banana',
    emoji: '🍌',
    color: '#facc15',
    description: 'Drops a slippery hazard behind your kart that spins out rivals!'
  },
  star: {
    id: 'star',
    name: 'Super Star',
    emoji: '⭐',
    color: '#fbbf24',
    description: 'Invincibility, top-speed surge, and knocks away any kart on contact!'
  },
  lightning: {
    id: 'lightning',
    name: 'Thunderbolt',
    emoji: '⚡',
    color: '#38bdf8',
    description: 'Strikes all rival karts ahead, spinning them out and shrinking their speed!'
  }
}

export const CHARACTERS: CharacterConfig[] = [
  {
    id: 'blaze',
    name: 'Blaze',
    title: 'Crimson Striker',
    tagline: 'All-around grand prix champion with balanced speed and cornering.',
    color: '#ef4444',
    accentColor: '#fca5a5',
    emissiveColor: '#dc2626',
    kartModel: '/models/raceCarRed.glb',
    altModel: '/models/vehicle-truck-red.glb',
    driverHatColor: '#ef4444',
    stats: {
      speed: 8,
      acceleration: 8,
      handling: 8,
      drift: 8,
      weight: 6
    },
    physics: {
      maxSpeed: 48,
      accel: 34,
      turnSpeed: 2.35,
      driftChargeRate: 1.05,
      mass: 2.2
    }
  },
  {
    id: 'volt',
    name: 'Volt',
    title: 'Emerald Drifter',
    tagline: 'Hyper-agile corner specialist who charges Mini-Turbo sparks 25% faster.',
    color: '#10b981',
    accentColor: '#6ee7b7',
    emissiveColor: '#059669',
    kartModel: '/models/raceCarGreen.glb',
    altModel: '/models/vehicle-truck-green.glb',
    driverHatColor: '#10b981',
    stats: {
      speed: 7,
      acceleration: 10,
      handling: 9,
      drift: 10,
      weight: 4
    },
    physics: {
      maxSpeed: 46,
      accel: 40,
      turnSpeed: 2.6,
      driftChargeRate: 1.3,
      mass: 1.8
    }
  },
  {
    id: 'sunburst',
    name: 'Sunburst',
    title: 'Solar Apex',
    tagline: 'Aerodynamic speed demon built for blistering straightaway velocity.',
    color: '#f97316',
    accentColor: '#fdba74',
    emissiveColor: '#ea580c',
    kartModel: '/models/raceCarOrange.glb',
    altModel: '/models/vehicle-truck-yellow.glb',
    driverHatColor: '#f97316',
    stats: {
      speed: 10,
      acceleration: 7,
      handling: 7,
      drift: 8,
      weight: 7
    },
    physics: {
      maxSpeed: 51,
      accel: 31,
      turnSpeed: 2.15,
      driftChargeRate: 1.0,
      mass: 2.5
    }
  },
  {
    id: 'titan',
    name: 'Titan',
    title: 'Phantom Bruiser',
    tagline: 'Heavyweight powerhouse that dominates collisions and crushes rivals.',
    color: '#a855f7',
    accentColor: '#d8b4fe',
    emissiveColor: '#9333ea',
    kartModel: '/models/raceCarWhite.glb',
    altModel: '/models/vehicle-truck-purple.glb',
    driverHatColor: '#9333ea',
    stats: {
      speed: 9,
      acceleration: 6,
      handling: 6,
      drift: 7,
      weight: 10
    },
    physics: {
      maxSpeed: 50,
      accel: 29,
      turnSpeed: 2.0,
      driftChargeRate: 0.95,
      mass: 3.4
    }
  }
]

export const TRACKS: TrackConfig[] = [
  {
    id: 'meadow',
    name: 'Mushroom Meadow Circuit',
    cup: 'Mushroom Cup',
    difficulty: 'Easy',
    difficultyColor: '#22c55e',
    laps: 3,
    roadWidth: 18,
    description: 'A sunny, sweeping grand prix circuit through lush green hills, red-and-white curbs, and high-flying bridge ramps.',
    previewGradient: 'linear-gradient(135deg, #16a34a 0%, #0ea5e9 100%)',
    theme: {
      skyTop: '#1d4ed8',
      skyBottom: '#bae6fd',
      fogColor: '#bae6fd',
      groundColor: '#22c55e',
      roadColor: '#334155',
      roadStripeColor: '#f8fafc',
      curbColorA: '#ef4444',
      curbColorB: '#f8fafc',
      wallColor: '#e2e8f0',
      ambientIntensity: 1.3,
      sunColor: '#fffbeb',
      isRainbow: false,
      hasSpaceStars: false
    },
    waypoints: [
      [0, 0.2, 0],
      [0, 0.2, -90],
      [35, 2.5, -165],
      [110, 4.0, -185],
      [175, 1.5, -135],
      [190, 0.2, -50],
      [140, 0.2, 20],
      [165, 3.0, 95],
      [120, 0.2, 165],
      [40, 0.2, 155],
      [-10, 0.2, 85]
    ],
    boostPads: [
      { t: 0.08, offset: 0, length: 9 },
      { t: 0.26, offset: -0.35, length: 9 },
      { t: 0.48, offset: 0.3, length: 9 },
      { t: 0.68, offset: 0, length: 9 },
      { t: 0.88, offset: -0.25, length: 9 }
    ],
    ramps: [
      { t: 0.19, offset: 0, width: 8, length: 10, height: 1.9 },
      { t: 0.72, offset: 0.2, width: 7, length: 9, height: 1.8 }
    ],
    itemBoxClusters: [0.13, 0.41, 0.63, 0.84],
    coinClusters: [
      { tStart: 0.04, count: 5, offset: -0.35 },
      { tStart: 0.32, count: 5, offset: 0.25 },
      { tStart: 0.55, count: 5, offset: 0 },
      { tStart: 0.78, count: 5, offset: 0.3 }
    ]
  },
  {
    id: 'canyon',
    name: 'Sunset Canyon Speedway',
    cup: 'Flower Cup',
    difficulty: 'Medium',
    difficultyColor: '#f59e0b',
    laps: 3,
    roadWidth: 17,
    description: 'Blaze through golden terracotta canyons, hairpin drift corners, and mesa jump ramps under a blazing desert sunset.',
    previewGradient: 'linear-gradient(135deg, #ea580c 0%, #facc15 100%)',
    theme: {
      skyTop: '#7c2d12',
      skyBottom: '#fdba74',
      fogColor: '#fed7aa',
      groundColor: '#d97706',
      roadColor: '#451a03',
      roadStripeColor: '#fde047',
      curbColorA: '#f97316',
      curbColorB: '#fef08a',
      wallColor: '#b45309',
      ambientIntensity: 1.25,
      sunColor: '#fed7aa',
      isRainbow: false,
      hasSpaceStars: false
    },
    waypoints: [
      [0, 0.2, 0],
      [0, 0.2, -100],
      [50, 4.5, -180],
      [135, 6.0, -165],
      [155, 2.0, -85],
      [95, 0.2, -35],
      [115, 0.2, 35],
      [195, 3.5, 85],
      [170, 5.0, 170],
      [80, 1.5, 190],
      [10, 0.2, 130],
      [-15, 0.2, 65]
    ],
    boostPads: [
      { t: 0.07, offset: 0.25, length: 9 },
      { t: 0.22, offset: 0, length: 10 },
      { t: 0.39, offset: -0.35, length: 9 },
      { t: 0.58, offset: 0.3, length: 9 },
      { t: 0.76, offset: 0, length: 10 },
      { t: 0.91, offset: -0.2, length: 9 }
    ],
    ramps: [
      { t: 0.16, offset: 0, width: 8, length: 11, height: 2.2 },
      { t: 0.64, offset: 0, width: 8, length: 10, height: 2.1 },
      { t: 0.85, offset: 0.25, width: 7, length: 9, height: 1.8 }
    ],
    itemBoxClusters: [0.11, 0.34, 0.53, 0.79],
    coinClusters: [
      { tStart: 0.03, count: 6, offset: 0 },
      { tStart: 0.27, count: 5, offset: -0.3 },
      { tStart: 0.47, count: 6, offset: 0.3 },
      { tStart: 0.70, count: 5, offset: -0.2 }
    ]
  },
  {
    id: 'rainbow',
    name: 'Starlight Rainbow Road',
    cup: 'Special Cup',
    difficulty: 'Hard',
    difficultyColor: '#ec4899',
    laps: 3,
    roadWidth: 16.5,
    description: 'Race across a luminous prism highway suspended in deep space with cosmic wave hills, starlight guardrails, and hyper-boosts!',
    previewGradient: 'linear-gradient(135deg, #6366f1 0%, #ec4899 50%, #06b6d4 100%)',
    theme: {
      skyTop: '#030712',
      skyBottom: '#1e1b4b',
      fogColor: '#0f172a',
      groundColor: '#090d16',
      roadColor: '#312e81',
      roadStripeColor: '#38bdf8',
      curbColorA: '#ec4899',
      curbColorB: '#22d3ee',
      wallColor: '#38bdf8',
      ambientIntensity: 1.5,
      sunColor: '#e0e7ff',
      isRainbow: true,
      hasSpaceStars: true
    },
    waypoints: [
      [0, 1.0, 0],
      [0, 1.5, -105],
      [60, 7.5, -190],
      [155, 4.0, -175],
      [205, 8.5, -90],
      [145, 3.0, -10],
      [85, 6.0, 45],
      [155, 9.0, 125],
      [105, 4.0, 205],
      [20, 2.0, 175],
      [-20, 1.0, 90]
    ],
    boostPads: [
      { t: 0.06, offset: 0, length: 10 },
      { t: 0.18, offset: -0.3, length: 10 },
      { t: 0.31, offset: 0.3, length: 10 },
      { t: 0.44, offset: 0, length: 10 },
      { t: 0.57, offset: -0.35, length: 10 },
      { t: 0.71, offset: 0.35, length: 10 },
      { t: 0.83, offset: 0, length: 10 },
      { t: 0.93, offset: 0, length: 10 }
    ],
    ramps: [
      { t: 0.14, offset: 0, width: 8.5, length: 11, height: 2.3 },
      { t: 0.40, offset: 0, width: 8.5, length: 11, height: 2.4 },
      { t: 0.66, offset: 0, width: 8.5, length: 11, height: 2.3 },
      { t: 0.88, offset: 0, width: 8.5, length: 10, height: 2.0 }
    ],
    itemBoxClusters: [0.10, 0.28, 0.50, 0.75],
    coinClusters: [
      { tStart: 0.02, count: 6, offset: 0.25 },
      { tStart: 0.22, count: 6, offset: -0.25 },
      { tStart: 0.46, count: 6, offset: 0 },
      { tStart: 0.62, count: 6, offset: 0.3 },
      { tStart: 0.80, count: 6, offset: -0.3 }
    ]
  }
]

export interface SampledTrackPoint {
  t: number
  position: THREE.Vector3
  tangent: THREE.Vector3
  normal: THREE.Vector3
  binormal: THREE.Vector3 // right vector
}

export interface BuiltTrackData {
  curve: THREE.CatmullRomCurve3
  totalLength: number
  samples: SampledTrackPoint[]
  roadGeometry: THREE.BufferGeometry
  curbLeftGeometry: THREE.BufferGeometry
  curbRightGeometry: THREE.BufferGeometry
  centerLineGeometry: THREE.BufferGeometry
  wallSegments: {
    position: [number, number, number]
    rotation: [number, number, number]
    size: [number, number, number]
    side: 'left' | 'right'
    color: string
  }[]
  boostPadMeshes: {
    id: string
    t: number
    position: [number, number, number]
    rotation: [number, number, number]
    size: [number, number, number]
  }[]
  rampMeshes: {
    id: string
    t: number
    position: [number, number, number]
    rotation: [number, number, number]
    size: [number, number, number]
  }[]
  itemBoxes: {
    id: string
    t: number
    position: [number, number, number]
    active: boolean
    respawnTimer: number
  }[]
  coins: {
    id: string
    t: number
    position: [number, number, number]
    active: boolean
    respawnTimer: number
  }[]
  sceneryProps: {
    id: string
    model: 'treeLarge' | 'treeSmall' | 'tent' | 'pylon' | 'grandStand' | 'flagCheckers'
    position: [number, number, number]
    rotationY: number
    scale: number
  }[]
  startLineTransform: {
    position: [number, number, number]
    rotationY: number
  }
  spawnSlots: {
    position: [number, number, number]
    yaw: number
    t: number
  }[]
}

/**
 * Builds all 3D geometries, colliders, item positions, boost pads, and scenery for a TrackConfig.
 */
export function buildTrackGeometry(track: TrackConfig): BuiltTrackData {
  const pts = track.waypoints.map(([x, y, z]) => new THREE.Vector3(x, y, z))
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5)
  const totalLength = curve.getLength()

  const numSamples = 360
  const samples: SampledTrackPoint[] = []
  const up = new THREE.Vector3(0, 1, 0)

  for (let i = 0; i <= numSamples; i++) {
    const t = i / numSamples
    const position = curve.getPointAt(t)
    const tangent = curve.getTangentAt(t).normalize()
    // Horizontal right vector so the road doesn't twist awkwardly
    const flatTangent = new THREE.Vector3(tangent.x, 0, tangent.z).normalize()
    const binormal = new THREE.Vector3().crossVectors(flatTangent, up).normalize()
    const normal = new THREE.Vector3().crossVectors(binormal, tangent).normalize()
    samples.push({ t, position, tangent, normal, binormal })
  }

  const halfWidth = track.roadWidth / 2
  const roadPositions: number[] = []
  const roadNormals: number[] = []
  const roadColors: number[] = []
  const roadUvs: number[] = []
  const roadIndices: number[] = []

  const curbWidth = 1.35
  const curbHeight = 0.22
  const curbLeftPos: number[] = []
  const curbLeftColors: number[] = []
  const curbLeftIndices: number[] = []

  const curbRightPos: number[] = []
  const curbRightColors: number[] = []
  const curbRightIndices: number[] = []

  const centerPos: number[] = []
  const centerIndices: number[] = []

  const baseRoadColor = new THREE.Color(track.theme.roadColor)
  const curbColorA = new THREE.Color(track.theme.curbColorA)
  const curbColorB = new THREE.Color(track.theme.curbColorB)

  for (let i = 0; i <= numSamples; i++) {
    const s = samples[i]!
    const leftEdge = s.position.clone().addScaledVector(s.binormal, -halfWidth)
    const rightEdge = s.position.clone().addScaledVector(s.binormal, halfWidth)

    roadPositions.push(leftEdge.x, leftEdge.y, leftEdge.z)
    roadPositions.push(rightEdge.x, rightEdge.y, rightEdge.z)

    roadNormals.push(0, 1, 0, 0, 1, 0)
    roadUvs.push(0, s.t * 40, 1, s.t * 40)

    if (track.theme.isRainbow) {
      const cLeft = new THREE.Color().setHSL((s.t * 6) % 1, 0.85, 0.52)
      const cRight = new THREE.Color().setHSL((s.t * 6 + 0.18) % 1, 0.85, 0.52)
      roadColors.push(cLeft.r, cLeft.g, cLeft.b, cRight.r, cRight.g, cRight.b)
    } else {
      const shade = 0.94 + 0.06 * Math.sin(i * 0.4)
      roadColors.push(
        baseRoadColor.r * shade,
        baseRoadColor.g * shade,
        baseRoadColor.b * shade,
        baseRoadColor.r * shade,
        baseRoadColor.g * shade,
        baseRoadColor.b * shade
      )
    }

    // Curbs
    const leftOuter = leftEdge.clone().addScaledVector(s.binormal, -curbWidth)
    const rightOuter = rightEdge.clone().addScaledVector(s.binormal, curbWidth)
    const isAltCurb = Math.floor(i / 2) % 2 === 0
    const cc = isAltCurb ? curbColorA : curbColorB

    curbLeftPos.push(
      leftOuter.x, leftOuter.y + curbHeight, leftOuter.z,
      leftEdge.x, leftEdge.y + curbHeight, leftEdge.z
    )
    curbLeftColors.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b)

    curbRightPos.push(
      rightEdge.x, rightEdge.y + curbHeight, rightEdge.z,
      rightOuter.x, rightOuter.y + curbHeight, rightOuter.z
    )
    curbRightColors.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b)

    // Dashed center stripe
    const centerL = s.position.clone().addScaledVector(s.binormal, -0.25)
    const centerR = s.position.clone().addScaledVector(s.binormal, 0.25)
    centerPos.push(
      centerL.x, centerL.y + 0.05, centerL.z,
      centerR.x, centerR.y + 0.05, centerR.z
    )

    if (i < numSamples) {
      const idx = i * 2
      roadIndices.push(idx, idx + 1, idx + 2)
      roadIndices.push(idx + 1, idx + 3, idx + 2)

      curbLeftIndices.push(idx, idx + 1, idx + 2)
      curbLeftIndices.push(idx + 1, idx + 3, idx + 2)

      curbRightIndices.push(idx, idx + 1, idx + 2)
      curbRightIndices.push(idx + 1, idx + 3, idx + 2)

      if (i % 4 < 2) {
        centerIndices.push(idx, idx + 1, idx + 2)
        centerIndices.push(idx + 1, idx + 3, idx + 2)
      }
    }
  }

  const roadGeometry = new THREE.BufferGeometry()
  roadGeometry.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3))
  roadGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(roadNormals, 3))
  roadGeometry.setAttribute('color', new THREE.Float32BufferAttribute(roadColors, 3))
  roadGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2))
  roadGeometry.setIndex(roadIndices)
  roadGeometry.computeVertexNormals()

  const curbLeftGeometry = new THREE.BufferGeometry()
  curbLeftGeometry.setAttribute('position', new THREE.Float32BufferAttribute(curbLeftPos, 3))
  curbLeftGeometry.setAttribute('color', new THREE.Float32BufferAttribute(curbLeftColors, 3))
  curbLeftGeometry.setIndex(curbLeftIndices)
  curbLeftGeometry.computeVertexNormals()

  const curbRightGeometry = new THREE.BufferGeometry()
  curbRightGeometry.setAttribute('position', new THREE.Float32BufferAttribute(curbRightPos, 3))
  curbRightGeometry.setAttribute('color', new THREE.Float32BufferAttribute(curbRightColors, 3))
  curbRightGeometry.setIndex(curbRightIndices)
  curbRightGeometry.computeVertexNormals()

  const centerLineGeometry = new THREE.BufferGeometry()
  centerLineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(centerPos, 3))
  centerLineGeometry.setIndex(centerIndices)
  centerLineGeometry.computeVertexNormals()

  // Physical Barrier Walls along left and right edges (sampled every 4 steps = 90 segments per side)
  const wallSegments: BuiltTrackData['wallSegments'] = []
  const wallStep = 4
  const wallOffset = halfWidth + curbWidth + 0.9
  const wallHeight = 2.4
  const wallThickness = 1.1

  for (let i = 0; i < numSamples; i += wallStep) {
    const s1 = samples[i]!
    const s2 = samples[Math.min(numSamples, i + wallStep)]!

    const p1L = s1.position.clone().addScaledVector(s1.binormal, -wallOffset)
    const p2L = s2.position.clone().addScaledVector(s2.binormal, -wallOffset)
    const midL = p1L.clone().add(p2L).multiplyScalar(0.5)
    const lenL = p1L.distanceTo(p2L) + 0.45
    const dirL = p2L.clone().sub(p1L).normalize()
    const yawL = Math.atan2(dirL.x, dirL.z)

    const isAccent = (i / wallStep) % 2 === 0
    wallSegments.push({
      position: [midL.x, midL.y + wallHeight * 0.45, midL.z],
      rotation: [0, yawL, 0],
      size: [wallThickness, wallHeight, lenL],
      side: 'left',
      color: isAccent ? track.theme.curbColorA : track.theme.wallColor
    })

    const p1R = s1.position.clone().addScaledVector(s1.binormal, wallOffset)
    const p2R = s2.position.clone().addScaledVector(s2.binormal, wallOffset)
    const midR = p1R.clone().add(p2R).multiplyScalar(0.5)
    const lenR = p1R.distanceTo(p2R) + 0.45
    const dirR = p2R.clone().sub(p1R).normalize()
    const yawR = Math.atan2(dirR.x, dirR.z)

    wallSegments.push({
      position: [midR.x, midR.y + wallHeight * 0.45, midR.z],
      rotation: [0, yawR, 0],
      size: [wallThickness, wallHeight, lenR],
      side: 'right',
      color: isAccent ? track.theme.curbColorA : track.theme.wallColor
    })
  }

  // Boost Pads
  const boostPadMeshes: BuiltTrackData['boostPadMeshes'] = track.boostPads.map((bp, idx) => {
    const sample = getSampleAtT(samples, bp.t)
    const pos = sample.position.clone().addScaledVector(sample.binormal, bp.offset * (halfWidth * 0.65))
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z)
    const pitch = -Math.asin(Math.max(-0.5, Math.min(0.5, sample.tangent.y)))
    return {
      id: `boost-${idx}`,
      t: bp.t,
      position: [pos.x, pos.y + 0.08, pos.z],
      rotation: [pitch, yaw, 0],
      size: [4.2, 0.14, bp.length]
    }
  })

  // Ramps
  const rampMeshes: BuiltTrackData['rampMeshes'] = track.ramps.map((rmp, idx) => {
    const sample = getSampleAtT(samples, rmp.t)
    const pos = sample.position.clone().addScaledVector(sample.binormal, rmp.offset * (halfWidth * 0.5))
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z)
    const rampTilt = -0.19 // upward launch angle in local +Z
    return {
      id: `ramp-${idx}`,
      t: rmp.t,
      position: [pos.x, pos.y + rmp.height * 0.25, pos.z],
      rotation: [rampTilt, yaw, 0],
      size: [rmp.width, 0.5, rmp.length]
    }
  })

  // Item Boxes (4 boxes across the road per cluster)
  const itemBoxes: BuiltTrackData['itemBoxes'] = []
  track.itemBoxClusters.forEach((tVal, cIdx) => {
    const sample = getSampleAtT(samples, tVal)
    const offsets = [-0.55, -0.18, 0.18, 0.55]
    offsets.forEach((lat, bIdx) => {
      const p = sample.position.clone().addScaledVector(sample.binormal, lat * (halfWidth * 0.78))
      itemBoxes.push({
        id: `itembox-${cIdx}-${bIdx}`,
        t: tVal,
        position: [p.x, p.y + 1.45, p.z],
        active: true,
        respawnTimer: 0
      })
    })
  })

  // Coins
  const coins: BuiltTrackData['coins'] = []
  track.coinClusters.forEach((cluster, cIdx) => {
    for (let i = 0; i < cluster.count; i++) {
      const tVal = (cluster.tStart + i * 0.012) % 1
      const sample = getSampleAtT(samples, tVal)
      const p = sample.position.clone().addScaledVector(sample.binormal, cluster.offset * (halfWidth * 0.72))
      coins.push({
        id: `coin-${cIdx}-${i}`,
        t: tVal,
        position: [p.x, p.y + 1.0, p.z],
        active: true,
        respawnTimer: 0
      })
    }
  })

  // Scenery Props outside the track walls
  const sceneryProps: BuiltTrackData['sceneryProps'] = []
  for (let i = 0; i < numSamples; i += 9) {
    const s = samples[i]!
    const side = (i / 9) % 2 === 0 ? -1 : 1
    const dist = halfWidth + 7.5 + ((i * 17) % 14)
    const p = s.position.clone().addScaledVector(s.binormal, side * dist)
    const yaw = Math.atan2(-side * s.binormal.x, -side * s.binormal.z)

    if (track.id === 'meadow') {
      sceneryProps.push({
        id: `prop-${i}`,
        model: i % 18 === 0 ? 'treeLarge' : 'treeSmall',
        position: [p.x, Math.max(0, p.y - 0.2), p.z],
        rotationY: yaw,
        scale: 3.2 + (i % 3) * 0.6
      })
    } else if (track.id === 'canyon') {
      sceneryProps.push({
        id: `prop-${i}`,
        model: i % 27 === 0 ? 'tent' : 'pylon',
        position: [p.x, Math.max(0, p.y - 0.2), p.z],
        rotationY: yaw,
        scale: i % 27 === 0 ? 3.5 : 2.8
      })
    } else {
      sceneryProps.push({
        id: `prop-${i}`,
        model: 'flagCheckers',
        position: [p.x, p.y, p.z],
        rotationY: yaw,
        scale: 3.2
      })
    }
  }

  // Add grandstands near the start/finish line
  const startSample = samples[0]!
  const gsLeft = startSample.position.clone().addScaledVector(startSample.binormal, -(halfWidth + 9.5))
  const gsRight = startSample.position.clone().addScaledVector(startSample.binormal, halfWidth + 9.5)
  const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z)

  sceneryProps.push(
    {
      id: 'grandstand-left',
      model: 'grandStand',
      position: [gsLeft.x, gsLeft.y, gsLeft.z],
      rotationY: startYaw + Math.PI / 2,
      scale: 4.5
    },
    {
      id: 'grandstand-right',
      model: 'grandStand',
      position: [gsRight.x, gsRight.y, gsRight.z],
      rotationY: startYaw - Math.PI / 2,
      scale: 4.5
    }
  )

  // Spawn grid slots (4 karts in 2x2 staggered formation behind start line)
  const spawnSlots: BuiltTrackData['spawnSlots'] = [
    { t: 0.982, offset: -0.32 },
    { t: 0.980, offset: 0.32 },
    { t: 0.968, offset: -0.32 },
    { t: 0.966, offset: 0.32 }
  ].map((slot) => {
    const smp = getSampleAtT(samples, slot.t)
    const pos = smp.position.clone().addScaledVector(smp.binormal, slot.offset * (halfWidth * 0.65))
    const yaw = Math.atan2(smp.tangent.x, smp.tangent.z)
    return {
      position: [pos.x, pos.y + 1.5, pos.z],
      yaw,
      t: slot.t
    }
  })

  return {
    curve,
    totalLength,
    samples,
    roadGeometry,
    curbLeftGeometry,
    curbRightGeometry,
    centerLineGeometry,
    wallSegments,
    boostPadMeshes,
    rampMeshes,
    itemBoxes,
    coins,
    sceneryProps,
    startLineTransform: {
      position: [startSample.position.x, startSample.position.y + 0.1, startSample.position.z],
      rotationY: startYaw
    },
    spawnSlots
  }
}

export function getSampleAtT(samples: SampledTrackPoint[], t: number): SampledTrackPoint {
  const wrapped = ((t % 1) + 1) % 1
  const idx = Math.min(samples.length - 1, Math.floor(wrapped * (samples.length - 1)))
  return samples[idx]!
}

/**
 * Finds the closest sample on the track spline to a given 3D world position.
 */
export function findClosestTrackSample(
  samples: SampledTrackPoint[],
  x: number,
  z: number,
  hintT?: number
): { sample: SampledTrackPoint; distanceSq: number; lateralOffset: number } {
  let bestIdx = 0
  let bestDistSq = Infinity

  const n = samples.length - 1
  if (hintT !== undefined) {
    // Search in a window around hintT first for speed & continuity
    const centerIdx = Math.floor((((hintT % 1) + 1) % 1) * n)
    const window = 45
    for (let offset = -window; offset <= window; offset++) {
      const idx = ((centerIdx + offset) % n + n) % n
      const s = samples[idx]!
      const dx = x - s.position.x
      const dz = z - s.position.z
      const dSq = dx * dx + dz * dz
      if (dSq < bestDistSq) {
        bestDistSq = dSq
        bestIdx = idx
      }
    }
    if (bestDistSq < 900) {
      const best = samples[bestIdx]!
      const relX = x - best.position.x
      const relZ = z - best.position.z
      const lateralOffset = relX * best.binormal.x + relZ * best.binormal.z
      return { sample: best, distanceSq: bestDistSq, lateralOffset }
    }
  }

  for (let i = 0; i < n; i++) {
    const s = samples[i]!
    const dx = x - s.position.x
    const dz = z - s.position.z
    const dSq = dx * dx + dz * dz
    if (dSq < bestDistSq) {
      bestDistSq = dSq
      bestIdx = i
    }
  }

  const best = samples[bestIdx]!
  const relX = x - best.position.x
  const relZ = z - best.position.z
  const lateralOffset = relX * best.binormal.x + relZ * best.binormal.z
  return { sample: best, distanceSq: bestDistSq, lateralOffset }
}

/**
 * Selects a random item weighted by the racer's current position (Mario Kart rubber-banding).
 */
export function rollItemForRank(rank: number): ItemType {
  const r = Math.random()
  if (rank === 1) {
    if (r < 0.45) return 'banana'
    if (r < 0.80) return 'green_shell'
    return 'mushroom'
  }
  if (rank === 2) {
    if (r < 0.35) return 'red_shell'
    if (r < 0.65) return 'mushroom'
    if (r < 0.85) return 'green_shell'
    return 'banana'
  }
  if (rank === 3) {
    if (r < 0.38) return 'red_shell'
    if (r < 0.68) return 'mushroom'
    if (r < 0.88) return 'star'
    return 'green_shell'
  }
  // 4th place: comeback items!
  if (r < 0.35) return 'star'
  if (r < 0.65) return 'lightning'
  if (r < 0.90) return 'red_shell'
  return 'mushroom'
}
