import { grantAuthCookie, verifyAccessPassword } from '../../utils/authGate'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ pin?: string, password?: string }>(event).catch(() => null)
  const submitted = typeof body?.pin === 'string'
    ? body.pin
    : typeof body?.password === 'string'
      ? body.password
      : ''

  if (!submitted || !verifyAccessPassword(submitted)) {
    // Small pacing delay for brute-force resistance & suspenseful keypad feel
    await new Promise(resolve => setTimeout(resolve, 260))
    throw createError({
      statusCode: 401,
      statusMessage: 'Falscher Code'
    })
  }

  grantAuthCookie(event)
  return { ok: true }
})
