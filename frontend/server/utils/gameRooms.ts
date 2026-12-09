import type { Peer, Message } from 'crossws'
import {
  DEFAULT_AVATAR,
  getSuitCombo,
  sanitizeAvatarSelection
} from '../../app/types/avatar'
import type { AvatarSelection } from '../../app/types/avatar'
import { computeMmsKlausurGrade, pointsForPosition } from '../../app/types/race'
import type {
  LobbyChatMessage,
  PlayerStatus,
  RaceInfo,
  RaceProgress,
  RaceResultEntry,
  RaceResults,
  RaceStatus,
  RoomPhase,
  RoomPlayerInfo,
  RoomSnapshot,
  SpectatorReactionPayload
} from '../../app/types/race'
import { createDefaultCourse } from '../../app/types/course'
import type { CourseData } from '../../app/types/course'
import {
  formatRaceEventMessage,
  getProjectorCaptions,
  sanitizeSpeedClass
} from '../../app/types/items'
import type { ItemId, RaceSpeedClass, TrackHazardEntry } from '../../app/types/items'
import {
  AI_BOT_PRESETS,
  KLAUSURAUFSICHT_EVENTS,
  getGameMode,
  getKlausuraufsichtEvent,
  sanitizeChaosRules,
  sanitizeGameMode
} from '../../app/types/gameModes'
import type {
  ChaosRuleId,
  GameModeId,
  KlausuraufsichtEventId,
  KlausuraufsichtPollState,
  MmsKlausurState
} from '../../app/types/gameModes'
import type {
  AnyMinigameState,
  MinigameImpulseEvent,
  MinigamePlayerAction
} from '../../app/minigames/types'
import { getStoredCourse } from './courseStorage'
import { recordRaceOnLeaderboard, readLeaderboard } from './leaderboardStorage'
import { isCookieHeaderUnlocked } from './authGate'

function getPeerCookieHeader(peer: Peer): string | null {
  const fromRequest = peer.request?.headers?.get?.('cookie')
  if (fromRequest) return fromRequest
  const nodeReq = (peer as unknown as {
    ctx?: { node?: { req?: { headers?: { cookie?: string } } } }
  }).ctx?.node?.req
  return nodeReq?.headers?.cookie ?? null
}

export interface CarTransformState {
  x: number
  y: number
  z: number
  qx: number
  qy: number
  qz: number
  qw: number
  vx: number
  vy: number
  vz: number
  angY: number
  steer?: number
  shieldActive?: boolean
  timestamp: number
}

export interface RoomPlayer {
  id: string
  ownerPeerId: string
  isBot?: boolean
  name: string
  color: string
  kartId: string
  avatar: AvatarSelection
  status: PlayerStatus
  state: CarTransformState
  joinedAt: number
  race: RaceProgress | null
}

interface ActiveRaceState {
  raceId: string
  courseId: string
  courseName: string
  laps: number
  speedClass: RaceSpeedClass
  mirrored: boolean
  gameMode: GameModeId
  chaosRules: ChaosRuleId[]
  status: RaceStatus
  startAtEpochMs: number | null
  participants: string[]
  finishOrder: string[]
  hazards: TrackHazardEntry[]
  endDeadlineEpochMs: number | null
  loadTimer: ReturnType<typeof setTimeout> | null
  endTimer: ReturnType<typeof setTimeout> | null
  mmsState: MmsKlausurState | null
  mmsTimer: ReturnType<typeof setInterval> | null
  minigameState: AnyMinigameState | null
  activePoll: KlausuraufsichtPollState | null
  pollScheduleTimer: ReturnType<typeof setTimeout> | null
  pollCloseTimer: ReturnType<typeof setTimeout> | null
}

export interface GameSession {
  id: string
  name: string
  hostId: string
  phase: RoomPhase
  setupOpen: boolean
  courseId: string
  speedClass: RaceSpeedClass
  mirrored: boolean
  gameMode: GameModeId
  chaosRules: ChaosRuleId[]
  botCount: number
  createdAt: number
  players: Map<string, RoomPlayer>
  chatMessages: LobbyChatMessage[]
  race: ActiveRaceState | null
  lastResults: RaceResults | null
}

export interface SessionSummary {
  id: string
  name: string
  hostId: string
  phase: RoomPhase
  setupOpen: boolean
  courseId: string
  speedClass: RaceSpeedClass
  mirrored: boolean
  createdAt: number
  playerCount: number
  players: Array<{
    id: string
    name: string
    color: string
    kartId: string
    avatar: AvatarSelection
    status: PlayerStatus
  }>
}

const DEFAULT_KART_ID = 'office-chair'
const DEFAULT_COURSE_ID = 'mario-circuit-prototype'
const COUNTDOWN_DURATION_MS = 3800
const LOAD_TIMEOUT_MS = 8000
const POST_FIRST_FINISH_MS = 30000

const SPAWN_POSITIONS: Array<[number, number, number]> = [
  [27, 1, 8],
  [33, 1, 10],
  [27, 1, 15],
  [33, 1, 17],
  [27, 1, 22],
  [33, 1, 24],
  [27, 1, 29],
  [33, 1, 31]
]

const sessions = new Map<string, GameSession>()
const connectedPeers = new Map<string, Peer>()
const peerSessionMap = new Map<string, string>()

function getSpawnPosition(playerIndex: number, course?: CourseData | null): {
  pos: [number, number, number]
  rot: [number, number, number, number]
} {
  if (course && Array.isArray(course.start_pos) && course.start_pos.length > 0) {
    const sorted = [...course.start_pos].sort((a, b) => a.gridIndex - b.gridIndex)
    const entry = sorted[playerIndex % sorted.length]!
    const row = Math.floor(playerIndex / sorted.length)
    const [x, y, z] = entry.transform.pos
    return {
      pos: [x, y + 0.5, z + row * 6],
      rot: [...entry.transform.rot]
    }
  }
  const preset = SPAWN_POSITIONS[playerIndex % SPAWN_POSITIONS.length] ?? [0, 1, 0]
  return {
    pos: preset,
    rot: [0, 0, 0, 1]
  }
}

function createInitialTransform(
  playerIndex: number,
  course?: CourseData | null
): CarTransformState {
  const { pos, rot } = getSpawnPosition(playerIndex, course)
  return {
    x: pos[0],
    y: pos[1],
    z: pos[2],
    qx: rot[0],
    qy: rot[1],
    qz: rot[2],
    qw: rot[3],
    vx: 0,
    vy: 0,
    vz: 0,
    angY: 0,
    steer: 0,
    timestamp: Date.now()
  }
}

function toPlayerInfo(p: RoomPlayer): RoomPlayerInfo {
  return {
    id: p.id,
    ownerPeerId: p.ownerPeerId,
    isBot: Boolean(p.isBot),
    name: p.name,
    color: p.color,
    kartId: p.kartId,
    avatar: p.avatar,
    status: p.status,
    joinedAt: p.joinedAt,
    race: p.race ? { ...p.race } : null
  }
}

function toRaceInfo(race: ActiveRaceState | null): RaceInfo | null {
  if (!race) return null
  const now = Date.now()
  return {
    raceId: race.raceId,
    courseId: race.courseId,
    courseName: race.courseName,
    laps: race.laps,
    speedClass: race.speedClass,
    mirrored: race.mirrored,
    gameMode: race.gameMode,
    chaosRules: [...race.chaosRules],
    status: race.status,
    startsInMs: race.startAtEpochMs !== null ? race.startAtEpochMs - now : null,
    participants: [...race.participants],
    finishOrder: [...race.finishOrder],
    endsInMs: race.endDeadlineEpochMs !== null ? Math.max(0, race.endDeadlineEpochMs - now) : null,
    mmsState: race.mmsState
      ? {
          ...race.mmsState,
          holdTimeByPlayerId: { ...race.mmsState.holdTimeByPlayerId }
        }
      : null,
    minigameState: race.minigameState ?? null,
    activePoll: race.activePoll
      ? {
          ...race.activePoll,
          remainingMs: Math.max(0, race.activePoll.closesAtEpochMs - now),
          options: race.activePoll.options.map(o => ({ ...o })),
          votesByPeerId: { ...race.activePoll.votesByPeerId }
        }
      : null
  }
}

export function buildRoomSnapshot(session: GameSession): RoomSnapshot {
  return {
    id: session.id,
    name: session.name,
    hostId: session.hostId,
    phase: session.phase,
    setupOpen: Boolean(session.setupOpen),
    selectedCourseId: session.courseId,
    speedClass: session.speedClass,
    mirrored: session.mirrored,
    gameMode: session.gameMode,
    chaosRules: [...session.chaosRules],
    botCount: session.botCount,
    players: Array.from(session.players.values()).map(toPlayerInfo),
    race: toRaceInfo(session.race),
    lastResults: session.lastResults
  }
}

export function getSessionsSummary(): SessionSummary[] {
  const list: SessionSummary[] = []
  for (const session of sessions.values()) {
    list.push({
      id: session.id,
      name: session.name,
      hostId: session.hostId,
      phase: session.phase,
      setupOpen: Boolean(session.setupOpen),
      courseId: session.courseId,
      speedClass: session.speedClass,
      mirrored: session.mirrored,
      createdAt: session.createdAt,
      playerCount: session.players.size,
      players: Array.from(session.players.values()).map(p => ({
        id: p.id,
        name: p.name,
        color: p.color,
        kartId: p.kartId,
        avatar: p.avatar,
        status: p.status
      }))
    })
  }
  return list.sort((a, b) => b.createdAt - a.createdAt)
}

function sendJson(peer: Peer, data: unknown) {
  try {
    peer.send(JSON.stringify(data))
  } catch {
    // Ignore send errors on closing sockets
  }
}

function broadcastToAll(data: unknown) {
  const raw = JSON.stringify(data)
  for (const peer of connectedPeers.values()) {
    try {
      peer.send(raw)
    } catch {
      // Ignore send errors
    }
  }
}

function getPeerForPlayer(session: GameSession, playerId: string): Peer | undefined {
  const player = session.players.get(playerId)
  if (!player) return undefined
  return connectedPeers.get(player.ownerPeerId)
}

function resolveOwnedPlayer(
  peerId: string,
  session: GameSession,
  requestedPlayerId?: unknown
): RoomPlayer | undefined {
  if (typeof requestedPlayerId === 'string' && requestedPlayerId) {
    const candidate = session.players.get(requestedPlayerId)
    if (candidate && candidate.ownerPeerId === peerId) {
      return candidate
    }
  }
  return session.players.get(peerId)
}

function pushChatMessage(session: GameSession, msg: LobbyChatMessage) {
  session.chatMessages.push(msg)
  if (session.chatMessages.length > 60) {
    session.chatMessages.splice(0, session.chatMessages.length - 60)
  }
  broadcastToSession(session.id, {
    type: 'chat_message',
    message: msg
  })
}

function broadcastToSession(sessionId: string, data: unknown, excludePeerId?: string) {
  const session = sessions.get(sessionId)
  if (!session) return

  const raw = JSON.stringify(data)
  const sentPeers = new Set<string>()
  for (const player of session.players.values()) {
    const ownerId = player.ownerPeerId
    if (ownerId === excludePeerId || sentPeers.has(ownerId)) continue
    sentPeers.add(ownerId)
    const peer = connectedPeers.get(ownerId)
    if (peer) {
      try {
        peer.send(raw)
      } catch {
        // Ignore send errors
      }
    }
  }
}

function broadcastRoomState(session: GameSession) {
  broadcastToSession(session.id, {
    type: 'room_state',
    room: buildRoomSnapshot(session)
  })
}

function syncBotsForSession(session: GameSession) {
  const desired = Math.max(0, Math.min(5, Math.floor(session.botCount || 0)))
  session.botCount = desired

  const existingBots = Array.from(session.players.values()).filter(p => p.isBot)
  // Remove excess bots
  while (existingBots.length > desired) {
    const popped = existingBots.pop()
    if (popped) {
      session.players.delete(popped.id)
    }
  }

  // Re-ensure remaining bots belong to current host
  for (const bot of existingBots) {
    bot.ownerPeerId = session.hostId
  }

  // Add missing bots with unused Campus Duisburg personas first
  const usedNames = new Set(Array.from(session.players.values()).map(p => p.name))
  let presetCursor = 0
  while (existingBots.length < desired) {
    let preset = AI_BOT_PRESETS.find(p => !usedNames.has(p.name))
    if (!preset) {
      preset = AI_BOT_PRESETS[presetCursor % AI_BOT_PRESETS.length]!
      presetCursor += 1
    }
    let name = preset.name
    if (usedNames.has(name)) {
      name = `${preset.name} #${existingBots.length + 1}`
    }
    usedNames.add(name)
    const avatar = sanitizeAvatarSelection({
      faceId: preset.faceId,
      suitComboId: preset.suitComboId
    })
    const botId = `bot:${session.id.slice(-4)}:${existingBots.length + 1}:${Math.random().toString(36).slice(2, 5)}`
    const botPlayer: RoomPlayer = {
      id: botId,
      ownerPeerId: session.hostId,
      isBot: true,
      name,
      color: getSuitCombo(avatar.suitComboId).suit1,
      kartId: preset.kartId,
      avatar,
      status: 'lobby',
      state: createInitialTransform(session.players.size),
      joinedAt: Date.now(),
      race: null
    }
    session.players.set(botId, botPlayer)
    existingBots.push(botPlayer)
  }
}

function getRankedActiveRacers(session: GameSession): RoomPlayer[] {
  const active = Array.from(session.players.values()).filter(
    p => p.status === 'racing' && !p.race?.finished
  )
  if (session.race?.gameMode === 'mms_klausur' && session.race.mmsState) {
    const holds = session.race.mmsState.holdTimeByPlayerId
    return active.sort((a, b) => (holds[a.id] ?? 0) - (holds[b.id] ?? 0))
  }
  return active.sort((a, b) => {
    const lapDiff = (b.race?.lap ?? 1) - (a.race?.lap ?? 1)
    if (lapDiff !== 0) return lapDiff
    return (b.race?.checkpoint ?? 0) - (a.race?.checkpoint ?? 0)
  })
}

const POLL_DURATION_MS = 15_000
const POLL_COOLDOWN_MS = 24_000

function hasSpectators(session: GameSession): boolean {
  for (const p of session.players.values()) {
    if (p.status === 'waiting') return true
  }
  return false
}

function scheduleNextKlausuraufsichtPoll(session: GameSession, delayMs = POLL_COOLDOWN_MS) {
  const race = session.race
  if (!race || session.phase !== 'racing') return
  if (race.activePoll || race.pollScheduleTimer) return
  if (!hasSpectators(session)) return

  race.pollScheduleTimer = setTimeout(() => {
    if (!session.race || session.race !== race) return
    race.pollScheduleTimer = null
    if (!hasSpectators(session) || race.status !== 'running') return
    openKlausuraufsichtPoll(session)
  }, delayMs)
}

function openKlausuraufsichtPoll(session: GameSession) {
  const race = session.race
  if (!race || session.phase !== 'racing' || race.activePoll) return

  // Pick 3 distinct random events from the modular Klausuraufsicht registry
  const pool = [...KLAUSURAUFSICHT_EVENTS]
  const picked: KlausuraufsichtEventId[] = []
  while (picked.length < 3 && pool.length > 0) {
    const idx = Math.floor(Math.random() * pool.length)
    const item = pool.splice(idx, 1)[0]!
    picked.push(item.id)
  }

  const closesAt = Date.now() + POLL_DURATION_MS
  race.activePoll = {
    pollId: `poll-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    options: picked.map(eventId => ({ eventId, votes: 0 })),
    closesAtEpochMs: closesAt,
    remainingMs: POLL_DURATION_MS,
    votesByPeerId: {}
  }

  race.pollCloseTimer = setTimeout(() => {
    if (!session.race || session.race !== race) return
    race.pollCloseTimer = null
    executeKlausuraufsichtPoll(session)
  }, POLL_DURATION_MS)

  broadcastRoomState(session)
}

function executeKlausuraufsichtPoll(session: GameSession) {
  const race = session.race
  if (!race || !race.activePoll) return
  const poll = race.activePoll
  race.activePoll = null

  // Pick winning option (break ties randomly; if 0 votes, still execute a random option if spectators exist)
  let maxVotes = -1
  let winners: KlausuraufsichtEventId[] = []
  for (const opt of poll.options) {
    if (opt.votes > maxVotes) {
      maxVotes = opt.votes
      winners = [opt.eventId]
    } else if (opt.votes === maxVotes) {
      winners.push(opt.eventId)
    }
  }
  const winningId = winners[Math.floor(Math.random() * winners.length)] ?? poll.options[0]?.eventId
  const def = winningId ? getKlausuraufsichtEvent(winningId) : null

  if (def && maxVotes > 0) {
    const ranked = getRankedActiveRacers(session)
    const leader = ranked[0] ?? null
    const last = ranked[ranked.length - 1] ?? null
    const announcement = def.announcement
      .replace(/\{leader\}/g, leader?.name || 'Platz 1')
      .replace(/\{last\}/g, last?.name || 'Letzter Platz')

    if (def.id === 'fanta_rain') {
      const anchors = ranked.slice(0, 2)
      for (let i = 0; i < 4; i++) {
        const anchor = anchors[i % Math.max(1, anchors.length)]
        if (!anchor) continue
        const spreadAngle = (i - 1.5) * 0.55
        const dist = 5.5 + (i % 2) * 3.0
        const hx = anchor.state.x + Math.sin(spreadAngle) * 2.2 + (anchor.state.vx ? Math.sign(anchor.state.vx) * dist * 0.35 : 0)
        const hz = anchor.state.z + Math.cos(spreadAngle) * 2.2 + (anchor.state.vz ? Math.sign(anchor.state.vz) * dist * 0.35 : -dist * 0.35)
        const hazard: TrackHazardEntry = {
          id: `fanta-rain-${Date.now().toString(36)}-${i}`,
          kind: 'fanta_bottle',
          ownerId: '__klausuraufsicht__',
          ownerName: 'Klausuraufsicht',
          pos: [hx, anchor.state.y + 0.15, hz],
          rotY: Math.random() * Math.PI * 2,
          createdAtMs: Date.now()
        }
        race.hazards.push(hazard)
        if (race.hazards.length > 18) race.hazards.shift()
        broadcastToSession(session.id, { type: 'hazard_spawned', hazard })
      }
    } else if (def.id === 'feueralarm_le') {
      broadcastToSession(session.id, {
        type: 'item_effect',
        kind: 'overhead_projector',
        attackerId: '__klausuraufsicht__',
        attackerName: 'Klausuraufsicht',
        caption: 'FEUERALARM IN GEBÄUDE LE! ALLE ZUM SAMMELPLATZ!',
        durationSec: 2.8
      })
    } else if (def.id === 'eduroam_ausfall') {
      const topTargets = ranked.slice(0, 2)
      for (const target of topTargets) {
        const targetPeer = getPeerForPlayer(session, target.id)
        if (targetPeer) {
          sendJson(targetPeer, {
            type: 'item_effect',
            kind: 'eduroam_lag',
            attackerId: '__klausuraufsicht__',
            attackerName: 'Klausuraufsicht',
            targetId: target.id,
            durationSec: 2.6
          })
        }
      }
    }

    // Broadcast modular Klausuraufsicht trigger for client-handled events (randomize_items, taeuschungsversuch, nachschreibetermin, etc.)
    broadcastToSession(session.id, {
      type: 'klausuraufsicht_event',
      event: {
        pollId: poll.pollId,
        eventId: def.id,
        leaderId: leader?.id ?? null,
        leaderName: leader?.name ?? null,
        lastId: last?.id ?? null,
        lastName: last?.name ?? null,
        targetIds: ranked.slice(0, 2).map(r => r.id),
        announcement,
        durationSec: def.id === 'taeuschungsversuch' ? 3.0 : 4.5
      }
    })

    broadcastToSession(session.id, {
      type: 'race_event',
      event: {
        id: `ka-${Date.now().toString(36)}`,
        text: announcement,
        badge: 'AUFSICHT',
        icon: def.icon,
        accent: 'magenta',
        createdAt: Date.now()
      }
    })
  }

  broadcastRoomState(session)
  scheduleNextKlausuraufsichtPoll(session, POLL_COOLDOWN_MS)
}

function startMmsKlausurLoop(session: GameSession) {
  const race = session.race
  if (!race || race.gameMode !== 'mms_klausur') return
  const modeDef = getGameMode('mms_klausur')
  const totalMs = (modeDef.durationSec ?? 90) * 1000
  const FUSE_MS = 25_000

  const participants = race.participants.filter(id => session.players.has(id))
  const holdTimeByPlayerId: Record<string, number> = {}
  for (const pid of participants) holdTimeByPlayerId[pid] = 0

  const initialHolder = participants[Math.floor(Math.random() * participants.length)] ?? null
  race.mmsState = {
    holderId: initialHolder,
    remainingMs: totalMs,
    fuseRemainingMs: FUSE_MS,
    holdTimeByPlayerId,
    lastPassAtEpochMs: Date.now()
  }

  const holderPlayer = initialHolder ? session.players.get(initialHolder) : null
  if (holderPlayer) {
    broadcastToSession(session.id, {
      type: 'race_event',
      event: {
        id: `mms-start-${Date.now().toString(36)}`,
        text: `MMS-KLAUSUR GESTARTET! ${holderPlayer.name} hat den Drittversuch — RENN WEG!!`,
        badge: 'MMS-KLAUSUR',
        icon: 'i-lucide-flame',
        accent: 'magenta',
        faceId: holderPlayer.avatar.faceId,
        createdAt: Date.now()
      }
    })
  }

  broadcastRoomState(session)

  const TICK_MS = 500
  race.mmsTimer = setInterval(() => {
    if (!session.race || session.race !== race || !race.mmsState) return
    const now = Date.now()
    if (race.startAtEpochMs && now < race.startAtEpochMs) return

    const st = race.mmsState
    st.remainingMs = Math.max(0, st.remainingMs - TICK_MS)
    st.fuseRemainingMs = Math.max(0, st.fuseRemainingMs - TICK_MS)

    const activeIds = race.participants.filter(id => session.players.has(id))
    if (!st.holderId || !session.players.has(st.holderId)) {
      st.holderId = activeIds[Math.floor(Math.random() * activeIds.length)] ?? null
    }

    if (st.holderId) {
      st.holdTimeByPlayerId[st.holderId] = (st.holdTimeByPlayerId[st.holderId] ?? 0) + TICK_MS
    }

    // Fuse explosion penalty (+8s hold penalty & jump to a fresh carrier!)
    if (st.fuseRemainingMs <= 0 && st.holderId) {
      const victim = session.players.get(st.holderId)
      st.holdTimeByPlayerId[st.holderId] = (st.holdTimeByPlayerId[st.holderId] ?? 0) + 8000
      st.fuseRemainingMs = FUSE_MS
      const others = activeIds.filter(id => id !== st.holderId)
      if (others.length > 0) {
        st.holderId = others[Math.floor(Math.random() * others.length)]!
      }
      st.lastPassAtEpochMs = now
      if (victim) {
        broadcastToSession(session.id, {
          type: 'race_event',
          event: {
            id: `mms-boom-${now.toString(36)}`,
            text: formatRaceEventMessage('mmsExplode', { actor: victim.name }),
            badge: 'DRITTVERSUCH!',
            icon: 'i-lucide-flame',
            accent: 'magenta',
            faceId: victim.avatar.faceId,
            createdAt: now
          }
        })
      }
    }

    if (st.remainingMs <= 0) {
      void finalizeRace(session)
      return
    }

    // Send lightweight MMS timer update instead of full room_state snapshot every 500ms
    broadcastToSession(session.id, {
      type: 'mms_state',
      mmsState: {
        ...st,
        holdTimeByPlayerId: { ...st.holdTimeByPlayerId }
      }
    })
  }, TICK_MS)
}

function clearRaceTimers(race: ActiveRaceState | null) {
  if (!race) return
  if (race.loadTimer) {
    clearTimeout(race.loadTimer)
    race.loadTimer = null
  }
  if (race.endTimer) {
    clearTimeout(race.endTimer)
    race.endTimer = null
  }
  if (race.mmsTimer) {
    clearInterval(race.mmsTimer)
    race.mmsTimer = null
  }
  if (race.pollScheduleTimer) {
    clearTimeout(race.pollScheduleTimer)
    race.pollScheduleTimer = null
  }
  if (race.pollCloseTimer) {
    clearTimeout(race.pollCloseTimer)
    race.pollCloseTimer = null
  }
}

function beginRaceCountdown(session: GameSession) {
  const race = session.race
  if (!race || race.status === 'running') return
  if (race.loadTimer) {
    clearTimeout(race.loadTimer)
    race.loadTimer = null
  }

  race.status = 'running'
  race.startAtEpochMs = Date.now() + COUNTDOWN_DURATION_MS

  if (race.gameMode === 'mms_klausur') {
    startMmsKlausurLoop(session)
  }

  // Schedule first Klausuraufsicht spectator poll ~12s into the race if any spectators are watching
  scheduleNextKlausuraufsichtPoll(session, 12_000)

  broadcastToSession(session.id, {
    type: 'race_countdown',
    raceId: race.raceId,
    startsInMs: COUNTDOWN_DURATION_MS,
    room: buildRoomSnapshot(session)
  })
}

async function finalizeRace(session: GameSession) {
  const race = session.race
  if (!race) return
  clearRaceTimers(race)

  const entries: RaceResultEntry[] = []
  const handled = new Set<string>()

  if (race.gameMode === 'mms_klausur' && race.mmsState) {
    // MMS-Klausur ranking: LOWEST exam-bomb hold time wins! Graded with German Uni notes (no GP race points/times).
    const holds = race.mmsState.holdTimeByPlayerId
    const mmsSorted = race.participants
      .map(pid => session.players.get(pid))
      .filter((p): p is RoomPlayer => Boolean(p))
      .sort((a, b) => (holds[a.id] ?? 0) - (holds[b.id] ?? 0))

    for (const p of mmsSorted) {
      const position = entries.length + 1
      const holdMs = Math.round(holds[p.id] ?? 0)
      entries.push({
        playerId: p.id,
        name: p.name,
        position,
        finished: true,
        timeMs: null,
        bestLapMs: null,
        points: 0,
        mmsHoldMs: holdMs,
        grade: computeMmsKlausurGrade(holdMs, position, mmsSorted.length),
        kartId: p.kartId,
        avatar: p.avatar
      })
    }
  } else {
    // 1. Players who crossed the finish line in order
    for (const pid of race.finishOrder) {
      const p = session.players.get(pid)
      if (!p) continue
      handled.add(pid)
      const position = entries.length + 1
      entries.push({
        playerId: p.id,
        name: p.name,
        position,
        finished: true,
        timeMs: p.race?.finishTimeMs ?? null,
        bestLapMs: p.race?.bestLapMs ?? null,
        points: pointsForPosition(position),
        kartId: p.kartId,
        avatar: p.avatar
      })
    }

    // 2. Remaining race participants who did not finish (sorted by lap + checkpoint progress)
    const remaining = race.participants
      .filter(pid => !handled.has(pid))
      .map(pid => session.players.get(pid))
      .filter((p): p is RoomPlayer => Boolean(p))
      .sort((a, b) => {
        const lapDiff = (b.race?.lap ?? 1) - (a.race?.lap ?? 1)
        if (lapDiff !== 0) return lapDiff
        return (b.race?.checkpoint ?? 0) - (a.race?.checkpoint ?? 0)
      })

    for (const p of remaining) {
      const position = entries.length + 1
      entries.push({
        playerId: p.id,
        name: p.name,
        position,
        finished: false,
        timeMs: null,
        bestLapMs: p.race?.bestLapMs ?? null,
        points: Math.max(1, Math.floor(pointsForPosition(position) * 0.5)),
        kartId: p.kartId,
        avatar: p.avatar
      })
    }
  }

  const results: RaceResults = {
    raceId: race.raceId,
    courseId: race.courseId,
    courseName: race.courseName,
    laps: race.laps,
    gameMode: race.gameMode,
    finishedAt: Date.now(),
    entries
  }

  session.lastResults = results
  session.phase = 'lobby'
  session.setupOpen = false
  session.race = null

  // All players (including those who joined mid-race and were waiting) return to lobby for next round
  for (const p of session.players.values()) {
    p.status = 'lobby'
    p.race = null
  }

  // Only record Grand Prix lap races on the racing leaderboard (never pollute GP rankings with minigames!)
  let leaderboard = null
  if (race.gameMode === 'grand_prix') {
    try {
      leaderboard = await recordRaceOnLeaderboard(results)
    } catch (err) {
      console.error('Failed to record race on leaderboard:', err)
    }
  }

  broadcastToSession(session.id, {
    type: 'race_finished',
    results,
    room: buildRoomSnapshot(session),
    leaderboard
  })

  if (leaderboard) {
    broadcastToAll({
      type: 'leaderboard_updated',
      leaderboard
    })
  }

  broadcastToAll({
    type: 'sessions_list',
    sessions: getSessionsSummary()
  })
}

function checkAllLoaded(session: GameSession) {
  const race = session.race
  if (!race || race.status !== 'loading') return

  const activeParticipants = race.participants
    .map(id => session.players.get(id))
    .filter((p): p is RoomPlayer => Boolean(p))

  if (activeParticipants.length === 0) return
  if (activeParticipants.every(p => p.race?.loaded)) {
    beginRaceCountdown(session)
  }
}

function checkRaceCompletion(session: GameSession) {
  const race = session.race
  if (!race) return

  const activeParticipants = race.participants.filter(id => session.players.has(id))
  if (activeParticipants.length === 0) {
    void finalizeRace(session)
    return
  }

  const allFinished = activeParticipants.every((id) => {
    const p = session.players.get(id)
    return Boolean(p?.race?.finished)
  })

  if (allFinished) {
    void finalizeRace(session)
  }
}

function removePeerFromCurrentSession(peerId: string): boolean {
  const sessionId = peerSessionMap.get(peerId)
  if (!sessionId) return false

  peerSessionMap.delete(peerId)
  const session = sessions.get(sessionId)
  if (!session) return false

  const removedIds: string[] = []
  for (const [pid, p] of session.players.entries()) {
    if (!p.isBot && (p.ownerPeerId === peerId || pid === peerId)) {
      removedIds.push(pid)
    }
  }
  for (const pid of removedIds) {
    session.players.delete(pid)
  }

  const remainingHumans = Array.from(session.players.values()).filter(p => !p.isBot)
  if (remainingHumans.length === 0) {
    clearRaceTimers(session.race)
    sessions.delete(sessionId)
    return true
  }

  if (session.race) {
    const removedSet = new Set(removedIds)
    session.race.participants = session.race.participants.filter(id => !removedSet.has(id))
  }

  // Reassign host & any AI bots to the next remaining human peer if the host left
  if (session.hostId === peerId) {
    const nextHost = remainingHumans[0]!
    session.hostId = nextHost.ownerPeerId
    for (const p of session.players.values()) {
      if (p.isBot) {
        p.ownerPeerId = session.hostId
      }
    }
    if (session.phase === 'lobby' && session.setupOpen) {
      session.setupOpen = false
      for (const p of session.players.values()) {
        if (p.status === 'waiting') {
          p.status = 'lobby'
        }
      }
    }
  }

  for (const removedId of removedIds) {
    broadcastToSession(sessionId, {
      type: 'player_left',
      id: removedId,
      hostId: session.hostId,
      room: buildRoomSnapshot(session)
    })
  }

  if (session.phase === 'racing') {
    checkAllLoaded(session)
    checkRaceCompletion(session)
  }

  return true
}

function joinPeerToSession(
  peer: Peer,
  session: GameSession,
  opts: {
    playerName?: string
    color?: string
    kartId?: string
    avatar?: unknown
  }
) {
  removePeerFromCurrentSession(peer.id)

  const playerIndex = session.players.size
  const avatar = sanitizeAvatarSelection(opts.avatar ?? DEFAULT_AVATAR)
  const suitCombo = getSuitCombo(avatar.suitComboId)
  const assignedColor = opts.color || suitCombo.suit1 || '#e63946'
  const assignedName = opts.playerName?.trim() || `Racer-${peer.id.slice(0, 4)}`
  const assignedKart = opts.kartId?.trim() || DEFAULT_KART_ID

  // If a race is currently running OR the host already locked the squad to Setup Round,
  // late-joining players enter as Watchers (`waiting`) for this round!
  const isRaceRunning = session.phase === 'racing'
  const isSetupLocked = session.phase === 'lobby' && session.setupOpen
  const status: PlayerStatus = isRaceRunning || isSetupLocked ? 'waiting' : 'lobby'

  const roomPlayer: RoomPlayer = {
    id: peer.id,
    ownerPeerId: peer.id,
    name: assignedName,
    color: assignedColor,
    kartId: assignedKart,
    avatar,
    status,
    state: createInitialTransform(playerIndex),
    joinedAt: Date.now(),
    race: null
  }

  session.players.set(peer.id, roomPlayer)
  peerSessionMap.set(peer.id, session.id)

  const roomSnapshot = buildRoomSnapshot(session)

  sendJson(peer, {
    type: 'joined_session',
    sessionId: session.id,
    sessionName: session.name,
    courseId: session.courseId,
    hostId: session.hostId,
    phase: session.phase,
    playerId: peer.id,
    player: roomPlayer,
    players: Array.from(session.players.values()),
    chatMessages: session.chatMessages,
    hazards: session.race?.hazards ?? [],
    room: roomSnapshot
  })

  broadcastToSession(
    session.id,
    {
      type: 'player_joined',
      id: peer.id,
      player: roomPlayer,
      room: roomSnapshot
    },
    peer.id
  )

  broadcastToAll({
    type: 'sessions_list',
    sessions: getSessionsSummary()
  })

  // If a spectator joined an active race, schedule an interactive Klausuraufsicht poll soon!
  if (isRaceRunning && session.race?.status === 'running') {
    scheduleNextKlausuraufsichtPoll(session, 3500)
  }
}

async function startSessionRace(session: GameSession, overrideCourseId?: string) {
  if (session.phase === 'racing') return

  if (overrideCourseId && overrideCourseId.trim()) {
    session.courseId = overrideCourseId.trim()
  }

  const course = (await getStoredCourse(session.courseId)) ?? createDefaultCourse()
  const laps = Math.max(1, Number(course.meta?.laps) || 3)
  const courseName = course.meta?.name || session.courseId

  session.setupOpen = false
  const participants: string[] = []
  let gridIndex = 0

  for (const player of session.players.values()) {
    // Players who joined after the host started Setup Round stay Watchers (`waiting`) for this round!
    if (player.status === 'waiting') {
      player.race = null
      continue
    }
    player.status = 'racing'
    player.state = createInitialTransform(gridIndex, course)
    player.race = {
      gridIndex,
      lap: 1,
      checkpoint: 0,
      finished: false,
      finishTimeMs: null,
      bestLapMs: null,
      loaded: false
    }
    participants.push(player.id)
    gridIndex += 1
  }

  const raceId = `race-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const raceState: ActiveRaceState = {
    raceId,
    courseId: session.courseId,
    courseName,
    laps,
    speedClass: session.speedClass,
    mirrored: session.mirrored,
    gameMode: session.gameMode,
    chaosRules: [...session.chaosRules],
    status: 'loading',
    startAtEpochMs: null,
    participants,
    finishOrder: [],
    hazards: [],
    endDeadlineEpochMs: null,
    loadTimer: setTimeout(() => {
      beginRaceCountdown(session)
    }, LOAD_TIMEOUT_MS),
    endTimer: null,
    mmsState: null,
    mmsTimer: null,
    minigameState: null,
    activePoll: null,
    pollScheduleTimer: null,
    pollCloseTimer: null
  }

  session.phase = 'racing'
  session.race = raceState

  const snapshot = buildRoomSnapshot(session)
  broadcastToSession(session.id, {
    type: 'race_started',
    room: snapshot,
    players: Array.from(session.players.values())
  })

  broadcastToAll({
    type: 'sessions_list',
    sessions: getSessionsSummary()
  })
}

export const gameWebSocketHooks = {
  async open(peer: Peer) {
    if (!isCookieHeaderUnlocked(getPeerCookieHeader(peer))) {
      sendJson(peer, { type: 'session_error', message: 'Vault locked.' })
      peer.close(4001, 'Vault locked')
      return
    }
    connectedPeers.set(peer.id, peer)

    const leaderboard = await readLeaderboard().catch(() => null)
    sendJson(peer, {
      type: 'welcome',
      id: peer.id,
      sessions: getSessionsSummary(),
      leaderboard
    })
  },

  async message(peer: Peer, message: Message) {
    if (!connectedPeers.has(peer.id)) return
    let data: { type?: string, payload?: Record<string, unknown> }
    try {
      data = message.json() as { type?: string, payload?: Record<string, unknown> }
    } catch {
      return
    }

    if (!data?.type) return

    if (data.type === 'list_sessions') {
      sendJson(peer, {
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'create_session') {
      const rawName = typeof data.payload?.sessionName === 'string' ? data.payload.sessionName.trim() : ''
      const courseId = typeof data.payload?.courseId === 'string' && data.payload.courseId.trim()
        ? data.payload.courseId.trim()
        : DEFAULT_COURSE_ID
      const playerName = typeof data.payload?.playerName === 'string' ? data.payload.playerName : undefined
      const color = typeof data.payload?.color === 'string' ? data.payload.color : undefined
      const kartId = typeof data.payload?.kartId === 'string' ? data.payload.kartId : undefined
      const avatar = data.payload?.avatar

      const sessionId = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const speedClass = sanitizeSpeedClass(data.payload?.speedClass)
      const mirrored = Boolean(data.payload?.mirrored)
      const gameMode = sanitizeGameMode(data.payload?.gameMode)
      const chaosRules = sanitizeChaosRules(data.payload?.chaosRules)
      const session: GameSession = {
        id: sessionId,
        name: rawName || `Party Room #${sessions.size + 1}`,
        hostId: peer.id,
        phase: 'lobby',
        setupOpen: false,
        courseId,
        speedClass,
        mirrored,
        gameMode,
        chaosRules,
        botCount: 0,
        createdAt: Date.now(),
        players: new Map(),
        chatMessages: [],
        race: null,
        lastResults: null
      }

      sessions.set(sessionId, session)
      joinPeerToSession(peer, session, { playerName, color, kartId, avatar })
      return
    }

    if (data.type === 'join_session') {
      const sessionId = typeof data.payload?.sessionId === 'string' ? data.payload.sessionId : ''
      const playerName = typeof data.payload?.playerName === 'string' ? data.payload.playerName : undefined
      const color = typeof data.payload?.color === 'string' ? data.payload.color : undefined
      const kartId = typeof data.payload?.kartId === 'string' ? data.payload.kartId : undefined
      const avatar = data.payload?.avatar

      const session = sessions.get(sessionId)
      if (!session) {
        sendJson(peer, {
          type: 'session_error',
          message: 'Session no longer exists.'
        })
        sendJson(peer, {
          type: 'sessions_list',
          sessions: getSessionsSummary()
        })
        return
      }

      joinPeerToSession(peer, session, { playerName, color, kartId, avatar })
      return
    }

    if (data.type === 'leave_session') {
      if (removePeerFromCurrentSession(peer.id)) {
        broadcastToAll({
          type: 'sessions_list',
          sessions: getSessionsSummary()
        })
      }
      return
    }

    const sessionId = peerSessionMap.get(peer.id)
    if (!sessionId) return
    const session = sessions.get(sessionId)
    const primaryPlayer = session?.players.get(peer.id)
    if (!session || !primaryPlayer) return

    // Resolve which player on this computer triggered the message (primary or local splitscreen guest)
    const player = resolveOwnedPlayer(peer.id, session, data.payload?.playerId) ?? primaryPlayer

    if (data.type === 'send_chat' && data.payload) {
      const rawText = typeof data.payload.text === 'string' ? data.payload.text.trim() : ''
      if (!rawText) return
      const text = rawText.slice(0, 240)
      pushChatMessage(session, {
        id: `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: primaryPlayer.id,
        senderName: primaryPlayer.name,
        faceId: primaryPlayer.avatar.faceId,
        color: primaryPlayer.color,
        text,
        timestamp: Date.now()
      })
      return
    }

    if (data.type === 'lobby_taunt') {
      if (session.phase !== 'lobby') return
      const rawSound = data.payload?.soundEvent
      const soundEvent: 'select' | 'boost' | 'win' = rawSound === 'boost' || rawSound === 'win'
        ? rawSound
        : 'select'
      broadcastToSession(session.id, {
        type: 'lobby_taunt',
        taunt: {
          id: `taunt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          senderId: player.id,
          senderName: player.name,
          faceId: player.avatar.faceId,
          soundEvent,
          timestamp: Date.now()
        }
      })
      return
    }

    if (data.type === 'spectator_reaction' && data.payload) {
      if (session.phase !== 'racing') return
      const emoji = typeof data.payload.emoji === 'string' ? data.payload.emoji.slice(0, 8) : '🔥'
      const label = typeof data.payload.label === 'string' ? data.payload.label.slice(0, 24) : 'HYPE!'
      const targetName = typeof data.payload.targetName === 'string'
        ? data.payload.targetName.trim().slice(0, 28)
        : undefined

      const reaction: SpectatorReactionPayload = {
        id: `react-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: primaryPlayer.id,
        senderName: primaryPlayer.name,
        faceId: primaryPlayer.avatar.faceId,
        emoji,
        label,
        targetName,
        timestamp: Date.now()
      }

      broadcastToSession(session.id, {
        type: 'spectator_reaction',
        reaction
      })

      broadcastToSession(session.id, {
        type: 'race_event',
        event: {
          id: reaction.id,
          text: targetName
            ? `${emoji} ${primaryPlayer.name}: „${label}“ für ${targetName}!`
            : `${emoji} ${primaryPlayer.name} (Live-Zuschauer): ${label}`,
          badge: 'LIVE CROWD',
          icon: 'i-lucide-megaphone',
          accent: 'cyan',
          faceId: primaryPlayer.avatar.faceId,
          createdAt: Date.now()
        }
      })
      return
    }

    if (data.type === 'add_local_guest' && data.payload) {
      if (session.phase !== 'lobby') return
      const ownedCount = Array.from(session.players.values()).filter(p => p.ownerPeerId === peer.id).length
      if (ownedCount >= 4) return

      const guestId = `${peer.id}:g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`
      const avatar = sanitizeAvatarSelection(data.payload.avatar ?? DEFAULT_AVATAR)
      const suitCombo = getSuitCombo(avatar.suitComboId)
      const assignedColor = typeof data.payload.color === 'string' && data.payload.color.trim()
        ? data.payload.color.trim()
        : suitCombo.suit1 || '#00e5ff'
      const assignedName = typeof data.payload.playerName === 'string' && data.payload.playerName.trim()
        ? data.payload.playerName.trim().slice(0, 24)
        : `Player ${ownedCount + 1}`
      const assignedKart = typeof data.payload.kartId === 'string' && data.payload.kartId.trim()
        ? data.payload.kartId.trim()
        : DEFAULT_KART_ID

      const guestPlayer: RoomPlayer = {
        id: guestId,
        ownerPeerId: peer.id,
        name: assignedName,
        color: assignedColor,
        kartId: assignedKart,
        avatar,
        status: 'lobby',
        state: createInitialTransform(session.players.size),
        joinedAt: Date.now(),
        race: null
      }

      session.players.set(guestId, guestPlayer)
      const roomSnapshot = buildRoomSnapshot(session)

      broadcastToSession(session.id, {
        type: 'player_joined',
        id: guestId,
        player: guestPlayer,
        room: roomSnapshot
      })
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'remove_local_guest' && data.payload) {
      if (session.phase !== 'lobby') return
      const guestId = typeof data.payload.playerId === 'string' ? data.payload.playerId : ''
      if (!guestId || guestId === peer.id) return
      const target = session.players.get(guestId)
      if (!target || target.ownerPeerId !== peer.id) return

      session.players.delete(guestId)
      broadcastToSession(session.id, {
        type: 'player_left',
        id: guestId,
        hostId: session.hostId,
        room: buildRoomSnapshot(session)
      })
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'update_profile' && data.payload) {
      if (typeof data.payload.playerName === 'string' && data.payload.playerName.trim()) {
        player.name = data.payload.playerName.trim()
      }
      if (typeof data.payload.kartId === 'string' && data.payload.kartId.trim()) {
        player.kartId = data.payload.kartId.trim()
      }
      if (data.payload.avatar) {
        player.avatar = sanitizeAvatarSelection(data.payload.avatar)
        player.color = getSuitCombo(player.avatar.suitComboId).suit1
      }
      if (typeof data.payload.color === 'string' && data.payload.color.trim()) {
        player.color = data.payload.color.trim()
      }

      broadcastRoomState(session)
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'select_course' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'lobby') return
      const nextCourseId = typeof data.payload.courseId === 'string' ? data.payload.courseId.trim() : ''
      if (!nextCourseId) return
      session.courseId = nextCourseId

      broadcastRoomState(session)
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'select_race_settings' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'lobby') return
      if (data.payload.speedClass !== undefined) {
        session.speedClass = sanitizeSpeedClass(data.payload.speedClass)
      }
      if (typeof data.payload.mirrored === 'boolean') {
        session.mirrored = data.payload.mirrored
      }
      if (data.payload.gameMode !== undefined) {
        session.gameMode = sanitizeGameMode(data.payload.gameMode)
      }
      if (data.payload.chaosRules !== undefined) {
        session.chaosRules = sanitizeChaosRules(data.payload.chaosRules)
      }
      if (typeof data.payload.botCount === 'number' && Number.isFinite(data.payload.botCount)) {
        session.botCount = Math.max(0, Math.min(5, Math.floor(data.payload.botCount)))
        syncBotsForSession(session)
      }

      broadcastRoomState(session)
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'set_lobby_setup' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'lobby') return
      const nextOpen = Boolean(data.payload.open)
      session.setupOpen = nextOpen
      // If host unlocks setup and returns to the open lobby, promote any late-joining watchers into the squad!
      if (!nextOpen) {
        for (const p of session.players.values()) {
          if (p.status === 'waiting') {
            p.status = 'lobby'
          }
        }
      }
      broadcastRoomState(session)
      return
    }

    if (data.type === 'remove_bot' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'lobby') return
      const botId = typeof data.payload.botId === 'string' ? data.payload.botId : ''
      const target = session.players.get(botId)
      if (!target || !target.isBot) return

      session.players.delete(botId)
      session.botCount = Array.from(session.players.values()).filter(p => p.isBot).length

      broadcastRoomState(session)
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'vote_klausuraufsicht' && data.payload) {
      if (session.phase !== 'racing' || !session.race?.activePoll) return
      if (primaryPlayer.status !== 'waiting') return
      const poll = session.race.activePoll
      const pollId = typeof data.payload.pollId === 'string' ? data.payload.pollId : ''
      const eventId = typeof data.payload.eventId === 'string' ? data.payload.eventId as KlausuraufsichtEventId : null
      if (!eventId || (pollId && pollId !== poll.pollId)) return
      if (!poll.options.some(o => o.eventId === eventId)) return

      poll.votesByPeerId[peer.id] = eventId
      // Recount votes cleanly
      for (const opt of poll.options) {
        opt.votes = 0
      }
      for (const chosen of Object.values(poll.votesByPeerId)) {
        const match = poll.options.find(o => o.eventId === chosen)
        if (match) match.votes += 1
      }

      broadcastRoomState(session)
      return
    }

    if (data.type === 'mms_tag_pass' && data.payload) {
      if (session.phase !== 'racing' || !session.race?.mmsState) return
      const st = session.race.mmsState
      const now = Date.now()
      if (now - st.lastPassAtEpochMs < 1500) return
      const fromId = typeof data.payload.fromId === 'string' ? data.payload.fromId : ''
      const toId = typeof data.payload.toId === 'string' ? data.payload.toId : ''
      if (!fromId || !toId || fromId === toId) return
      if (st.holderId !== fromId) return
      const fromPlayer = session.players.get(fromId)
      const toPlayer = session.players.get(toId)
      if (!fromPlayer || !toPlayer || toPlayer.status !== 'racing') return

      st.holderId = toId
      st.lastPassAtEpochMs = now
      st.fuseRemainingMs = 25_000
      broadcastRoomState(session)
      broadcastToSession(session.id, {
        type: 'race_event',
        event: {
          id: `mms-pass-${now.toString(36)}`,
          text: formatRaceEventMessage('mmsPass', { actor: fromPlayer.name, target: toPlayer.name }),
          badge: 'MMS-TAG!',
          icon: 'i-lucide-flame',
          accent: 'magenta',
          faceId: toPlayer.avatar.faceId,
          createdAt: now
        }
      })
      return
    }

    if (data.type === 'start_race') {
      if (session.hostId !== peer.id || session.phase !== 'lobby') return
      const overrideCourseId = typeof data.payload?.courseId === 'string' ? data.payload.courseId : undefined
      await startSessionRace(session, overrideCourseId)
      return
    }

    if (data.type === 'player_loaded') {
      if (session.phase !== 'racing' || !session.race) return
      for (const p of session.players.values()) {
        if (p.ownerPeerId === peer.id && p.race) {
          p.race.loaded = true
        }
      }
      broadcastRoomState(session)
      checkAllLoaded(session)
      return
    }

    if (data.type === 'race_progress' && data.payload) {
      if (session.phase !== 'racing' || !session.race || !player.race) return
      const lap = Number(data.payload.lap)
      const checkpoint = Number(data.payload.checkpoint)
      const bestLapMs = Number(data.payload.bestLapMs)

      if (Number.isFinite(lap) && lap >= 1) {
        player.race.lap = Math.floor(lap)
      }
      if (Number.isFinite(checkpoint) && checkpoint >= 0) {
        player.race.checkpoint = Math.floor(checkpoint)
      }
      if (Number.isFinite(bestLapMs) && bestLapMs > 0) {
        if (player.race.bestLapMs === null || bestLapMs < player.race.bestLapMs) {
          player.race.bestLapMs = Math.round(bestLapMs)
        }
      }

      broadcastRoomState(session)
      return
    }

    if (data.type === 'player_finished') {
      if (session.phase !== 'racing' || !session.race || !player.race || player.race.finished) return
      const reportedTime = Number(data.payload?.timeMs)
      const reportedBestLap = Number(data.payload?.bestLapMs)
      const serverElapsed = session.race.startAtEpochMs
        ? Math.max(1000, Date.now() - session.race.startAtEpochMs)
        : 0

      player.race.finished = true
      player.race.finishTimeMs = Number.isFinite(reportedTime) && reportedTime > 0
        ? Math.round(reportedTime)
        : serverElapsed

      if (Number.isFinite(reportedBestLap) && reportedBestLap > 0) {
        if (player.race.bestLapMs === null || reportedBestLap < player.race.bestLapMs) {
          player.race.bestLapMs = Math.round(reportedBestLap)
        }
      }

      if (!session.race.finishOrder.includes(player.id)) {
        session.race.finishOrder.push(player.id)
      }

      // Start post-first-finisher countdown if other racers are still driving
      const activeCount = session.race.participants.filter(id => session.players.has(id)).length
      if (session.race.finishOrder.length === 1 && activeCount > 1 && !session.race.endTimer) {
        session.race.endDeadlineEpochMs = Date.now() + POST_FIRST_FINISH_MS
        session.race.endTimer = setTimeout(() => {
          void finalizeRace(session)
        }, POST_FIRST_FINISH_MS)
      }

      broadcastRoomState(session)
      checkRaceCompletion(session)
      return
    }

    if (data.type === 'return_to_lobby') {
      if (session.hostId !== peer.id || session.phase !== 'racing') return
      await finalizeRace(session)
      return
    }

    if (data.type === 'minigame_state_sync' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'racing' || !session.race) return
      const state = data.payload.state as AnyMinigameState | undefined
      if (!state || typeof state !== 'object') return
      session.race.minigameState = state
      broadcastToSession(session.id, {
        type: 'minigame_state',
        minigameState: state
      }, peer.id)
      return
    }

    if (data.type === 'minigame_action' && data.payload) {
      if (session.phase !== 'racing' || !session.race) return
      const action = data.payload.action as MinigamePlayerAction | undefined
      if (!action || typeof action !== 'object') return
      const hostPeer = connectedPeers.get(session.hostId)
      if (hostPeer) {
        sendJson(hostPeer, {
          type: 'minigame_action',
          action
        })
      }
      return
    }

    if (data.type === 'minigame_impulse' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'racing' || !session.race) return
      const impulse = data.payload.impulse as MinigameImpulseEvent | undefined
      if (!impulse || typeof impulse.targetId !== 'string') return
      const targetPeer = getPeerForPlayer(session, impulse.targetId)
      if (targetPeer) {
        sendJson(targetPeer, {
          type: 'minigame_impulse',
          impulse
        })
      }
      return
    }

    if (data.type === 'minigame_finish' && data.payload) {
      if (session.hostId !== peer.id || session.phase !== 'racing' || !session.race) return
      const race = session.race
      const rawResults = data.payload.results as RaceResults | undefined
      if (!rawResults || !Array.isArray(rawResults.entries)) return

      clearRaceTimers(race)
      const results: RaceResults = {
        ...rawResults,
        raceId: race.raceId,
        courseId: race.courseId,
        courseName: race.courseName,
        gameMode: race.gameMode,
        finishedAt: Date.now()
      }
      session.lastResults = results
      session.phase = 'lobby'
      session.setupOpen = false
      session.race = null
      for (const p of session.players.values()) {
        p.status = 'lobby'
        p.race = null
      }
      broadcastToSession(session.id, {
        type: 'race_finished',
        results,
        leaderboard: null,
        room: buildRoomSnapshot(session)
      })
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
      return
    }

    if (data.type === 'race_event' && data.payload) {
      if (session.phase !== 'racing') return
      const text = typeof data.payload.text === 'string' ? data.payload.text.slice(0, 180) : ''
      if (!text) return
      const badge = typeof data.payload.badge === 'string' ? data.payload.badge.slice(0, 28) : 'EVENT'
      const icon = typeof data.payload.icon === 'string' ? data.payload.icon.slice(0, 40) : 'i-lucide-zap'
      const accent = typeof data.payload.accent === 'string' ? data.payload.accent : 'cyan'
      const faceId = typeof data.payload.faceId === 'string' ? data.payload.faceId : undefined
      const eventId = typeof data.payload.id === 'string'
        ? data.payload.id
        : `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

      broadcastToSession(session.id, {
        type: 'race_event',
        event: { id: eventId, text, badge, icon, accent, faceId, createdAt: Date.now() }
      })
      return
    }

    if (data.type === 'hazard_hit' && data.payload) {
      if (session.phase !== 'racing') return
      const hazardId = typeof data.payload.hazardId === 'string' ? data.payload.hazardId : ''
      if (!hazardId) return
      if (session.race) {
        session.race.hazards = session.race.hazards.filter(h => h.id !== hazardId)
      }
      broadcastToSession(session.id, {
        type: 'hazard_removed',
        hazardId
      })
      return
    }

    if (data.type === 'rammbock_hit' && data.payload) {
      if (session.phase !== 'racing' || player.status !== 'racing') return
      const targetId = typeof data.payload.targetId === 'string' ? data.payload.targetId : ''
      const target = session.players.get(targetId)
      if (!target || target.id === player.id) return

      const impulseX = Math.max(-45, Math.min(45, Number(data.payload.impulseX) || 0))
      const impulseY = Math.max(0, Math.min(18, Number(data.payload.impulseY) || 5))
      const impulseZ = Math.max(-45, Math.min(45, Number(data.payload.impulseZ) || 0))

      const targetPeer = getPeerForPlayer(session, target.id)
      if (targetPeer) {
        sendJson(targetPeer, {
          type: 'item_effect',
          kind: 'rammbock_knockback',
          attackerId: player.id,
          attackerName: player.name,
          targetId: target.id,
          impulse: [impulseX, impulseY, impulseZ]
        })
      }

      broadcastToSession(session.id, {
        type: 'race_event',
        event: {
          id: `ram-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          text: formatRaceEventMessage('rammbockHit', { actor: player.name, target: target.name }),
          badge: 'RAMMBOCK',
          icon: 'i-lucide-shield-alert',
          accent: 'violet',
          faceId: player.avatar.faceId,
          createdAt: Date.now()
        }
      })
      return
    }

    if (data.type === 'use_item' && data.payload) {
      if (session.phase !== 'racing' || !session.race || player.status !== 'racing') return
      const item = data.payload.item as ItemId | undefined
      if (!item) return

      const activeRacers = Array.from(session.players.values()).filter(
        p => p.status === 'racing' && !p.race?.finished
      )
      const requestedTargetId = typeof data.payload.targetId === 'string' ? data.payload.targetId : ''
      const ranked = [...activeRacers].sort((a, b) => {
        const lapDiff = (b.race?.lap ?? 1) - (a.race?.lap ?? 1)
        if (lapDiff !== 0) return lapDiff
        return (b.race?.checkpoint ?? 0) - (a.race?.checkpoint ?? 0)
      })

      if (item === 'overhead_projector') {
        const captions = getProjectorCaptions()
        const caption = captions[Math.floor(Math.random() * captions.length)] || 'BLINDED BY LIGHT!'
        // Broadcast to all peers (each client blinds every local player whose id !== attackerId!)
        broadcastToSession(
          session.id,
          {
            type: 'item_effect',
            kind: 'overhead_projector',
            attackerId: player.id,
            attackerName: player.name,
            caption,
            durationSec: 3.4
          }
        )
        broadcastToSession(session.id, {
          type: 'race_event',
          event: {
            id: `proj-${Date.now().toString(36)}`,
            text: formatRaceEventMessage('overheadProjector', { actor: player.name }),
            badge: 'PROJEKTOR',
            icon: 'i-lucide-sun',
            accent: 'yellow',
            faceId: player.avatar.faceId,
            createdAt: Date.now()
          }
        })
        return
      }

      if (item === 'klausuren') {
        const seed = Math.floor(Math.random() * 10000)
        let victim: RoomPlayer | undefined
        if (requestedTargetId && requestedTargetId !== player.id) {
          victim = session.players.get(requestedTargetId)
        }
        if (!victim) {
          const myIdx = ranked.findIndex(r => r.id === player.id)
          if (myIdx > 0) victim = ranked[myIdx - 1]
          else if (ranked.length > 1) victim = ranked[1]
        }

        if (victim) {
          const victimPeer = getPeerForPlayer(session, victim.id)
          if (victimPeer) {
            sendJson(victimPeer, {
              type: 'item_effect',
              kind: 'klausuren',
              attackerId: player.id,
              attackerName: player.name,
              targetId: victim.id,
              seed,
              durationSec: 3.6
            })
          }
          broadcastToSession(session.id, {
            type: 'race_event',
            event: {
              id: `kl-${Date.now().toString(36)}`,
              text: formatRaceEventMessage('klausurenHit', { actor: player.name, target: victim.name }),
              badge: 'KLAUSUR 5,0',
              icon: 'i-lucide-file-warning',
              accent: 'yellow',
              faceId: player.avatar.faceId,
              createdAt: Date.now()
            }
          })
        } else {
          broadcastToSession(session.id, {
            type: 'race_event',
            event: {
              id: `kl-${Date.now().toString(36)}`,
              text: formatRaceEventMessage('klausurenSolo', { actor: player.name }),
              badge: 'KLAUSUR 5,0',
              icon: 'i-lucide-file-warning',
              accent: 'yellow',
              faceId: player.avatar.faceId,
              createdAt: Date.now()
            }
          })
        }
        return
      }

      if (item === 'rammbock') {
        broadcastToSession(session.id, {
          type: 'race_event',
          event: {
            id: `ramact-${Date.now().toString(36)}`,
            text: formatRaceEventMessage('rammbockActivate', { actor: player.name }),
            badge: 'RAMMBOCK',
            icon: 'i-lucide-shield-alert',
            accent: 'violet',
            faceId: player.avatar.faceId,
            createdAt: Date.now()
          }
        })
        return
      }

      if (item === 'kaffee_flatrate') {
        broadcastToSession(session.id, {
          type: 'race_event',
          event: {
            id: `kaffee-${Date.now().toString(36)}`,
            text: formatRaceEventMessage('kaffeeFlatrate', { actor: player.name }),
            badge: 'FLATRATE',
            icon: 'i-lucide-coffee',
            accent: 'yellow',
            faceId: player.avatar.faceId,
            createdAt: Date.now()
          }
        })
        return
      }

      if (item === 'eduroam_lag') {
        let victim: RoomPlayer | undefined
        if (requestedTargetId && requestedTargetId !== player.id) {
          victim = session.players.get(requestedTargetId)
        }
        if (!victim) {
          const myIdx = ranked.findIndex(r => r.id === player.id)
          if (myIdx > 0) victim = ranked[myIdx - 1]
          else if (ranked.length > 1) victim = ranked[1]
        }

        if (victim) {
          const victimPeer = getPeerForPlayer(session, victim.id)
          if (victimPeer) {
            sendJson(victimPeer, {
              type: 'item_effect',
              kind: 'eduroam_lag',
              attackerId: player.id,
              attackerName: player.name,
              targetId: victim.id,
              durationSec: 2.8
            })
          }
          broadcastToSession(session.id, {
            type: 'race_event',
            event: {
              id: `edu-${Date.now().toString(36)}`,
              text: formatRaceEventMessage('eduroamHit', { actor: player.name, target: victim.name }),
              badge: 'EDUROAM 999ms',
              icon: 'i-lucide-wifi-off',
              accent: 'cyan',
              faceId: player.avatar.faceId,
              createdAt: Date.now()
            }
          })
        } else {
          broadcastToSession(session.id, {
            type: 'race_event',
            event: {
              id: `edu-${Date.now().toString(36)}`,
              text: formatRaceEventMessage('eduroamSolo', { actor: player.name }),
              badge: 'EDUROAM',
              icon: 'i-lucide-wifi-off',
              accent: 'cyan',
              faceId: player.avatar.faceId,
              createdAt: Date.now()
            }
          })
        }
        return
      }

      if (item === 'fanta_bottle') {
        const rawPos = Array.isArray(data.payload.pos) ? data.payload.pos : [player.state.x, player.state.y, player.state.z]
        const hazard: TrackHazardEntry = {
          id: typeof data.payload.hazardId === 'string'
            ? data.payload.hazardId
            : `fanta-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'fanta_bottle',
          ownerId: player.id,
          ownerName: player.name,
          ownerFaceId: player.avatar.faceId,
          pos: [Number(rawPos[0]) || 0, Number(rawPos[1]) || 0, Number(rawPos[2]) || 0],
          rotY: Number(data.payload.rotY) || 0,
          createdAtMs: Date.now()
        }
        session.race.hazards.push(hazard)
        if (session.race.hazards.length > 14) {
          session.race.hazards.shift()
        }
        broadcastToSession(session.id, {
          type: 'hazard_spawned',
          hazard
        })
        broadcastToSession(session.id, {
          type: 'race_event',
          event: {
            id: `fanta-drop-${Date.now().toString(36)}`,
            text: formatRaceEventMessage('fantaDrop', { actor: player.name }),
            badge: 'FANTA',
            icon: 'i-lucide-cup-soda',
            accent: 'yellow',
            faceId: player.avatar.faceId,
            createdAt: Date.now()
          }
        })
        return
      }

      if (item === 'vr_teleport') {
        const isSelfFirst = Boolean(data.payload.isSelfFirst)
        let swapTarget: RoomPlayer | undefined
        if (requestedTargetId && requestedTargetId !== player.id) {
          swapTarget = session.players.get(requestedTargetId)
        }
        if (!swapTarget && ranked.length > 1) {
          if (ranked[0]?.id === player.id || isSelfFirst) {
            swapTarget = ranked[ranked.length - 1]
          } else {
            swapTarget = ranked[0]
          }
        }

        if (swapTarget && swapTarget.id !== player.id) {
          const actorState = { ...player.state }
          const targetState = { ...swapTarget.state }
          const actorLap = player.race?.lap ?? 1
          const actorCp = player.race?.checkpoint ?? 0
          const targetLap = swapTarget.race?.lap ?? 1
          const targetCp = swapTarget.race?.checkpoint ?? 0

          // Authoritatively swap transforms & progress on server
          player.state = { ...targetState, timestamp: Date.now() }
          swapTarget.state = { ...actorState, timestamp: Date.now() }
          if (player.race && swapTarget.race) {
            player.race.lap = targetLap
            player.race.checkpoint = targetCp
            swapTarget.race.lap = actorLap
            swapTarget.race.checkpoint = actorCp
          }

          broadcastToSession(session.id, {
            type: 'vr_teleport_swap',
            beamId: `vr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            actorId: player.id,
            targetId: swapTarget.id,
            actorNewState: player.state,
            targetNewState: swapTarget.state,
            actorNewLap: targetLap,
            actorNewCheckpoint: targetCp,
            targetNewLap: actorLap,
            targetNewCheckpoint: actorCp,
            fromPos: [actorState.x, actorState.y, actorState.z],
            toPos: [targetState.x, targetState.y, targetState.z]
          })

          broadcastRoomState(session)
          broadcastToSession(session.id, {
            type: 'race_event',
            event: {
              id: `vr-${Date.now().toString(36)}`,
              text: formatRaceEventMessage(
                isSelfFirst ? 'vrTeleportFirstToLast' : 'vrTeleportSwap',
                { actor: player.name, target: swapTarget.name }
              ),
              badge: 'VR TELEPORT',
              icon: 'i-lucide-sparkles',
              accent: 'cyan',
              faceId: player.avatar.faceId,
              createdAt: Date.now()
            }
          })
        } else {
          broadcastToSession(session.id, {
            type: 'race_event',
            event: {
              id: `vr-${Date.now().toString(36)}`,
              text: formatRaceEventMessage('vrTeleportSolo', { actor: player.name }),
              badge: 'VR TELEPORT',
              icon: 'i-lucide-sparkles',
              accent: 'cyan',
              faceId: player.avatar.faceId,
              createdAt: Date.now()
            }
          })
        }
        return
      }
      return
    }

    if (data.type === 'transform_sync' && data.payload) {
      if (player.status !== 'racing') return

      const p = data.payload
      player.state = {
        x: Number(p.x) || 0,
        y: Number(p.y) || 0,
        z: Number(p.z) || 0,
        qx: Number(p.qx) || 0,
        qy: Number(p.qy) || 0,
        qz: Number(p.qz) || 0,
        qw: typeof p.qw === 'number' ? p.qw : 1,
        vx: Number(p.vx) || 0,
        vy: Number(p.vy) || 0,
        vz: Number(p.vz) || 0,
        angY: Number(p.angY) || 0,
        steer: Number(p.steer) || 0,
        shieldActive: Boolean(p.shieldActive),
        timestamp: Date.now()
      }

      broadcastToSession(
        sessionId,
        {
          type: 'peer_moved',
          id: player.id,
          payload: player.state
        },
        peer.id
      )
    }
  },

  close(peer: Peer) {
    connectedPeers.delete(peer.id)
    if (removePeerFromCurrentSession(peer.id)) {
      broadcastToAll({
        type: 'sessions_list',
        sessions: getSessionsSummary()
      })
    }
  }
}
