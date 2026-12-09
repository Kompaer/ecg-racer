/**
 * Shared types for the race game loop (lobby -> loading -> countdown -> race -> results).
 * Used by both the client (`useRaceSession`) and the server (`server/utils/gameRooms.ts`).
 */
import type { AvatarSelection } from './avatar'
import type { RaceSpeedClass } from './items'
import type {
  ChaosRuleId,
  GameModeId,
  KlausuraufsichtPollState,
  MmsKlausurState
} from './gameModes'
import type { AnyMinigameState } from '~/minigames/types'

export type RoomPhase = 'lobby' | 'racing'

/** loading: waiting for all racers to load the track. countdown/running are derived from `startsInMs`. */
export type RaceStatus = 'loading' | 'running'

/** lobby: in the party screen. racing: participant of the current race. waiting: joined mid-race, spectating until next round. */
export type PlayerStatus = 'lobby' | 'racing' | 'waiting'

export interface PlayerProfile {
  name: string
  kartId: string
  avatar: AvatarSelection
}

export interface RaceProgress {
  gridIndex: number
  lap: number
  /** Checkpoints passed in the current lap (excluding the finish line). */
  checkpoint: number
  finished: boolean
  finishTimeMs: number | null
  bestLapMs: number | null
  loaded: boolean
}

export interface RoomPlayerInfo {
  id: string
  /** WebSocket peer ID of the computer controlling this racer (supports 1-4 local players + host-driven AI bots). */
  ownerPeerId?: string
  /** True when this racer is an AI Bot simulated by the room host. */
  isBot?: boolean
  name: string
  color: string
  kartId: string
  avatar: AvatarSelection
  status: PlayerStatus
  joinedAt: number
  race: RaceProgress | null
}

export interface LobbyChatMessage {
  id: string
  senderId: string
  senderName: string
  faceId: string
  color: string
  text: string
  timestamp: number
  system?: boolean
}

export interface SpectatorReactionPayload {
  id: string
  senderId: string
  senderName: string
  faceId: string
  emoji: string
  label: string
  targetName?: string
  timestamp: number
}

export interface LobbyTauntPayload {
  id: string
  senderId: string
  senderName: string
  faceId: string
  soundEvent: 'select' | 'boost' | 'win'
  timestamp: number
}

export interface RaceInfo {
  raceId: string
  courseId: string
  courseName: string
  laps: number
  speedClass: RaceSpeedClass
  mirrored: boolean
  gameMode: GameModeId
  chaosRules: ChaosRuleId[]
  status: RaceStatus
  /** Milliseconds until GO (negative once the race is running). Only meaningful when status === 'running'. */
  startsInMs: number | null
  participants: string[]
  finishOrder: string[]
  /** Milliseconds until the race is force-ended after the first finisher crossed the line. */
  endsInMs: number | null
  /** Active MMS-Klausur tag state when gameMode === 'mms_klausur'. */
  mmsState?: MmsKlausurState | null
  /** Active arena minigame state for the 6 modular minigames. */
  minigameState?: AnyMinigameState | null
  /** Active Klausuraufsicht spectator voting poll, if open. */
  activePoll?: KlausuraufsichtPollState | null
}

export interface RaceResultEntry {
  playerId: string
  name: string
  position: number
  finished: boolean
  timeMs: number | null
  bestLapMs: number | null
  points: number
  /** MMS-Klausur accumulated hold time in ms (only set in mms_klausur mode; lower is better). */
  mmsHoldMs?: number | null
  /** German uni exam grade for MMS-Klausur mode (e.g. '1,0' .. '5,0'). */
  grade?: string | null
  /** Custom score text for arena minigames (e.g. '24 ECTS', '3 Deliveries', 'Survivor'). */
  scoreLabel?: string | null
  kartId: string
  avatar: AvatarSelection
}

export interface RaceResults {
  raceId: string
  courseId: string
  courseName: string
  laps: number
  gameMode?: GameModeId
  finishedAt: number
  entries: RaceResultEntry[]
}

export interface RoomSnapshot {
  id: string
  name: string
  hostId: string
  phase: RoomPhase
  /** True while the host has locked the lobby squad and opened the Setup Round screen (late joiners enter as Watchers). */
  setupOpen: boolean
  selectedCourseId: string | null
  speedClass: RaceSpeedClass
  mirrored: boolean
  gameMode: GameModeId
  chaosRules: ChaosRuleId[]
  botCount: number
  players: RoomPlayerInfo[]
  race: RaceInfo | null
  lastResults: RaceResults | null
}

export interface LeaderboardTimeEntry {
  username: string
  timeMs: number
  bestLapMs: number | null
  kartId: string
  faceId: string
  date: string
}

export interface LeaderboardPlayerEntry {
  username: string
  races: number
  wins: number
  podiums: number
  points: number
  bestFinish: number | null
  faceId: string
}

export interface LeaderboardResponse {
  tracks: Record<string, {
    courseName: string
    bestTimes: LeaderboardTimeEntry[]
    bestLaps: LeaderboardTimeEntry[]
  }>
  overall: LeaderboardPlayerEntry[]
}

/** Mario Kart style points table (index = finishing position - 1). */
export const RACE_POINTS = [15, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]

export function pointsForPosition(position: number): number {
  return RACE_POINTS[position - 1] ?? 0
}

export function formatRaceTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--.---'
  const clamped = Math.max(0, Math.round(ms))
  const minutes = Math.floor(clamped / 60000)
  const seconds = Math.floor((clamped % 60000) / 1000)
  const millis = clamped % 1000
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
}

export function formatMmsHoldTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '0.0s'
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`
}

export function computeMmsKlausurGrade(
  holdMs: number,
  position: number,
  totalPlayers: number
): string {
  const sec = Math.max(0, holdMs) / 1000
  if (position === 1 && sec <= 10) return '1,0'
  if (sec <= 8) return '1,0'
  if (sec <= 16) return '1,3'
  if (sec <= 24) return '2,0'
  if (sec <= 34) return '2,7'
  if (sec <= 46) return '3,3'
  if (sec <= 58 && !(totalPlayers > 1 && position === totalPlayers && sec > 40)) return '4,0'
  return '5,0'
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

export interface LastRoundBadge {
  position: number
  total: number
  /** Compact rank chip label, e.g. '👑 1st', '2nd', '💀 LAST', '💀 5,0' */
  shortLabel: string
  /** Secondary detail, e.g. '1:12.400', 'Note 1,0', 'DNF' */
  detail: string
  isWinner: boolean
  isLast: boolean
  isDNF: boolean
}

export function getLastRoundBadge(
  lastResults: RaceResults | null | undefined,
  playerId?: string | null,
  playerName?: string | null
): LastRoundBadge | null {
  if (!lastResults?.entries || lastResults.entries.length === 0) return null
  const entries = lastResults.entries
  let entry = playerId ? entries.find(e => e.playerId === playerId) : undefined
  if (!entry && playerName) {
    const lower = playerName.trim().toLowerCase()
    entry = entries.find(e => e.name.trim().toLowerCase() === lower)
  }
  if (!entry) return null

  const total = entries.length
  const isMms = lastResults.gameMode === 'mms_klausur'
  const isCustomScore = Boolean(entry.scoreLabel)
  const isWinner = entry.position === 1
  const isDNF = !isMms && !isCustomScore && !entry.finished
  const isLast = (total >= 2 && entry.position === total) || isDNF

  let shortLabel = ordinal(entry.position)
  if (isWinner) {
    shortLabel = isMms ? `👑 1st (${entry.grade || '1,0'})` : '👑 1st'
  } else if (isDNF) {
    shortLabel = '💀 DNF'
  } else if (isLast) {
    shortLabel = isMms ? `💀 ${entry.grade || '5,0'}` : `💀 ${ordinal(entry.position)}`
  } else if (isMms && entry.grade) {
    shortLabel = `${ordinal(entry.position)} (${entry.grade})`
  }

  const detail = isCustomScore
    ? entry.scoreLabel!
    : isMms
      ? `${formatMmsHoldTime(entry.mmsHoldMs ?? entry.timeMs)} • Note ${entry.grade || '4,0'}`
      : isDNF
        ? 'DNF'
        : formatRaceTime(entry.timeMs)

  return {
    position: entry.position,
    total,
    shortLabel,
    detail,
    isWinner,
    isLast,
    isDNF
  }
}

export function lastRoundBadgeClass(badge: LastRoundBadge): string {
  if (badge.isWinner) return 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
  if (badge.isLast) return 'border-[#04060f] bg-[#ff2e63] text-white'
  if (badge.position === 2) return 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
  if (badge.position === 3) return 'border-[#04060f] bg-[#f97316] text-[#090b1a]'
  return 'border-[#2b3663] bg-[#1a2246] text-slate-200'
}
