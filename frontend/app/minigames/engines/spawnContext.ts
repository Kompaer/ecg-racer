/**
 * Extracts room anchors & arena geometry from any `CourseData` so every minigame
 * works seamlessly on our demo maps AND on any custom Track Editor maps!
 */
import type { CourseData } from '~/types/course'
import type { MinigameRoomZone, MinigameSpawnContext, Vec3 } from '../types'

export function extractMinigameSpawnContext(course: CourseData): MinigameSpawnContext {
  const rooms: MinigameRoomZone[] = []

  // Prefer named checkpoints as room anchors (the track creator places them in rooms/hallways)
  for (const cp of course.checkpoints) {
    const halfH = Math.max(0, (Math.abs(cp.transform.scale[1] || 2) - 1) * 0.5)
    const floorY = cp.transform.pos[1] - halfH
    const r = Math.max(2.6, Math.min(6.0, Math.max(Math.abs(cp.transform.scale[0] || 4), Math.abs(cp.transform.scale[2] || 4)) * 0.5))
    rooms.push({
      id: cp.id,
      name: cp.name || `Raum ${rooms.length + 1}`,
      center: [cp.transform.pos[0], floorY, cp.transform.pos[2]],
      radius: r
    })
  }

  // Fallback to item boxes or start positions if a map has fewer than 3 checkpoints
  if (rooms.length < 3) {
    for (const item of course.items) {
      rooms.push({
        id: `room-item-${item.id}`,
        name: item.name || `Zone ${rooms.length + 1}`,
        center: [item.transform.pos[0], Math.max(0, item.transform.pos[1] - 0.5), item.transform.pos[2]],
        radius: 3.5
      })
    }
  }

  if (rooms.length === 0) {
    const sp = course.start_pos[0]?.transform.pos ?? [0, 0, 0]
    const fallbackOffsets: Array<[string, number, number]> = [
      ['Foyer Mitte', 0, 0],
      ['Büro Nord', 0, -12],
      ['Büro Ost', 12, 0],
      ['Büro Süd', 0, 12],
      ['Büro West', -12, 0]
    ]
    fallbackOffsets.forEach(([name, ox, oz], i) => {
      rooms.push({
        id: `fallback-room-${i}`,
        name,
        center: [sp[0] + ox, sp[1], sp[2] + oz],
        radius: 3.5
      })
    })
  }

  // Estimate arena center & radius from start positions + floor colliders
  let sumX = 0
  let sumY = 0
  let sumZ = 0
  const spList = course.start_pos
  if (spList.length > 0) {
    for (const s of spList) {
      sumX += s.transform.pos[0]
      sumY += s.transform.pos[1]
      sumZ += s.transform.pos[2]
    }
    sumX /= spList.length
    sumY /= spList.length
    sumZ /= spList.length
  } else {
    sumX = rooms[0]!.center[0]
    sumY = rooms[0]!.center[1]
    sumZ = rooms[0]!.center[2]
  }

  // Detect primary floor collider radius for Sumo arena sizing
  let arenaRadius = 13.5
  let floorY = sumY
  const mainFloor = course.colliders.find(
    c => !c.isSensor && !c.outOfBounds && c.physics.surface === 'road'
  )
  if (mainFloor) {
    const sx = Math.abs(mainFloor.transform.scale[0] || 26)
    const sz = Math.abs(mainFloor.transform.scale[2] || 26)
    const sy = Math.abs(mainFloor.transform.scale[1] || 0.5)
    arenaRadius = Math.max(7, Math.min(22, Math.min(sx, sz) * 0.48))
    floorY = mainFloor.transform.pos[1] + sy * 0.5
    sumX = mainFloor.transform.pos[0]
    sumZ = mainFloor.transform.pos[2]
  }

  const arenaCenter: Vec3 = [sumX, floorY, sumZ]
  return {
    rooms,
    arenaCenter,
    arenaRadius,
    floorY
  }
}
