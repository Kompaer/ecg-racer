import { saveCourseGhost } from '../../utils/ghostStorage'

export default defineEventHandler(async (event) => {
  const courseId = getRouterParam(event, 'courseId') || 'mario-circuit-prototype'
  const body = await readBody<Record<string, unknown>>(event)

  return await saveCourseGhost({
    courseId,
    speedClass: body?.speedClass,
    mirrored: body?.mirrored,
    playerName: body?.playerName,
    kartId: body?.kartId,
    avatar: body?.avatar,
    timeMs: body?.timeMs,
    bestLapMs: body?.bestLapMs,
    frames: body?.frames
  })
})
