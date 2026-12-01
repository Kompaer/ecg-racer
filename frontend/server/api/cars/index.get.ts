import { listStoredCars } from '../../utils/carStorage'

export default defineEventHandler(async () => {
  const cars = await listStoredCars()
  return { cars }
})
