import { deleteStoredCar } from '../../utils/carStorage'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing car id'
    })
  }

  const deleted = await deleteStoredCar(id)
  return { deleted }
})
