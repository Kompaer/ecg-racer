import { getOrCreateProfileForEvent } from '../../utils/achievementStorage'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const requestedProfile = typeof query.profile === 'string' ? query.profile : null
  const profile = await getOrCreateProfileForEvent(event, requestedProfile)
  return { profile }
})
