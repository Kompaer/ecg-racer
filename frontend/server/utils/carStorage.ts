import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { CarData } from '../../app/types/car'
import {
  createDefaultOfficeChairCar,
  createRollingShelfCar
} from '../../app/types/car'

export interface CarListSummary {
  id: string
  name: string
  archetype: string
  updatedAt: string
  counts: {
    models: number
    wheels: number
  }
}

const CARS_DIR = path.resolve(process.cwd(), 'server', 'data', 'cars')

function sanitizeId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || `car-${Date.now().toString(36)}`
}

async function ensureCarsDir(): Promise<void> {
  await fs.mkdir(CARS_DIR, { recursive: true })
  const entries = await fs.readdir(CARS_DIR)
  const jsonFiles = entries.filter(f => f.endsWith('.json'))
  if (jsonFiles.length === 0) {
    const chair = createDefaultOfficeChairCar()
    const shelf = createRollingShelfCar()
    await fs.writeFile(
      path.join(CARS_DIR, `${chair.meta.id}.json`),
      JSON.stringify(chair, null, 2),
      'utf-8'
    )
    await fs.writeFile(
      path.join(CARS_DIR, `${shelf.meta.id}.json`),
      JSON.stringify(shelf, null, 2),
      'utf-8'
    )
  }
}

export async function listStoredCars(): Promise<CarListSummary[]> {
  await ensureCarsDir()
  const entries = await fs.readdir(CARS_DIR)
  const summaries: CarListSummary[] = []

  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    try {
      const fullPath = path.join(CARS_DIR, entry)
      const raw = await fs.readFile(fullPath, 'utf-8')
      const data = JSON.parse(raw) as CarData
      const stats = await fs.stat(fullPath)
      const id = sanitizeId(data.meta?.id || entry.replace(/\.json$/, ''))

      summaries.push({
        id,
        name: data.meta?.name || id,
        archetype: data.meta?.archetype || 'custom',
        updatedAt: data.meta?.updatedAt || stats.mtime.toISOString(),
        counts: {
          models: Array.isArray(data.models) ? data.models.length : 0,
          wheels: Array.isArray(data.wheels) ? data.wheels.length : 0
        }
      })
    } catch {
      // Skip malformed JSON files
    }
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getStoredCar(id: string): Promise<CarData | null> {
  await ensureCarsDir()
  const safeId = sanitizeId(id)
  const directPath = path.join(CARS_DIR, `${safeId}.json`)
  try {
    const raw = await fs.readFile(directPath, 'utf-8')
    return JSON.parse(raw) as CarData
  } catch {
    // Fallback: match by `meta.id` inside any .json file (e.g. shelf.json with meta.id "office-shelf")
  }

  const entries = await fs.readdir(CARS_DIR)
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    try {
      const raw = await fs.readFile(path.join(CARS_DIR, entry), 'utf-8')
      const data = JSON.parse(raw) as CarData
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

export async function saveStoredCar(car: CarData): Promise<CarData> {
  await ensureCarsDir()
  const safeId = sanitizeId(car.meta?.id || car.meta?.name || 'car')
  const updated: CarData = {
    ...car,
    version: car.version || 1,
    meta: {
      ...car.meta,
      id: safeId,
      name: car.meta?.name?.trim() || 'Untitled Car',
      archetype: car.meta?.archetype || 'custom',
      stats: {
        maxSpeed: Number(car.meta?.stats?.maxSpeed) || 22,
        acceleration: Number(car.meta?.stats?.acceleration) || 35,
        turnSpeed: Number(car.meta?.stats?.turnSpeed) || 2.8,
        mass: Number(car.meta?.stats?.mass) || 1.0
      },
      collider: {
        size: car.meta?.collider?.size ?? [1.5, 1.4, 1.8],
        offset: car.meta?.collider?.offset ?? [0, 0.7, 0]
      },
      updatedAt: new Date().toISOString()
    }
  }

  const filePath = path.join(CARS_DIR, `${safeId}.json`)
  await fs.writeFile(filePath, JSON.stringify(updated, null, 2), 'utf-8')
  return updated
}

export async function deleteStoredCar(id: string): Promise<boolean> {
  await ensureCarsDir()
  const safeId = sanitizeId(id)
  const filePath = path.join(CARS_DIR, `${safeId}.json`)
  try {
    await fs.unlink(filePath)
    return true
  } catch {
    // Fallback: find file whose meta.id matches safeId
  }

  const entries = await fs.readdir(CARS_DIR)
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    try {
      const fullPath = path.join(CARS_DIR, entry)
      const raw = await fs.readFile(fullPath, 'utf-8')
      const data = JSON.parse(raw) as CarData
      if (data.meta?.id && sanitizeId(data.meta.id) === safeId) {
        await fs.unlink(fullPath)
        return true
      }
    } catch {
      // Skip malformed JSON files
    }
  }
  return false
}
