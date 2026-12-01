import type { CourseData } from '../../../app/types/course'
import { saveStoredCourse } from '../../utils/courseStorage'

export default defineEventHandler(async (event) => {
  const body = await readBody<CourseData>(event)
  if (!body || typeof body !== 'object') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid course payload'
    })
  }
  const saved = await saveStoredCourse(body)
  return { course: saved }
})
