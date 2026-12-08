import { promises as fs } from 'node:fs'
import path from 'node:path'
import { sanitizeAvatarSelection } from '../../app/types/avatar'
import { sanitizeSpeedClass } from '../../app/types/items'
import type { RaceSpeedClass } from '../../app/types/items'
import type { GhostFrame, GhostRecording, GhostSummary } from '../../app/types/ghost'

const GHOSTS_DIR = path.resolve(process.cwd(), 'server', 'data', 'ghosts')
const MAX_GHOSTS_PER_BUCKET = 5
const MAX_FRAMES = 6000

interface GhostBucketFile {
  courseId: string
  speedClass: RaceSpeedClass
  mirrored: boolean
  ghosts: GhostRecording[]
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default'
}

function getBucketFilePath(courseId: string, speedClass: RaceSpeedClass, mirrored: boolean): string {
  const safeCourse = sanitizeId(courseId)
  const mirrorTag = mirrored ? 'mirror' : 'normal'
  return path.join(GHOSTS_DIR, `${safeCourse}__${speedClass}__${mirrorTag}.json`)
}

function toSummary(g: GhostRecording): GhostSummary {
  return {
    id: g.id,
    courseId: g.courseId,
    speedClass: g.speedClass,
    mirrored: g.mirrored,
    playerName: g.playerName,
    kartId: g.kartId,
    avatar: g.avatar,
    timeMs: g.timeMs,
    bestLapMs: g.bestLapMs,
    recordedAt: g.recordedAt,
    frameCount: g.frames.length
  }
}

async function readBucket(
  courseId: string,
  speedClass: RaceSpeedClass,
  mirrored: boolean
): Promise<GhostBucketFile> {
  const filePath = getBucketFilePath(courseId, speedClass, mirrored)
  try {
    const raw = await fs.readFile(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<GhostBucketFile>
    return {
      courseId: sanitizeId(courseId),
      speedClass,
      mirrored,
      ghosts: Array.isArray(parsed.ghosts) ? parsed.ghosts : []
    }
  } catch {
    return {
      courseId: sanitizeId(courseId),
      speedClass,
      mirrored,
      ghosts: []
    }
  }
}

async function writeBucket(bucket: GhostBucketFile): Promise<void> {
  const filePath = getBucketFilePath(bucket.courseId, bucket.speedClass, bucket.mirrored)
  await fs.mkdir(GHOSTS_DIR, { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(bucket), 'utf-8')
}

export async function getCourseGhosts(
  courseId: string,
  speedClass: RaceSpeedClass = '100cc',
  mirrored = false,
  requestedGhostId?: string
): Promise<{
  ghost: GhostRecording | null
  summaries: GhostSummary[]
}> {
  const bucket = await readBucket(courseId, speedClass, mirrored)
  const sorted = [...bucket.ghosts].sort((a, b) => a.timeMs - b.timeMs)
  const selected = requestedGhostId
    ? sorted.find(g => g.id === requestedGhostId) ?? sorted[0] ?? null
    : sorted[0] ?? null
  return {
    ghost: selected,
    summaries: sorted.map(toSummary)
  }
}

function sanitizeFrames(rawFrames: unknown): GhostFrame[] {
  if (!Array.isArray(rawFrames)) return []
  const cleaned: GhostFrame[] = []
  const step = rawFrames.length > MAX_FRAMES ? Math.ceil(rawFrames.length / MAX_FRAMES) : 1
  for (let i = 0; i < rawFrames.length; i += step) {
    const f = rawFrames[i]
    if (!Array.isArray(f) || f.length < 9) continue
    const nums = f.slice(0, 9).map(v => Number(v))
    if (nums.some(n => !Number.isFinite(n))) continue
    cleaned.push([
      Math.max(0, Math.round(nums[0]!)),
      Math.round(nums[1]! * 1000) / 1000,
      Math.round(nums[2]! * 1000) / 1000,
      Math.round(nums[3]! * 1000) / 1000,
      Math.round(nums[4]! * 10000) / 10000,
      Math.round(nums[5]! * 10000) / 10000,
      Math.round(nums[6]! * 10000) / 10000,
      Math.round(nums[7]! * 10000) / 10000,
      Math.round(nums[8]! * 100) / 100
    ])
  }
  return cleaned
}

export async function saveCourseGhost(input: {
  courseId: string
  speedClass?: unknown
  mirrored?: unknown
  playerName?: unknown
  kartId?: unknown
  avatar?: unknown
  timeMs?: unknown
  bestLapMs?: unknown
  frames?: unknown
}): Promise<{
  saved: boolean
  isRecord: boolean
  ghost: GhostRecording | null
  summaries: GhostSummary[]
}> {
  const courseId = sanitizeId(input.courseId)
  const speedClass = sanitizeSpeedClass(input.speedClass)
  const mirrored = Boolean(input.mirrored)
  const timeMs = Math.round(Number(input.timeMs))
  const frames = sanitizeFrames(input.frames)

  if (!Number.isFinite(timeMs) || timeMs < 1500 || frames.length < 10) {
    const existing = await getCourseGhosts(courseId, speedClass, mirrored)
    return { saved: false, isRecord: false, ghost: existing.ghost, summaries: existing.summaries }
  }

  const bucket = await readBucket(courseId, speedClass, mirrored)
  const prevBest = bucket.ghosts.length > 0
    ? Math.min(...bucket.ghosts.map(g => g.timeMs))
    : Infinity

  const playerName = typeof input.playerName === 'string' && input.playerName.trim()
    ? input.playerName.trim().slice(0, 28)
    : 'Driver'
  const kartId = typeof input.kartId === 'string' && input.kartId.trim()
    ? input.kartId.trim().slice(0, 64)
    : 'office-chair'
  const bestLapRaw = Number(input.bestLapMs)

  const recording: GhostRecording = {
    id: `ghost-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    courseId,
    speedClass,
    mirrored,
    playerName,
    kartId,
    avatar: sanitizeAvatarSelection(input.avatar),
    timeMs,
    bestLapMs: Number.isFinite(bestLapRaw) && bestLapRaw > 0 ? Math.round(bestLapRaw) : null,
    recordedAt: new Date().toISOString(),
    frames
  }

  // Keep best per player (or faster run) + top MAX_GHOSTS_PER_BUCKET overall
  const key = playerName.toLowerCase()
  const existingPlayerIdx = bucket.ghosts.findIndex(g => g.playerName.toLowerCase() === key)
  let saved = false
  if (existingPlayerIdx !== -1) {
    if (recording.timeMs < bucket.ghosts[existingPlayerIdx]!.timeMs) {
      bucket.ghosts[existingPlayerIdx] = recording
      saved = true
    }
  } else if (bucket.ghosts.length < MAX_GHOSTS_PER_BUCKET || recording.timeMs < Math.max(...bucket.ghosts.map(g => g.timeMs))) {
    bucket.ghosts.push(recording)
    saved = true
  }

  bucket.ghosts.sort((a, b) => a.timeMs - b.timeMs)
  bucket.ghosts = bucket.ghosts.slice(0, MAX_GHOSTS_PER_BUCKET)

  if (saved) {
    await writeBucket(bucket)
  }

  return {
    saved,
    isRecord: saved && recording.timeMs < prevBest,
    ghost: bucket.ghosts[0] ?? null,
    summaries: bucket.ghosts.map(toSummary)
  }
}
