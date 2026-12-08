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
