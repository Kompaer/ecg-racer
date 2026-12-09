import crypto from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  applyAchievementEvent,
  mergeAchievementProfiles,
  normalizeProfileId
} from '../../app/types/achievements'
import type {
  AchievementDefinition,
  AchievementEventPayload,
  PlayerAchievementProfile
} from '../../app/types/achievements'

type H3EventLike = Parameters<typeof getCookie>[0]

export const PROFILE_COOKIE_NAME = 'ecg_racer_profile'
const PROFILE_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 365 // 1 year
const PROFILES_FILE = path.resolve(process.cwd(), 'server', 'data', 'achievement-profiles.json')
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // Unambiguous characters (no 0/O/1/I)

interface ProfileStoreData {
  version: 1
  profiles: Record<string, PlayerAchievementProfile>
}

// Serialize concurrent read-modify-write operations so simultaneous race events never overwrite each other
let writeQueue: Promise<unknown> = Promise.resolve()

function enqueueStorageOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn)
  writeQueue = next.then(() => undefined, () => undefined)
  return next
}

function generateProfileId(existing: Record<string, PlayerAchievementProfile>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(8)
    let raw = ''
    for (let i = 0; i < 8; i++) {
      raw += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length]
    }
    const candidate = `UDE-${raw.slice(0, 4)}-${raw.slice(4, 8)}`
    if (!existing[candidate]) return candidate
  }
  return `UDE-${Date.now().toString(36).toUpperCase().slice(-4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
}

function createEmptyProfile(profileId: string): PlayerAchievementProfile {
  const now = new Date().toISOString()
  return {
    profileId,
    createdAt: now,
    updatedAt: now,
    unlocked: {},
    stats: {},
    uniqueItemsUsed: [],
    avatarsPlayed: [],
    avatarsWon: [],
    avatarModeWins: []
  }
}

function sanitizeProfile(id: string, raw: Partial<PlayerAchievementProfile> | undefined): PlayerAchievementProfile {
  const now = new Date().toISOString()
  return {
    profileId: id,
    displayName: typeof raw?.displayName === 'string' ? raw.displayName : undefined,
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : now,
    unlocked: raw?.unlocked && typeof raw.unlocked === 'object' ? { ...raw.unlocked } : {},
    stats: raw?.stats && typeof raw.stats === 'object' ? { ...raw.stats } : {},
    uniqueItemsUsed: Array.isArray(raw?.uniqueItemsUsed) ? [...raw.uniqueItemsUsed] : [],
    avatarsPlayed: Array.isArray(raw?.avatarsPlayed) ? [...raw.avatarsPlayed] : [],
    avatarsWon: Array.isArray(raw?.avatarsWon) ? [...raw.avatarsWon] : [],
    avatarModeWins: Array.isArray(raw?.avatarModeWins) ? [...raw.avatarModeWins] : []
  }
}

async function readStore(): Promise<ProfileStoreData> {
  try {
    const raw = await fs.readFile(PROFILES_FILE, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<ProfileStoreData>
    const profiles: Record<string, PlayerAchievementProfile> = {}
    if (parsed.profiles && typeof parsed.profiles === 'object') {
      for (const [id, entry] of Object.entries(parsed.profiles)) {
        profiles[id] = sanitizeProfile(id, entry)
      }
    }
    return { version: 1, profiles }
  } catch {
    return { version: 1, profiles: {} }
  }
}

async function writeStore(store: ProfileStoreData): Promise<void> {
  await fs.mkdir(path.dirname(PROFILES_FILE), { recursive: true })
  const tmpPath = `${PROFILES_FILE}.tmp`
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf-8')
  await fs.rename(tmpPath, PROFILES_FILE)
}

export function setProfileCookie(event: H3EventLike, profileId: string): void {
  setCookie(event, PROFILE_COOKIE_NAME, profileId, {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PROFILE_COOKIE_MAX_AGE_SEC
  })
}

export function getCookieProfileId(event: H3EventLike): string | null {
  return normalizeProfileId(getCookie(event, PROFILE_COOKIE_NAME))
}

/**
 * Resolves the caller's profile from their cookie (creating & persisting a new Passport ID if absent).
 */
export async function getOrCreateProfileForEvent(
  event: H3EventLike,
  requestedProfileId?: string | null
): Promise<PlayerAchievementProfile> {
  return enqueueStorageOp(async () => {
    const store = await readStore()
    const normalizedReq = normalizeProfileId(requestedProfileId)
    const cookieId = getCookieProfileId(event)

    let targetId = normalizedReq ?? cookieId
    let dirty = false

    if (!targetId) {
      targetId = generateProfileId(store.profiles)
      store.profiles[targetId] = createEmptyProfile(targetId)
      dirty = true
    } else if (!store.profiles[targetId]) {
      store.profiles[targetId] = createEmptyProfile(targetId)
      dirty = true
    }

    if (dirty) {
      await writeStore(store)
    }

    // Always refresh/set cookie so the device remembers its Passport ID across sessions
    if (cookieId !== targetId) {
      setProfileCookie(event, targetId)
    }

    return store.profiles[targetId]!
  })
}

/**
 * Applies a gameplay/social achievement event to the caller's profile, persists updates,
 * and returns any newly unlocked achievements.
 */
export async function recordAchievementEventForEvent(
  event: H3EventLike,
  payload: AchievementEventPayload
): Promise<{ profile: PlayerAchievementProfile, newlyUnlocked: AchievementDefinition[] }> {
  return enqueueStorageOp(async () => {
    const store = await readStore()
    let profileId = getCookieProfileId(event)
    if (!profileId) {
      profileId = generateProfileId(store.profiles)
      setProfileCookie(event, profileId)
    }

    const profile = store.profiles[profileId] ?? createEmptyProfile(profileId)
    store.profiles[profileId] = profile

    const newlyUnlocked = applyAchievementEvent(profile, payload)
    await writeStore(store)

    return { profile, newlyUnlocked }
  })
}

/**
 * Switches the current device's cookie to a target Passport ID (for transferring across devices).
 * Optionally merges the current device's unlocked achievements & stats into the target profile.
 */
export async function switchProfileForEvent(
  event: H3EventLike,
  rawTargetCode: string,
  mergeCurrent = false
): Promise<{ profile: PlayerAchievementProfile, existed: boolean, merged: boolean }> {
  const targetId = normalizeProfileId(rawTargetCode)
  if (!targetId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid Passport Code format. Expected something like UDE-7K4M-9P2Q.'
    })
  }

  return enqueueStorageOp(async () => {
    const store = await readStore()
    const currentId = getCookieProfileId(event)
    const existed = Boolean(store.profiles[targetId])
    const targetProfile = store.profiles[targetId] ?? createEmptyProfile(targetId)
    store.profiles[targetId] = targetProfile

    let merged = false
    if (mergeCurrent && currentId && currentId !== targetId && store.profiles[currentId]) {
      mergeAchievementProfiles(targetProfile, store.profiles[currentId]!)
      merged = true
    }

    await writeStore(store)
    setProfileCookie(event, targetId)

    return { profile: targetProfile, existed, merged }
  })
}
