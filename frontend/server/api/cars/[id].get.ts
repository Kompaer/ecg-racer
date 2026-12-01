import { getStoredCar } from '../../utils/carStorage'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing car id'
    })
  }

  const car = await getStoredCar(id)
  if (!car) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Car not found'
    })
  }

  return { car }
})
