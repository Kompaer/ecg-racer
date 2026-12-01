import { readLeaderboard } from '../utils/leaderboardStorage'

export default defineEventHandler(async () => {
  return await readLeaderboard()
})
