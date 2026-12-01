import { deleteStoredCourse } from '../../utils/courseStorage'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing course id'
    })
  }

  const deleted = await deleteStoredCourse(id)
  return { deleted }
})
