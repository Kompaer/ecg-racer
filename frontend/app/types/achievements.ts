import rawAchievementsData from '../data/achievements.json' with { type: 'json' }

export type AchievementDifficulty = 'easy' | 'medium' | 'hard' | 'legend'

export type AchievementCategory =
  | 'race'
  | 'mms_klausur'
  | 'workday_begins'
  | 'achtung_security'
  | 'hiwi_delivery'
  | 'ects_jagd'
  | 'le_sumo'
  | 'social'

export interface AchievementDefinition {
  id: string
  title: string
  description: string
  category: AchievementCategory
  difficulty: AchievementDifficulty
  points: number
  /** Hex accent color (editable in achievements.json) */
  color: string
  /** Lucide icon name, e.g. "i-lucide-trophy" (used when image is empty or fails to load) */
  icon: string
  /** Optional path to a custom .png/.webp/.jpg in public/, e.g. "/images/achievements/win.png" */
  image?: string
  /** Optional cumulative stat key for progress bars */
  statKey?: string
  /** Optional target count (defaults to 1) */
  target?: number
  /** If true, description stays hidden until unlocked */
  secret?: boolean
}

export interface AchievementUnlockRecord {
  unlockedAt: string
}

export interface PlayerAchievementProfile {
  /** Human-readable shareable Passport ID (stored in cookie, e.g. "UDE-7K4M-9P2Q") */
  profileId: string
  /** Last seen driver name for convenience when transferring devices */
  displayName?: string
  createdAt: string
  updatedAt: string
  unlocked: Record<string, AchievementUnlockRecord>
  /** Cumulative numeric counters (e.g. racesFinished, racesWon, ultraTurbos, itemsUsed, ...) */
  stats: Record<string, number>
  /** Unique item IDs ever used (for the "Campus-Arsenal komplett" achievement) */
  uniqueItemsUsed: string[]
  /** Unique avatar faceIds played in valid (>=2 participants) rounds ("Who am I?") */
  avatarsPlayed: string[]
  /** Unique avatar faceIds with at least 1 win ("We are Awesome") */
  avatarsWon: string[]
  /** Unique "faceId::gameMode" win keys ("This is getting out of Hand") */
  avatarModeWins: string[]
}

/**
 * In-round achievement events require at least 2 participants (another player or AI bot)
 * so players cannot cheese achievements by driving alone in an empty round.
 */
export const IN_ROUND_EVENT_TYPES = new Set<AchievementEventType>([
  'race_finish',
  'drift_turbo',
  'item_used',
  'rammbock_hit',
  'fanta_slip',
  'unstuck_used',
  'top_speed',
  'kaffee_flatrate_spree',
  'puddle_drift',
  'mms_pass',
  'mms_finish',
  'minigame_finish'
])

const CANONICAL_AVATAR_IDS = new Set([
  'anastasia',
  'marius',
  'julius',
  'vera',
  'sophia',
  'richard',
  'lars',
  'david'
])

const CANONICAL_GAME_MODES = new Set([
  'grand_prix',
  'mms_klausur',
  'workday_begins',
  'achtung_security',
  'hiwi_delivery',
  'ects_jagd',
  'le_sumo'
])

export function normalizeAchievementGameMode(raw?: string | null): string | null {
  if (!raw) return null
  const normalized = raw === 'race' ? 'grand_prix' : raw
  return CANONICAL_GAME_MODES.has(normalized) ? normalized : null
}

export type AchievementEventType =
  | 'race_finish'
  | 'drift_turbo'
  | 'item_used'
  | 'rammbock_hit'
  | 'fanta_slip'
  | 'unstuck_used'
  | 'top_speed'
  | 'kaffee_flatrate_spree'
  | 'puddle_drift'
  | 'mms_pass'
  | 'mms_finish'
  | 'minigame_finish'
  | 'lobby_chat'
  | 'lobby_honk'
  | 'spectator_vote'
  | 'music_changed'
  | 'splitscreen_started'

export interface AchievementEventPayload {
  type: AchievementEventType
  displayName?: string
  /** Total active racers/players + AI bots in this round (in-round events require >= 2!). */
  participantCount?: number
  /** Avatar faceId used by the player in this round (for Who am I? / We are Awesome / This is getting out of Hand). */
  faceId?: string
  // Racing fields
  position?: number
  finished?: boolean
  speedClass?: '50cc' | '100cc' | '200cc'
  mirrored?: boolean
  chaosRuleCount?: number
  kartId?: string
  cleanRun?: boolean
  beatGhost?: boolean
  /** True when player swapped from last place to 1st with VR-Teleport within 5s of finish! */
  vrLastToFirstClutch?: boolean
  /** Margin in ms ahead of 2nd place when finishing 1st */
  winMarginMs?: number | null
  /** Number of Rammbock hits landed during this race */
  raceRammbockHits?: number
  /** Number of Fanta slips suffered during this race */
  raceFantaSlips?: number
  /** Survived Eduroam-Lag or Klausuren-Stapel during this race */
  hitByEduroam?: boolean
  hitByKlausuren?: boolean
  // Drift / Speed / Item fields
  driftTier?: 1 | 2 | 3
  itemId?: string
  speedKmh?: number
  kaffeeSpamsInBurst?: number
  // MMS fields
  mmsHoldMs?: number
  // Minigame fields
  gameMode?: string
  won?: boolean
  role?: 'guard' | 'hider'
  score?: number
  koCount?: number
  /** Security Guard: number of hidden players caught within 60 seconds */
  securityCaughtWithin60s?: number
  /** HiWi: cumulative ms holding Apple Vision Pro + number of deliveries to Prof */
  hiwiHoldMs?: number
  hiwiMatchDurationMs?: number
  hiwiDeliveries?: number
  /** Sumo: number of rounds in which this player was the VERY FIRST eliminated */
  sumoFirstOutRounds?: number
}

export interface AchievementCategoryMeta {
  id: AchievementCategory
  label: string
  icon: string
  color: string
}

export const ACHIEVEMENT_CATEGORIES: AchievementCategoryMeta[] = [
  { id: 'race', label: 'Grand Prix', icon: 'i-lucide-flag', color: '#ffd60a' },
  { id: 'mms_klausur', label: 'MMS-Klausur', icon: 'i-lucide-flame', color: '#ff2e63' },
  { id: 'workday_begins', label: 'Workday', icon: 'i-lucide-monitor', color: '#38bdf8' },
  { id: 'achtung_security', label: 'Security', icon: 'i-lucide-flashlight', color: '#f97316' },
  { id: 'hiwi_delivery', label: 'HiWi', icon: 'i-lucide-glasses', color: '#00e5ff' },
  { id: 'ects_jagd', label: 'ECTS-Jagd', icon: 'i-lucide-graduation-cap', color: '#4ade80' },
  { id: 'le_sumo', label: 'LE Sumo', icon: 'i-lucide-swords', color: '#ef4444' },
  { id: 'social', label: 'Campus Life', icon: 'i-lucide-sparkles', color: '#a855f7' }
]

export const DIFFICULTY_META: Record<
  AchievementDifficulty,
  { label: string, bg: string, text: string, border: string }
> = {
  easy: { label: 'EASY', bg: '#14532d', text: '#86efac', border: '#22c55e' },
  medium: { label: 'MEDIUM', bg: '#1e3a8a', text: '#93c5fd', border: '#38bdf8' },
  hard: { label: 'HARD', bg: '#581c87', text: '#e9d5ff', border: '#c084fc' },
  legend: { label: 'LEGEND', bg: '#78350f', text: '#fde047', border: '#ffd60a' }
}

export function getAchievementsCatalog(): AchievementDefinition[] {
  const list = (rawAchievementsData as { achievements?: AchievementDefinition[] }).achievements
  return Array.isArray(list) ? list : []
}

export function getAchievementById(id: string): AchievementDefinition | undefined {
  return getAchievementsCatalog().find(a => a.id === id)
}

/**
 * Normalizes a shareable Profile / Passport ID (e.g. "ude-7k4m-9p2q" -> "UDE-7K4M-9P2Q").
 * Returns null if the code format is invalid.
 */
export function normalizeProfileId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().toUpperCase()
  if (!trimmed || /[^A-Z0-9-]/.test(trimmed)) return null
  if (/^UDE-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(trimmed)) {
    return trimmed
  }
  if (/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(trimmed)) {
    return `UDE-${trimmed}`
  }
  if (/^UDE[A-Z0-9]{8}$/.test(trimmed)) {
    return `UDE-${trimmed.slice(3, 7)}-${trimmed.slice(7, 11)}`
  }
  if (/^[A-Z0-9]{8}$/.test(trimmed)) {
    return `UDE-${trimmed.slice(0, 4)}-${trimmed.slice(4, 8)}`
  }
  return null
}

/**
 * Pure achievement evaluation engine shared by server persistence & automated tests!
 * Mutates `profile` in-place and returns the list of newly unlocked achievement definitions.
 */
export function applyAchievementEvent(
  profile: PlayerAchievementProfile,
  payload: AchievementEventPayload,
  nowIso: string = new Date().toISOString()
): AchievementDefinition[] {
  // Enforce anti-solo rule: in-round achievements require at least 1 other player or bot!
  if (IN_ROUND_EVENT_TYPES.has(payload.type) && (payload.participantCount ?? 0) < 2) {
    return []
  }

  // Ensure roster arrays exist on legacy stored profiles
  if (!Array.isArray(profile.avatarsPlayed)) profile.avatarsPlayed = []
  if (!Array.isArray(profile.avatarsWon)) profile.avatarsWon = []
  if (!Array.isArray(profile.avatarModeWins)) profile.avatarModeWins = []

  const catalog = getAchievementsCatalog()
  const newlyUnlockedIds: string[] = []

  if (payload.displayName && payload.displayName.trim()) {
    profile.displayName = payload.displayName.trim().slice(0, 24)
  }

  const recordAvatarRoster = (modeRaw: string | null | undefined, won: boolean) => {
    const face = payload.faceId?.trim().toLowerCase()
    if (!face || !CANONICAL_AVATAR_IDS.has(face)) return
    if (!profile.avatarsPlayed.includes(face)) {
      profile.avatarsPlayed.push(face)
    }
    profile.stats.avatarsPlayedCount = profile.avatarsPlayed.length

    if (won) {
      if (!profile.avatarsWon.includes(face)) {
        profile.avatarsWon.push(face)
      }
      profile.stats.avatarsWonCount = profile.avatarsWon.length

      const mode = normalizeAchievementGameMode(modeRaw)
      if (mode) {
        const pairKey = `${face}::${mode}`
        if (!profile.avatarModeWins.includes(pairKey)) {
          profile.avatarModeWins.push(pairKey)
        }
        profile.stats.avatarModeWinsCount = profile.avatarModeWins.length
      }
    }
  }

  const incStat = (key: string, amount = 1) => {
    profile.stats[key] = (profile.stats[key] ?? 0) + amount
  }

  const unlock = (id: string) => {
    if (profile.unlocked[id]) return
    const def = catalog.find(a => a.id === id)
    if (!def) return
    profile.unlocked[id] = { unlockedAt: nowIso }
    newlyUnlockedIds.push(id)
  }

  switch (payload.type) {
    case 'race_finish': {
      recordAvatarRoster('grand_prix', Boolean(payload.finished && payload.position === 1))
      if (payload.finished) {
        incStat('racesFinished', 1)
        if (payload.position === 1) {
          incStat('racesWon', 1)
          if (payload.speedClass === '200cc') unlock('race_200cc_win')
          if (payload.mirrored) unlock('race_mirror_win')
          if (payload.speedClass === '200cc' && payload.mirrored) {
            unlock('race_200cc_mirror_legend')
          }
          if ((payload.chaosRuleCount ?? 0) >= 1) unlock('race_chaos_win')
          if (payload.kartId === 'shelf') unlock('race_shelf_win')
          if (payload.cleanRun) unlock('race_clean_win')
          if (payload.vrLastToFirstClutch) unlock('race_vr_clutch_win')
          if (typeof payload.winMarginMs === 'number' && payload.winMarginMs >= 0 && payload.winMarginMs < 500) {
            unlock('race_photo_finish')
          }
          if (payload.hitByEduroam) unlock('race_win_despite_eduroam')
          if (payload.hitByKlausuren) unlock('race_win_despite_klausuren')
        }
        if (typeof payload.position === 'number' && payload.position >= 1 && payload.position <= 3) {
          incStat('racePodiums', 1)
        }
        if (payload.beatGhost) {
          unlock('race_ghost_beater')
        }
      }
      if ((payload.raceRammbockHits ?? 0) >= 3) unlock('race_rammbock_spree')
      if ((payload.raceFantaSlips ?? 0) >= 3) unlock('race_fanta_magnet')
      break
    }

    case 'drift_turbo': {
      incStat('miniTurbos', 1)
      if (payload.driftTier === 3) {
        incStat('ultraTurbos', 1)
      }
      break
    }

    case 'item_used': {
      incStat('itemsUsed', 1)
      if (payload.itemId) {
        if (!profile.uniqueItemsUsed.includes(payload.itemId)) {
          profile.uniqueItemsUsed.push(payload.itemId)
        }
        profile.stats.uniqueItemsCount = profile.uniqueItemsUsed.length
        if (payload.itemId === 'mushroom' || payload.itemId === 'kaffee_flatrate') {
          incStat('coffeeBoosts', 1)
        }
        if (payload.itemId === 'overhead_projector') {
          incStat('projectorUses', 1)
        }
      }
      break
    }

    case 'rammbock_hit': {
      incStat('rammbockHits', 1)
      if ((payload.raceRammbockHits ?? 0) >= 3) unlock('race_rammbock_spree')
      break
    }

    case 'fanta_slip': {
      incStat('fantaSlips', 1)
      unlock('race_fanta_slip')
      if ((payload.raceFantaSlips ?? 0) >= 3) unlock('race_fanta_magnet')
      break
    }

    case 'unstuck_used': {
      incStat('unstuckCount', 1)
      unlock('race_unstuck_secret')
      break
    }

    case 'top_speed': {
      const spd = Math.round(payload.speedKmh ?? 0)
      if (spd > (profile.stats.maxSpeedKmh ?? 0)) {
        profile.stats.maxSpeedKmh = spd
      }
      if (spd >= 110) {
        unlock('race_speed_demon')
      }
      break
    }

    case 'kaffee_flatrate_spree': {
      if ((payload.kaffeeSpamsInBurst ?? 0) >= 5) {
        unlock('race_kaffee_flatrate_5')
      }
      break
    }

    case 'puddle_drift': {
      unlock('race_puddle_surfer')
      break
    }

    case 'mms_pass': {
      incStat('mmsPasses', 1)
      break
    }

    case 'mms_finish': {
      recordAvatarRoster('mms_klausur', Boolean(payload.won))
      if (payload.won) {
        incStat('mmsWins', 1)
        if (typeof payload.mmsHoldMs === 'number' && payload.mmsHoldMs < 3000) {
          unlock('mms_untouchable')
        }
      }
      break
    }

    case 'minigame_finish': {
      const mode = payload.gameMode
      recordAvatarRoster(mode, Boolean(payload.won))
      if (mode === 'workday_begins' && payload.won) {
        incStat('workdayWins', 1)
      } else if (mode === 'achtung_security') {
        if (payload.role === 'guard' && (payload.securityCaughtWithin60s ?? 0) >= 4) {
          unlock('security_speedrun_4')
        }
        if (payload.won) {
          if (payload.role === 'guard') unlock('security_guard_sweep')
          else unlock('security_stealth_win')
        }
      } else if (mode === 'hiwi_delivery') {
        const matchDur = payload.hiwiMatchDurationMs ?? 90_000
        if ((payload.hiwiHoldMs ?? 0) >= matchDur * 0.5 && (payload.hiwiDeliveries ?? 0) === 0) {
          unlock('hiwi_its_mine_now')
        }
        if (payload.won) incStat('hiwiWins', 1)
      } else if (mode === 'ects_jagd') {
        const sc = payload.score ?? 0
        if (sc >= 30) unlock('ects_30_single')
        if (sc >= 180) unlock('ects_180_bachelor')
        if (sc >= 300) unlock('ects_300_master')
        if (payload.won) incStat('ectsWins', 1)
      } else if (mode === 'le_sumo') {
        if ((payload.koCount ?? 0) >= 3) unlock('sumo_3_kos')
        if ((payload.sumoFirstOutRounds ?? 0) >= 3) unlock('sumo_first_out_loser')
        if (payload.won) incStat('sumoWins', 1)
      }
      break
    }

    case 'lobby_chat': {
      incStat('lobbyChats', 1)
      unlock('social_chat')
      break
    }

    case 'lobby_honk': {
      incStat('lobbyHonks', 1)
      unlock('social_honk')
      break
    }

    case 'spectator_vote': {
      incStat('spectatorVotes', 1)
      unlock('social_spectator_vote')
      break
    }

    case 'music_changed': {
      incStat('musicTrackChanges', 1)
      break
    }

    case 'splitscreen_started': {
      unlock('social_splitscreen_play')
      break
    }
  }

  // Evaluate all stat-threshold achievements automatically (including meta "unlockedTotal")
  for (const def of catalog) {
    if (profile.unlocked[def.id]) continue
    if (!def.statKey || def.statKey === 'unlockedTotal') continue
    const target = def.target ?? 1
    if ((profile.stats[def.statKey] ?? 0) >= target) {
      unlock(def.id)
    }
  }

  // Update meta counter `unlockedTotal` and check meta achievements (e.g. Campus-Allrounder)
  profile.stats.unlockedTotal = Object.keys(profile.unlocked).length
  for (const def of catalog) {
    if (profile.unlocked[def.id]) continue
    if (def.statKey !== 'unlockedTotal') continue
    const target = def.target ?? 15
    if (profile.stats.unlockedTotal >= target) {
      unlock(def.id)
      profile.stats.unlockedTotal = Object.keys(profile.unlocked).length
    }
  }

  profile.updatedAt = nowIso
  return newlyUnlockedIds
    .map(id => catalog.find(a => a.id === id))
    .filter((a): a is AchievementDefinition => Boolean(a))
}

/**
 * Merges unlocks & stats from `source` into `target` (keeps earliest unlock dates & max stats).
 */
export function mergeAchievementProfiles(
  target: PlayerAchievementProfile,
  source: PlayerAchievementProfile
): PlayerAchievementProfile {
  for (const [id, rec] of Object.entries(source.unlocked)) {
    const existing = target.unlocked[id]
    if (!existing || rec.unlockedAt < existing.unlockedAt) {
      target.unlocked[id] = { unlockedAt: rec.unlockedAt }
    }
  }
  for (const [k, v] of Object.entries(source.stats)) {
    target.stats[k] = Math.max(target.stats[k] ?? 0, v)
  }
  if (!Array.isArray(target.avatarsPlayed)) target.avatarsPlayed = []
  if (!Array.isArray(target.avatarsWon)) target.avatarsWon = []
  if (!Array.isArray(target.avatarModeWins)) target.avatarModeWins = []

  for (const item of source.uniqueItemsUsed ?? []) {
    if (!target.uniqueItemsUsed.includes(item)) {
      target.uniqueItemsUsed.push(item)
    }
  }
  for (const face of source.avatarsPlayed ?? []) {
    if (!target.avatarsPlayed.includes(face)) {
      target.avatarsPlayed.push(face)
    }
  }
  for (const face of source.avatarsWon ?? []) {
    if (!target.avatarsWon.includes(face)) {
      target.avatarsWon.push(face)
    }
  }
  for (const pair of source.avatarModeWins ?? []) {
    if (!target.avatarModeWins.includes(pair)) {
      target.avatarModeWins.push(pair)
    }
  }
  target.stats.uniqueItemsCount = target.uniqueItemsUsed.length
  target.stats.avatarsPlayedCount = target.avatarsPlayed.length
  target.stats.avatarsWonCount = target.avatarsWon.length
  target.stats.avatarModeWinsCount = target.avatarModeWins.length
  target.stats.unlockedTotal = Object.keys(target.unlocked).length
  if (!target.displayName && source.displayName) {
    target.displayName = source.displayName
  }
  target.updatedAt = new Date().toISOString()
  return target
}
