import { getConfiguredPassword, isRequestUnlocked } from '../../utils/authGate'

export default defineEventHandler((event) => {
  const unlocked = isRequestUnlocked(event)
  const password = getConfiguredPassword()
  return {
    unlocked,
    pinLength: Math.max(4, password.length)
  }
})
