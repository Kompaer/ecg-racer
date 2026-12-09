<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import * as THREE from 'three'
import { useLoop, useTresContext } from '@tresjs/core'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { DEFAULT_AVATAR, sanitizeAvatarSelection } from '~/types/avatar'
import type { RoomPlayerInfo } from '~/types/race'
import type { GameModeId } from '~/types/gameModes'

export interface LobbyKartProjection {
  xPct: number
  yPct: number
  visible: boolean
  zIndex: number
}

const props = withDefaults(
  defineProps<{
    players: RoomPlayerInfo[]
    carsById: Record<string, CarData>
    winnerPlayerId?: string | null
    gameMode?: GameModeId
    bigHead?: boolean
    highlightedPlayerId?: string | null
    chatTriggerByPlayerId?: Record<string, number>
    /** Bumped whenever the host changes a lobby setting -> all karts do a synchronized hype hop! */
    partyPulseAt?: number
    cameraMode?: 'wide' | 'orbit'
    /** Offset camera lookAt slightly right so the LE Foyer centers nicely next to a right-hand sidebar. */
    rightSidebarClearance?: boolean
    /** Optional custom 3D GLB model URL for the LE Building Lobby room (future upgrade!). */
    modelUrl?: string | null
    /** Imperative callback receiving projected 2D overlay coordinates for each kart. */
    onProjections?: (map: Record<string, LobbyKartProjection>) => void
  }>(),
  {
    winnerPlayerId: null,
    gameMode: 'grand_prix',
    bigHead: false,
    highlightedPlayerId: null,
    chatTriggerByPlayerId: () => ({}),
    partyPulseAt: 0,
    cameraMode: 'wide',
    rightSidebarClearance: false,
    modelUrl: null,
    onProjections: undefined
  }
)

const fallbackCar = createDefaultOfficeChairCar()
const { camera } = useTresContext()

const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const accentLightRef = shallowRef<THREE.PointLight | null>(null)
const centerRingRef = shallowRef<THREE.Mesh | null>(null)

const isMmsMode = computed(() => props.gameMode === 'mms_klausur')
const roomAccentColor = computed(() => (isMmsMode.value ? '#ff2e63' : '#00e5ff'))
const roomSecondaryAccent = computed(() => (isMmsMode.value ? '#ff9100' : '#ffd60a'))

interface WanderAgent {
  id: string
  x: number
  z: number
  yaw: number
  speed: number
  targetX: number
  targetZ: number
  retargetTimer: number
  hopTimer: number
  boostTimer: number
  lastChatTrigger: number
  group: THREE.Group | null
  crownGroup: THREE.Group | null
  motion: KartMotion
}

const ROOM_HALF_X = 7.4
const ROOM_HALF_Z = 4.3
const agents = new Map<string, WanderAgent>()

function pickRandomRoomPoint(): { x: number, z: number } {
  return {
    x: (Math.random() * 2 - 1) * (ROOM_HALF_X - 1.1),
    z: (Math.random() * 2 - 1) * (ROOM_HALF_Z - 0.9)
  }
}

function ensureAgent(playerId: string, index: number): WanderAgent {
  let agent = agents.get(playerId)
  if (!agent) {
    const angle = index * 1.35 + 0.4
    const ringR = Math.min(4.2, 1.8 + (index % 4) * 1.1)
    const startX = Math.max(-ROOM_HALF_X + 1.2, Math.min(ROOM_HALF_X - 1.2, Math.cos(angle) * ringR))
    const startZ = Math.max(-ROOM_HALF_Z + 1.0, Math.min(ROOM_HALF_Z - 1.0, Math.sin(angle) * ringR * 0.72))
    const target = pickRandomRoomPoint()
    agent = {
      id: playerId,
      x: startX,
      z: startZ,
      yaw: Math.atan2(-(target.x - startX), -(target.z - startZ)),
      speed: 2.2,
      targetX: target.x,
      targetZ: target.z,
      retargetTimer: 2.0 + Math.random() * 2.5,
      hopTimer: 0,
      boostTimer: 0,
      lastChatTrigger: props.chatTriggerByPlayerId?.[playerId] ?? 0,
      group: null,
      crownGroup: null,
      motion: {
        speed: 0,
        steer: 0,
        accel: 0.4,
        hopOffset: 0,
        boostActive: false,
        bigHead: Boolean(props.bigHead)
      }
    }
    agents.set(playerId, agent)
  }
  return agent
}

watch(
  () => props.players.map(p => p.id),
  (ids) => {
    const idSet = new Set(ids)
    for (const key of Array.from(agents.keys())) {
      if (!idSet.has(key)) agents.delete(key)
    }
    ids.forEach((id, idx) => ensureAgent(id, idx))
  },
  { immediate: true }
)

watch(
  () => props.highlightedPlayerId,
  (id) => {
    if (!id) return
    const agent = agents.get(id)
    if (agent) {
      agent.hopTimer = 0.55
      agent.boostTimer = 0.75
    }
  }
)

watch(
  () => props.partyPulseAt,
  (ts) => {
    if (!ts) return
    for (const agent of agents.values()) {
      agent.hopTimer = 0.48 + Math.random() * 0.16
      agent.boostTimer = Math.max(agent.boostTimer, 0.7)
    }
  }
)

function setKartGroupRef(playerId: string, idx: number, el: unknown) {
  const agent = ensureAgent(playerId, idx)
  agent.group = (el as THREE.Group | null) ?? null
  if (agent.group) {
    agent.group.position.set(agent.x, 0, agent.z)
    agent.group.rotation.y = agent.yaw
  }
}

function setCrownGroupRef(playerId: string, idx: number, el: unknown) {
  const agent = ensureAgent(playerId, idx)
  agent.crownGroup = (el as THREE.Group | null) ?? null
}

function getAgentMotion(playerId: string, idx: number): KartMotion {
  return ensureAgent(playerId, idx).motion
}

function getCarForPlayer(p: RoomPlayerInfo): CarData {
  return props.carsById?.[p.kartId] ?? fallbackCar
}

const projVec = new THREE.Vector3()
let sceneClock = 0
let lastProjEmit = 0

const { onBeforeRender } = useLoop()

onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.08)
  sceneClock += dt

  // 1. Gentle camera motion (classic Mario Kart Deluxe wide foyer view or smooth slow orbit)
  const cam = cameraRef.value ?? (camera.activeCamera.value as THREE.PerspectiveCamera | null)
  const xShift = props.rightSidebarClearance ? 1.8 : 0
  if (cam) {
    if (props.cameraMode === 'orbit') {
      const ang = sceneClock * 0.24
      cam.position.set(
        xShift * 0.5 + Math.sin(ang) * 12.8,
        7.8 + Math.sin(sceneClock * 0.5) * 0.45,
        Math.cos(ang) * 11.6
      )
      cam.lookAt(xShift * 0.5, 0.85, -0.3)
    } else {
      cam.position.set(
        xShift + Math.sin(sceneClock * 0.32) * 1.1,
        8.2 + Math.sin(sceneClock * 0.48) * 0.22,
        12.4 + Math.cos(sceneClock * 0.26) * 0.45
      )
      cam.lookAt(xShift, 0.65, -0.35)
    }
    cam.updateMatrixWorld()
  }

  // 2. Subtle mode-themed lobby room pulse
  if (accentLightRef.value) {
    const pulse = isMmsMode.value
      ? 2.4 + Math.sin(sceneClock * 6.0) * 1.2
      : 1.8 + Math.sin(sceneClock * 2.2) * 0.35
    accentLightRef.value.intensity = pulse
  }
  if (centerRingRef.value) {
    centerRingRef.value.rotation.z = sceneClock * (isMmsMode.value ? -0.9 : 0.35)
  }

  // 3. Autonomous kart wandering + soft separation steering + chat/highlight hops!
  const activeAgents: WanderAgent[] = []
  props.players.forEach((p, idx) => {
    activeAgents.push(ensureAgent(p.id, idx))
  })

  for (let i = 0; i < activeAgents.length; i++) {
    const a = activeAgents[i]!

    // Trigger celebratory hop + exhaust puff whenever this player chats!
    const chatTs = props.chatTriggerByPlayerId?.[a.id] ?? 0
    if (chatTs > a.lastChatTrigger) {
      a.lastChatTrigger = chatTs
      a.hopTimer = 0.55
      a.boostTimer = 0.85
    }

    a.retargetTimer -= dt
    const dxT = a.targetX - a.x
    const dzT = a.targetZ - a.z
    const distTarget = Math.hypot(dxT, dzT)
    if (distTarget < 1.35 || a.retargetTimer <= 0) {
      const next = pickRandomRoomPoint()
      a.targetX = next.x
      a.targetZ = next.z
      a.retargetTimer = 2.8 + Math.random() * 3.4
      if (Math.random() < 0.22) {
        a.boostTimer = Math.max(a.boostTimer, 0.7)
      }
    }

    // Desired direction: toward wander waypoint + soft separation from other karts & walls
    let dirX = distTarget > 0.05 ? dxT / distTarget : 0
    let dirZ = distTarget > 0.05 ? dzT / distTarget : -1

    for (let j = 0; j < activeAgents.length; j++) {
      if (i === j) continue
      const b = activeAgents[j]!
      const sx = a.x - b.x
      const sz = a.z - b.z
      const dSq = sx * sx + sz * sz
      if (dSq > 1e-4 && dSq < 6.8) {
        const d = Math.sqrt(dSq)
        const push = (2.6 - d) * 1.15
        if (push > 0) {
          dirX += (sx / d) * push
          dirZ += (sz / d) * push
        }
      }
    }

    // Gentle wall cushion so karts turn smoothly before touching walls
    if (a.x > ROOM_HALF_X - 1.5) dirX -= (a.x - (ROOM_HALF_X - 1.5)) * 1.4
    if (a.x < -ROOM_HALF_X + 1.5) dirX += ((-ROOM_HALF_X + 1.5) - a.x) * 1.4
    if (a.z > ROOM_HALF_Z - 1.3) dirZ -= (a.z - (ROOM_HALF_Z - 1.3)) * 1.4
    if (a.z < -ROOM_HALF_Z + 1.3) dirZ += ((-ROOM_HALF_Z + 1.3) - a.z) * 1.4

    const desiredYaw = Math.atan2(-dirX, -dirZ)
    let yawDiff = desiredYaw - a.yaw
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2

    const maxTurn = 2.6 * dt
    const appliedTurn = Math.max(-maxTurn, Math.min(maxTurn, yawDiff * 3.2 * dt))
    a.yaw += appliedTurn

    if (a.boostTimer > 0) a.boostTimer = Math.max(0, a.boostTimer - dt)
    const targetSpeed = (a.boostTimer > 0 ? 5.8 : 3.2) * (1 - Math.min(0.45, Math.abs(yawDiff) * 0.25))
    a.speed += (targetSpeed - a.speed) * Math.min(1, dt * 4.5)

    // Kart forward in Three.js is -Z rotated by yaw
    const fwdX = -Math.sin(a.yaw)
    const fwdZ = -Math.cos(a.yaw)
    a.x = Math.max(-ROOM_HALF_X + 0.55, Math.min(ROOM_HALF_X - 0.55, a.x + fwdX * a.speed * dt))
    a.z = Math.max(-ROOM_HALF_Z + 0.55, Math.min(ROOM_HALF_Z - 0.55, a.z + fwdZ * a.speed * dt))

    // Parabolic celebratory hop
    let hopOffset = 0
    if (a.hopTimer > 0) {
      a.hopTimer = Math.max(0, a.hopTimer - dt)
      const prog = 1 - a.hopTimer / 0.55
      hopOffset = Math.sin(prog * Math.PI) * 0.65
    }

    if (a.group) {
      a.group.position.set(a.x, 0, a.z)
      a.group.rotation.y = a.yaw
    }

    if (a.crownGroup) {
      a.crownGroup.rotation.y = sceneClock * 2.4
      a.crownGroup.position.y = 2.15 + hopOffset + Math.sin(sceneClock * 3.8) * 0.1
    }

    a.motion.speed = a.speed
    a.motion.steer = Math.max(-1, Math.min(1, yawDiff * 1.15))
    a.motion.accel = a.boostTimer > 0 ? 1 : 0.35
    a.motion.hopOffset = hopOffset
    a.motion.boostActive = a.boostTimer > 0
    a.motion.bigHead = Boolean(props.bigHead)
  }

  // 4. Project each kart's overhead anchor into 2D screen percentages (~30Hz for silky zero-jank overlays)
  if (props.onProjections && cam && sceneClock - lastProjEmit >= 0.032) {
    lastProjEmit = sceneClock
    const nextMap: Record<string, LobbyKartProjection> = {}
    for (const a of activeAgents) {
      const yAnchor = props.winnerPlayerId === a.id ? 2.55 : 2.05
      projVec.set(a.x, yAnchor + (a.motion.hopOffset ?? 0), a.z)
      projVec.project(cam)
      const visible = projVec.z >= -1 && projVec.z <= 1
      nextMap[a.id] = {
        xPct: (projVec.x * 0.5 + 0.5) * 100,
        yPct: (-projVec.y * 0.5 + 0.5) * 100,
        visible,
        zIndex: Math.max(1, Math.min(50, Math.round((1 - projVec.z) * 40)))
      }
    }
    props.onProjections(nextMap)
  }
})
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[0, 7.8, 11.6]"
    :look-at="[0, 0.7, -0.45]"
    :fov="44"
    :far="120"
  />

  <!-- Ambient + Crisp Campus Ceiling Key Light + Mode-Themed Accent Light -->
  <TresAmbientLight :intensity="isMmsMode ? 0.55 : 0.72" />
  <TresDirectionalLight
    :position="[6, 13, 8]"
    :intensity="1.45"
    cast-shadow
  />
  <TresPointLight
    ref="accentLightRef"
    :position="[0, 4.4, 0]"
    :color="roomAccentColor"
    :intensity="1.9"
    :distance="24"
  />
  <TresPointLight
    :position="[-7.5, 3.2, -3.5]"
    :color="roomSecondaryAccent"
    :intensity="1.1"
    :distance="18"
  />

  <!-- Swappable Custom 3D LE Building Lobby GLB (ready when you drop in your own model!) -->
  <CourseEditorGltfModel
    v-if="modelUrl && modelUrl.trim().length > 0"
    :src="modelUrl"
    fallback-color="#1e293b"
  />

  <!-- Stylized Placeholder Rectangular LE Building Foyer Room -->
  <TresGroup v-else>
    <!-- Main Tiled Foyer Floor (18m x 12m) -->
    <TresMesh
      :position="[0, -0.05, 0]"
      receive-shadow
    >
      <TresBoxGeometry :args="[18, 0.1, 12]" />
      <TresMeshStandardMaterial
        :color="isMmsMode ? '#1b1122' : '#151d38'"
        :roughness="0.55"
        :metalness="0.15"
      />
    </TresMesh>

    <!-- Subtle Inner Floor Carpet / Foyer Zone -->
    <TresMesh
      :position="[0, 0.008, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
      receive-shadow
    >
      <TresPlaneGeometry :args="[15.2, 9.2]" />
      <TresMeshStandardMaterial
        :color="isMmsMode ? '#271429' : '#1b264a'"
        :roughness="0.7"
      />
    </TresMesh>

    <!-- Glowing Rotating Central LE-Foyer Emblem Ring -->
    <TresMesh
      ref="centerRingRef"
      :position="[0, 0.02, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[2.2, 2.52, 40]" />
      <TresMeshBasicMaterial
        :color="roomAccentColor"
        transparent
        :opacity="0.55"
      />
    </TresMesh>
    <TresMesh
      :position="[0, 0.018, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[4.2, 4.32, 48]" />
      <TresMeshBasicMaterial
        :color="roomSecondaryAccent"
        transparent
        :opacity="0.32"
      />
    </TresMesh>

    <!-- Back Wall (z = -6) -->
    <TresMesh
      :position="[0, 2.6, -6]"
      receive-shadow
    >
      <TresBoxGeometry :args="[18.4, 5.2, 0.35]" />
      <TresMeshStandardMaterial
        :color="isMmsMode ? '#241428' : '#1c2545'"
        :roughness="0.72"
      />
    </TresMesh>
    <!-- Back Wall Baseboard + Glowing Upper Neon Trim -->
    <TresMesh :position="[0, 0.2, -5.8]">
      <TresBoxGeometry :args="[18, 0.4, 0.12]" />
      <TresMeshStandardMaterial color="#0b0e1f" />
    </TresMesh>
    <TresMesh :position="[0, 4.45, -5.78]">
      <TresBoxGeometry :args="[17.6, 0.14, 0.08]" />
      <TresMeshBasicMaterial :color="roomAccentColor" />
    </TresMesh>

    <!-- Decorative Campus Glass / Bulletin Wall Panels on Back Wall -->
    <TresMesh
      v-for="panelX in [-5.2, 0, 5.2]"
      :key="`wall-panel-${panelX}`"
      :position="[panelX, 2.5, -5.78]"
    >
      <TresBoxGeometry :args="[3.6, 2.2, 0.08]" />
      <TresMeshStandardMaterial
        :color="isMmsMode ? '#38152d' : '#10244a'"
        :emissive="roomAccentColor"
        :emissive-intensity="0.16"
        :roughness="0.25"
        :metalness="0.35"
      />
    </TresMesh>

    <!-- Left Wall (x = -9) -->
    <TresMesh
      :position="[-9, 2.6, 0]"
      receive-shadow
    >
      <TresBoxGeometry :args="[0.35, 5.2, 12.2]" />
      <TresMeshStandardMaterial
        :color="isMmsMode ? '#1e1123' : '#18203c'"
        :roughness="0.72"
      />
    </TresMesh>
    <TresMesh :position="[-8.8, 4.45, 0]">
      <TresBoxGeometry :args="[0.08, 0.14, 11.6]" />
      <TresMeshBasicMaterial :color="roomSecondaryAccent" />
    </TresMesh>

    <!-- Right Wall (x = +9) -->
    <TresMesh
      :position="[9, 2.6, 0]"
      receive-shadow
    >
      <TresBoxGeometry :args="[0.35, 5.2, 12.2]" />
      <TresMeshStandardMaterial
        :color="isMmsMode ? '#1e1123' : '#18203c'"
        :roughness="0.72"
      />
    </TresMesh>
    <TresMesh :position="[8.8, 4.45, 0]">
      <TresBoxGeometry :args="[0.08, 0.14, 11.6]" />
      <TresMeshBasicMaterial :color="roomSecondaryAccent" />
    </TresMesh>

    <!-- 4 Architectural Foyer Corner Pillars -->
    <TresMesh
      v-for="(pillar, pIdx) in [[-8.5, -5.5], [8.5, -5.5], [-8.5, 5.5], [8.5, 5.5]]"
      :key="`pillar-${pIdx}`"
      :position="[pillar[0]!, 2.6, pillar[1]!]"
      cast-shadow
    >
      <TresBoxGeometry :args="[0.72, 5.2, 0.72]" />
      <TresMeshStandardMaterial
        color="#0e1329"
        :roughness="0.5"
      />
    </TresMesh>

    <!-- Low Front Guard Curb (keeps view wide open while framing the rectangular room!) -->
    <TresMesh :position="[0, 0.12, 6]">
      <TresBoxGeometry :args="[18.4, 0.24, 0.32]" />
      <TresMeshStandardMaterial color="#0b0e1f" />
    </TresMesh>
    <TresMesh :position="[0, 0.26, 6]">
      <TresBoxGeometry :args="[17.8, 0.05, 0.12]" />
      <TresMeshBasicMaterial :color="roomAccentColor" />
    </TresMesh>
  </TresGroup>

  <!-- Live Wandering Player & AI Bot 3D Karts + Avatars + Winner Crown -->
  <TresGroup
    v-for="(p, idx) in players"
    :key="`lobby-kart-${p.id}`"
    :ref="(el: unknown) => setKartGroupRef(p.id, idx, el)"
  >
    <KartModel
      :car="getCarForPlayer(p)"
      :avatar="sanitizeAvatarSelection(p.avatar ?? DEFAULT_AVATAR)"
      :motion="getAgentMotion(p.id, idx)"
    />

    <!-- Spinning Golden 3D Winner Crown above the reigning champion! -->
    <TresGroup
      v-if="winnerPlayerId === p.id"
      :ref="(el: unknown) => setCrownGroupRef(p.id, idx, el)"
      :position="[0, 2.15, 0]"
    >
      <!-- Crown Base Ring -->
      <TresMesh :rotation="[Math.PI / 2, 0, 0]">
        <TresTorusGeometry :args="[0.28, 0.065, 10, 24]" />
        <TresMeshStandardMaterial
          color="#ffd60a"
          emissive="#f59e0b"
          :emissive-intensity="0.6"
          :metalness="0.65"
          :roughness="0.22"
        />
      </TresMesh>
      <!-- 4 Golden Crown Spires -->
      <TresMesh
        v-for="sIdx in 4"
        :key="`spire-${sIdx}`"
        :position="[Math.cos((sIdx * Math.PI) / 2) * 0.25, 0.18, Math.sin((sIdx * Math.PI) / 2) * 0.25]"
      >
        <TresConeGeometry :args="[0.09, 0.26, 4]" />
        <TresMeshStandardMaterial
          color="#ffe58f"
          emissive="#f59e0b"
          :emissive-intensity="0.55"
          :metalness="0.7"
          :roughness="0.2"
        />
      </TresMesh>
      <!-- Ruby Center Gem -->
      <TresMesh :position="[0, 0.14, 0.28]">
        <TresOctahedronGeometry :args="[0.075, 0]" />
        <TresMeshBasicMaterial color="#ff2e63" />
      </TresMesh>
    </TresGroup>
  </TresGroup>
</template>
