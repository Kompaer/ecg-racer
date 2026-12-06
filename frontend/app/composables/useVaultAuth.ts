import { useRequestFetch, useState } from '#imports'

export interface AuthStatusResponse {
  unlocked: boolean
  pinLength: number
}

export function useVaultAuth() {
  const unlocked = useState<boolean>('ecg_vault_unlocked', () => false)
  const pinLength = useState<number>('ecg_vault_pin_length', () => 4)
  const initialized = useState<boolean>('ecg_vault_initialized', () => false)

  const fetchAuthStatus = async (): Promise<AuthStatusResponse> => {
    try {
      const reqFetch = useRequestFetch()
      const res = await reqFetch<AuthStatusResponse>('/api/auth/status')
      unlocked.value = Boolean(res?.unlocked)
      pinLength.value = Math.max(1, Math.min(12, Number(res?.pinLength) || 4))
      initialized.value = true
      return { unlocked: unlocked.value, pinLength: pinLength.value }
    } catch {
      unlocked.value = false
      initialized.value = true
      return { unlocked: false, pinLength: pinLength.value }
    }
  }

  const verifyPin = async (pin: string): Promise<{ ok: boolean, message?: string }> => {
    try {
      await $fetch('/api/auth/verify', {
        method: 'POST',
        body: { pin }
      })
      return { ok: true }
    } catch (err: unknown) {
      const fetchErr = err as { data?: { statusMessage?: string }, statusMessage?: string }
      const message = fetchErr?.data?.statusMessage || fetchErr?.statusMessage || 'Falscher Code'
      return { ok: false, message }
    }
  }

  const markUnlocked = () => {
    unlocked.value = true
    initialized.value = true
  }

  const lockVault = async () => {
    try {
      await $fetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // Ignore network errors and lock locally anyway
    }
    unlocked.value = false
  }

  return {
    unlocked,
    pinLength,
    initialized,
    fetchAuthStatus,
    verifyPin,
    markUnlocked,
    lockVault
  }
}
