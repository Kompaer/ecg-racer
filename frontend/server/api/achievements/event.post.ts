import type { AchievementEventPayload } from '../../../app/types/achievements'
import { recordAchievementEventForEvent } from '../../utils/achievementStorage'

export default defineEventHandler(async (event) => {
  const body = await readBody<AchievementEventPayload>(event)
  if (!body || typeof body.type !== 'string') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing achievement event type'
    })
  }
  return recordAchievementEventForEvent(event, body)
})
