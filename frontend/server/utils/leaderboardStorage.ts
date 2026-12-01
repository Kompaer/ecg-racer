import { promises as fs } from 'node:fs'
import path from 'node:path'
import type {
  LeaderboardPlayerEntry,
  LeaderboardResponse,
  LeaderboardTimeEntry,
  RaceResults
} from '../../app/types/race'

const LEADERBOARD_FILE = path.resolve(process.cwd(), 'server', 'data', 'leaderboard.json')
const MAX_ENTRIES_PER_TRACK = 25

function createEmptyStore(): LeaderboardResponse {
  return {
    tracks: {},
    overall: []
  }
}

export async function readLeaderboard(): Promise<LeaderboardResponse> {
  try {
    const raw = await fs.readFile(LEADERBOARD_FILE, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<LeaderboardResponse>
    return {
      tracks: parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
      overall: Array.isArray(parsed.overall) ? parsed.overall : []
    }
  } catch {
    return createEmptyStore()
  }
}

async function writeLeaderboard(data: LeaderboardResponse): Promise<void> {
  await fs.mkdir(path.dirname(LEADERBOARD_FILE), { recursive: true })
  await fs.writeFile(LEADERBOARD_FILE, JSON.stringify(data, null, 2), 'utf-8')
}

/**
 * Records the outcome of a finished race into the global leaderboard (keyed by username).
 */
export async function recordRaceOnLeaderboard(results: RaceResults): Promise<LeaderboardResponse> {
  const store = await readLeaderboard()
  const nowIso = new Date(results.finishedAt || Date.now()).toISOString()

  const trackBucket = store.tracks[results.courseId] ?? {
    courseName: results.courseName,
    bestTimes: [],
    bestLaps: []
  }
  trackBucket.courseName = results.courseName || trackBucket.courseName

  for (const entry of results.entries) {
    const username = entry.name.trim()
    if (!username) continue
    const key = username.toLowerCase()

    // 1. Update overall driver stats (keyed case-insensitively by username)
    let playerRow: LeaderboardPlayerEntry | undefined = store.overall.find(
      p => p.username.toLowerCase() === key
    )
    if (!playerRow) {
      playerRow = {
        username,
        races: 0,
        wins: 0,
        podiums: 0,
        points: 0,
        bestFinish: null,
        faceId: entry.avatar.faceId
      }
      store.overall.push(playerRow)
    }

    playerRow.username = username
    playerRow.faceId = entry.avatar.faceId
    playerRow.races += 1
    playerRow.points += entry.points
    if (entry.finished) {
      if (entry.position === 1) playerRow.wins += 1
      if (entry.position <= 3) playerRow.podiums += 1
      if (playerRow.bestFinish === null || entry.position < playerRow.bestFinish) {
        playerRow.bestFinish = entry.position
      }
    }

    // 2. Update per-track personal best race time (keep each username's fastest run)
    if (entry.finished && typeof entry.timeMs === 'number' && entry.timeMs > 0) {
      const existingIdx = trackBucket.bestTimes.findIndex(
        t => t.username.toLowerCase() === key
      )
      const candidate: LeaderboardTimeEntry = {
        username,
        timeMs: Math.round(entry.timeMs),
        bestLapMs: entry.bestLapMs ? Math.round(entry.bestLapMs) : null,
        kartId: entry.kartId,
        faceId: entry.avatar.faceId,
        date: nowIso
      }
      if (existingIdx === -1) {
        trackBucket.bestTimes.push(candidate)
      } else if (candidate.timeMs < trackBucket.bestTimes[existingIdx]!.timeMs) {
        trackBucket.bestTimes[existingIdx] = candidate
      }
    }

    // 3. Update per-track personal best single lap
    if (typeof entry.bestLapMs === 'number' && entry.bestLapMs > 0) {
      const existingLapIdx = trackBucket.bestLaps.findIndex(
        t => t.username.toLowerCase() === key
      )
      const lapCandidate: LeaderboardTimeEntry = {
        username,
        timeMs: Math.round(entry.bestLapMs),
        bestLapMs: Math.round(entry.bestLapMs),
        kartId: entry.kartId,
        faceId: entry.avatar.faceId,
        date: nowIso
      }
      if (existingLapIdx === -1) {
        trackBucket.bestLaps.push(lapCandidate)
      } else if (lapCandidate.timeMs < trackBucket.bestLaps[existingLapIdx]!.timeMs) {
        trackBucket.bestLaps[existingLapIdx] = lapCandidate
      }
    }
  }

  trackBucket.bestTimes.sort((a, b) => a.timeMs - b.timeMs)
  trackBucket.bestTimes = trackBucket.bestTimes.slice(0, MAX_ENTRIES_PER_TRACK)

  trackBucket.bestLaps.sort((a, b) => a.timeMs - b.timeMs)
  trackBucket.bestLaps = trackBucket.bestLaps.slice(0, MAX_ENTRIES_PER_TRACK)

  store.tracks[results.courseId] = trackBucket

  store.overall.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points
    if (b.wins !== a.wins) return b.wins - a.wins
    return (a.bestFinish ?? 99) - (b.bestFinish ?? 99)
  })

  await writeLeaderboard(store)
  return store
}
