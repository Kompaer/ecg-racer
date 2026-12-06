import { FIXED_PIN_LENGTH, isRequestUnlocked } from '../../utils/authGate'

export default defineEventHandler((event) => {
  const unlocked = isRequestUnlocked(event)
  return {
    unlocked,
    pinLength: FIXED_PIN_LENGTH
  }
})
