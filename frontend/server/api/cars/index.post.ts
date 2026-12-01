import type { CarData } from '../../../app/types/car'
import { saveStoredCar } from '../../utils/carStorage'

export default defineEventHandler(async (event) => {
  const body = await readBody<CarData>(event)
  if (!body || typeof body !== 'object') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid car payload'
    })
  }
  const saved = await saveStoredCar(body)
  return { car: saved }
})
