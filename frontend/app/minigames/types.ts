/**
 * Modular Minigame Architecture — Shared Types & Contracts.
 *
 * Every arena minigame runs through a pure, deterministic `IMinigameEngine`
 * that can execute identically:
 *  - authoritatively on the Nitro WebSocket server (`gameRooms.ts`),
 *  - locally in Solo + AI Bots or 2-4P Local Splitscreen,
 *  - headlessly in automated Node tests (`tests/minigames.test.mjs`).
 *
 * Player movement controllers (`IMinigamePlayerController`) are decoupled
 * from `useCarControls.ts` so tuning First-Person Security walking, Prop
 * Disguise hiding, or Sumo dashing NEVER alters normal Grand Prix racing.
 */
import type { AvatarSelection } from '~/types/avatar'
import type { ArenaMinigameModeId } from '~/types/gameModes'

export type Vec3 = [number, number, number]

export interface MinigameParticipant {
  id: string
  name: string
  kartId: string
  avatar: AvatarSelection
  isBot?: boolean
}

export interface MinigamePlayerPose {
  id: string
  x: number
  y: number
  z: number
  /** Forward unit direction on XZ plane (used for vision/grab cones & knockback). */
  forwardX: number
  forwardZ: number
  /** Horizontal speed in m/s (used for walk animation / spill impact detection). */
  speed: number
  /** True when the player just triggered a hard wall collision this tick. */
  wallImpact?: number
}

export interface MinigameRoomZone {
  id: string
  name: string
  center: Vec3
  radius: number
}

export interface MinigameSpawnContext {
  /** Named room anchors derived from the course's checkpoints / item / start layout. */
  rooms: MinigameRoomZone[]
  /** Open arena center for circular / Sumo modes. */
  arenaCenter: Vec3
  /** Arena playable radius (meters) before ring-out / fall-off. */
  arenaRadius: number
  /** Floor Y level of the main playable deck. */
  floorY: number
}

// ============================================================================
// PER-MODE STATE SNAPSHOTS (Serializable JSON for WS sync & HUD rendering)
// ============================================================================

export interface WorkdayDeskSlot {
  id: string
  roomName: string
  pos: Vec3
  radius: number
  /** Player currently sitting inside this PC workplace zone (null if open). */
  occupantId: string | null
  /** 0..1 claim progress while holding the seat. */
  claimProgress: number
}

export interface WorkdayState {
  kind: 'workday_begins'
  round: number
  phase: 'music' | 'scramble' | 'intermission' | 'finished'
  phaseRemainingMs: number
  desks: WorkdayDeskSlot[]
  aliveIds: string[]
  eliminatedOrder: string[]
  roundsSurvivedById: Record<string, number>
  bannerText: string | null
}

export type PropDisguiseId = 'office_chair' | 'shelf' | 'pc_monitor' | 'archive_box'

export interface PropDisguiseDefinition {
  id: PropDisguiseId
  name: string
  modelUrl: string | null
  /** Real-world full-scale factor matching the room furniture (NOT tiny kart scale!). */
  worldScale: number
  colliderRadius: number
}

export const PROP_DISGUISES: PropDisguiseDefinition[] = [
  {
    id: 'office_chair',
    name: 'Bürostuhl',
    modelUrl: '/models/office_chair.glb',
    worldScale: 1.42,
    colliderRadius: 0.56
  },
  {
    id: 'shelf',
    name: 'Aktenregal',
    modelUrl: '/models/car_shelf_COMP.glb',
    worldScale: 2.25,
    colliderRadius: 0.62
  },
  {
    id: 'pc_monitor',
    name: 'PC-Arbeitsplatz',
    modelUrl: null,
    worldScale: 1.0,
    colliderRadius: 0.52
  },
  {
    id: 'archive_box',
    name: 'Umzugskarton',
    modelUrl: null,
    worldScale: 1.0,
    colliderRadius: 0.52
  }
]

export interface SecuritySonarPing {
  id: string
  playerId: string
  pos: Vec3
  createdAtMs: number
}

export interface SecurityState {
  kind: 'achtung_security'
  phase: 'hide' | 'seek' | 'finished'
  phaseRemainingMs: number
  /** Player ID of the First-Person Security Guard (`security-dude.glb`). */
  guardId: string
  /** Disguise prop chosen by each hider. */
  disguiseByPlayerId: Record<string, PropDisguiseId>
  /** True while a hider has locked/frozen themselves to blend into the room. */
  lockedByPlayerId: Record<string, boolean>
  /** Hider IDs already caught by the Security Guard. */
  caughtIds: string[]
  /** Survival time in ms for each hider (used for ranking). */
  survivalMsByPlayerId: Record<string, number>
  /** Remaining guard grab animation / cooldown / miss-stun timers. */
  guardGrabAnimMs: number
  guardGrabCooldownMs: number
  guardStunMs: number
  /** Recent involuntary squeak / sonar pings from hidden props. */
  sonarPings: SecuritySonarPing[]
  winnerTeam: 'security' | 'props' | null
  bannerText: string | null
}

export interface HiwiState {
  kind: 'hiwi_delivery'
  remainingMs: number
  /** Current holder of the Apple Vision Pro (null if lying on pickup pedestal). */
  carrierId: string | null
  /** World position of the Apple Vision Pro pickup pedestal (when uncarried). */
  pickupPos: Vec3
  pickupRoomName: string
  /** Steal immunity timer in ms after pickup/steal. */
  stealCooldownMs: number
  /** Prof-Büro Sprechstunde state: open for 12s, then Im Meeting (closed) for 6s. */
  officeOpen: boolean
  officeRoomName: string
  officePos: Vec3
  officeRadius: number
  officeTimerMs: number
  /** Total score per player (+1.5 pts/sec holding + 25 jackpot on Sprechstunde delivery!). */
  scoresByPlayerId: Record<string, number>
  deliveriesByPlayerId: Record<string, number>
  /** Cumulative milliseconds each player held the Apple Vision Pro. */
  holdMsByPlayerId: Record<string, number>
  matchDurationMs: number
  bannerText: string | null
}

export interface EctsToken {
  id: string
  pos: Vec3
  value: 3 | 6
  /** True when dropped from a rammed player (short pickup grace for victim). */
  droppedById?: string | null
  graceMs?: number
}

export interface EctsState {
  kind: 'ects_jagd'
  remainingMs: number
  tokens: EctsToken[]
  /** Active 2× Bafög-Nachweis Hotspot room (cycles every 25s). */
  hotspotRoomId: string | null
  hotspotRoomName: string | null
  hotspotCenter: Vec3 | null
  hotspotRadius: number
  hotspotRemainingMs: number
  scoresByPlayerId: Record<string, number>
  bannerText: string | null
}

export interface SumoState {
  kind: 'le_sumo'
  round: number
  maxRounds: number
  phase: 'fighting' | 'intermission' | 'finished'
  remainingMs: number
  /** Shrinking neon Brandschutz-Sperrzone radius (meters). */
  ringCenter: Vec3
  ringRadius: number
  initialRingRadius: number
  minRingRadius: number
  aliveIds: string[]
  eliminatedOrder: string[]
  /** Last attacker who bumped each player (for KO credit!). */
  lastHitterByPlayerId: Record<string, string | null>
  /** Cooldown (ms) remaining per player before their next Rammbock Dash. */
  dashCooldownMsByPlayerId: Record<string, number>
  koCountByPlayerId: Record<string, number>
  roundWinsByPlayerId: Record<string, number>
  /** Number of rounds in which each player was the VERY FIRST eliminated (for SuMo Loser!). */
  firstOutCountByPlayerId: Record<string, number>
  bannerText: string | null
}

export type AnyMinigameState =
  | WorkdayState
  | SecurityState
  | HiwiState
  | EctsState
  | SumoState

// ============================================================================
// ACTIONS & ENGINE EVENTS
// ============================================================================

export type MinigamePlayerAction =
  | { type: 'security_grab', playerId: string }
  | { type: 'security_toggle_lock', playerId: string }
  | { type: 'security_cycle_prop', playerId: string }
  | { type: 'sumo_dash', playerId: string }
  | { type: 'ram_bump', attackerId: string, victimId: string, impulseX: number, impulseZ: number }

export interface MinigameImpulseEvent {
  targetId: string
  impulseX: number
  impulseY: number
  impulseZ: number
}

export interface MinigameFeedEvent {
  text: string
  badge: string
  icon: string
  accent: 'yellow' | 'cyan' | 'magenta' | 'violet' | 'green'
  actorId?: string
}

export interface MinigameTickOutput {
  state: AnyMinigameState
  impulses: MinigameImpulseEvent[]
  events: MinigameFeedEvent[]
  /** True once the match has definitively ended and final rankings can be built. */
  finished: boolean
}

export interface MinigameRankingEntry {
  playerId: string
  name: string
  position: number
  score: number
  scoreLabel: string
  kartId: string
  avatar: AvatarSelection
}

export interface IMinigameEngine {
  readonly modeId: ArenaMinigameModeId
  getState: () => AnyMinigameState
  applyAction: (action: MinigamePlayerAction, poses: MinigamePlayerPose[]) => MinigameTickOutput
  step: (dtSec: number, poses: MinigamePlayerPose[]) => MinigameTickOutput
  getRankings: () => MinigameRankingEntry[]
}
