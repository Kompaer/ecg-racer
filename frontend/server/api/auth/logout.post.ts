import { clearAuthCookie } from '../../utils/authGate'

export default defineEventHandler((event) => {
  clearAuthCookie(event)
  return { ok: true }
})
