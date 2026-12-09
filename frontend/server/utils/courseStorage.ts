import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { CourseData } from '../../app/types/course'
import { createDefaultCourse, getCourseSupportedModes } from '../../app/types/course'
import type { GameModeId } from '../../app/types/gameModes'

export interface CourseListSummary {
  id: string
  name: string
  laps: number
  supportedModes: GameModeId[]
  updatedAt: string
  counts: {
    meshes: number
    colliders: number
    items: number
    checkpoints: number
    start_pos: number
  }
}

const COURSES_DIR = path.resolve(process.cwd(), 'server', 'data', 'courses')

function sanitizeId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || `course-${Date.now().toString(36)}`
}

async function ensureCoursesDir(): Promise<void> {
  await fs.mkdir(COURSES_DIR, { recursive: true })
  const entries = await fs.readdir(COURSES_DIR)
  const jsonFiles = entries.filter(f => f.endsWith('.json'))
  if (jsonFiles.length === 0) {
    const starter = createDefaultCourse()
    const filePath = path.join(COURSES_DIR, `${starter.meta.id}.json`)
    await fs.writeFile(filePath, JSON.stringify(starter, null, 2), 'utf-8')
  }
}

export async function listStoredCourses(): Promise<CourseListSummary[]> {
  await ensureCoursesDir()
  const entries = await fs.readdir(COURSES_DIR)
  const summaries: CourseListSummary[] = []

  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    try {
      const fullPath = path.join(COURSES_DIR, entry)
      const raw = await fs.readFile(fullPath, 'utf-8')
      const data = JSON.parse(raw) as CourseData
      const stats = await fs.stat(fullPath)
      const id = sanitizeId(data.meta?.id || entry.replace(/\.json$/, ''))

      summaries.push({
        id,
        name: data.meta?.name || id,
        laps: Number(data.meta?.laps) || 3,
        supportedModes: getCourseSupportedModes(data.meta),
        updatedAt: data.meta?.updatedAt || stats.mtime.toISOString(),
        counts: {
          meshes: Array.isArray(data.meshes) ? data.meshes.length : 0,
          colliders: Array.isArray(data.colliders) ? data.colliders.length : 0,
          items: Array.isArray(data.items) ? data.items.length : 0,
          checkpoints: Array.isArray(data.checkpoints) ? data.checkpoints.length : 0,
          start_pos: Array.isArray(data.start_pos) ? data.start_pos.length : 0
        }
      })
    } catch {
      // Skip malformed JSON files
    }
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getStoredCourse(id: string): Promise<CourseData | null> {
  await ensureCoursesDir()
  const safeId = sanitizeId(id)
  const filePath = path.join(COURSES_DIR, `${safeId}.json`)
  try {
    const raw = await fs.readFile(filePath, 'utf-8')
    return JSON.parse(raw) as CourseData
  } catch {
    // Fallback: match by `meta.id` inside any .json file
  }

  const entries = await fs.readdir(COURSES_DIR)
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    try {
      const raw = await fs.readFile(path.join(COURSES_DIR, entry), 'utf-8')
      const data = JSON.parse(raw) as CourseData
      const fileStem = sanitizeId(entry.replace(/\.json$/, ''))
      const metaId = data.meta?.id ? sanitizeId(data.meta.id) : ''
      if (metaId === safeId || fileStem === safeId) {
        return data
      }
    } catch {
      // Skip malformed JSON files
    }
  }
  return null
}

export async function saveStoredCourse(course: CourseData): Promise<CourseData> {
  await ensureCoursesDir()
  const safeId = sanitizeId(course.meta?.id || course.meta?.name || 'course')
  const updated: CourseData = {
    ...course,
    version: course.version || 1,
    meta: {
      ...course.meta,
      id: safeId,
      name: course.meta?.name?.trim() || 'Untitled Course',
      laps: Math.max(1, Number(course.meta?.laps) || 3),
      gravity: course.meta?.gravity ?? [0, -9.81, 0],
      supportedModes: getCourseSupportedModes(course.meta),
      updatedAt: new Date().toISOString()
    },
    effects: Array.isArray(course.effects) ? course.effects : []
  }

  const filePath = path.join(COURSES_DIR, `${safeId}.json`)
  await fs.writeFile(filePath, JSON.stringify(updated, null, 2), 'utf-8')
  return updated
}

export async function deleteStoredCourse(id: string): Promise<boolean> {
  await ensureCoursesDir()
  const safeId = sanitizeId(id)
  const filePath = path.join(COURSES_DIR, `${safeId}.json`)
  try {
    await fs.unlink(filePath)
    return true
  } catch {
    return false
  }
}
