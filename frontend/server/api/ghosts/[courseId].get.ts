import { sanitizeSpeedClass } from '../../../app/types/items'
import { getCourseGhosts } from '../../utils/ghostStorage'

export default defineEventHandler(async (event) => {
  const courseId = getRouterParam(event, 'courseId') || 'mario-circuit-prototype'
  const query = getQuery(event)
  const speedClass = sanitizeSpeedClass(query.speedClass)
  const mirrored = query.mirrored === 'true' || query.mirrored === '1'
  const ghostId = typeof query.ghostId === 'string' && query.ghostId.trim()
    ? query.ghostId.trim()
    : undefined

  return await getCourseGhosts(courseId, speedClass, mirrored, ghostId)
})
