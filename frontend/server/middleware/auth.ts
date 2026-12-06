import { isRequestUnlocked } from '../utils/authGate'

/**
 * Protects all gameplay, course, car, and leaderboard APIs until the vault
 * password cookie has been granted. Leaves `/api/auth/*` open for unlock checks.
 */
export default defineEventHandler((event) => {
  const path = event.path || ''
  if (!path.startsWith('/api/')) return
  if (path.startsWith('/api/auth/')) return
  if (path.startsWith('/api/_nuxt_icon')) return

  if (!isRequestUnlocked(event)) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Vault locked'
    })
  }
})
