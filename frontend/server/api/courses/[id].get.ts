import { getStoredCourse } from '../../utils/courseStorage'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing course id'
    })
  }

  const course = await getStoredCourse(id)
  if (!course) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Course not found'
    })
  }

  return { course }
})
