import { getSessionsSummary } from '../utils/gameRooms'

export default defineEventHandler(() => {
  return {
    sessions: getSessionsSummary()
  }
})
