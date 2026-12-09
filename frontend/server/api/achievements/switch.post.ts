import { switchProfileForEvent } from '../../utils/achievementStorage'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ profileId?: string, mergeCurrent?: boolean }>(event)
  if (!body?.profileId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing profileId'
    })
  }
  return switchProfileForEvent(event, body.profileId, Boolean(body.mergeCurrent))
})
