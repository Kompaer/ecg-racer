/**
 * Modular Registries for:
 * 1. Game Modes (Grand Prix, MMS-Klausur Tag, and easy future modes)
 * 2. Chaos Rules / Mutators (stackable match rules)
 * 3. Klausuraufsicht-Events (interactive live spectator voting polls)
 * 4. Campus AI Bot Personas
 *
 * Designed to be data-driven: adding a new Game Mode, Chaos Rule, or Spectator Event
 * starts by adding a single definition entry to its registry below.
 */

// ============================================================================
// 1. MODULAR GAME MODES
// ============================================================================
export type GameModeId =
  | 'grand_prix'
  | 'mms_klausur'
  | 'workday_begins'
  | 'achtung_security'
  | 'hiwi_delivery'
  | 'ects_jagd'
  | 'le_sumo'

export type ArenaMinigameModeId = Exclude<GameModeId, 'grand_prix' | 'mms_klausur'>

export interface GameModeDefinition {
  id: GameModeId
  name: string
  shortName: string
  subtitle: string
  description: string
  icon: string
  accent: string
  /** True for lap-based racing; false for timed survival / battle modes. */
  usesLaps: boolean
  /** True for the modular arena/room minigames powered by `MinigameArenaPlaytest`. */
  isArenaMinigame: boolean
  /** Match duration in seconds for timed modes (null for lap-based / elimination modes). */
  durationSec: number | null
  /** Minimum recommended racers (bots can fill automatically). */
  minRacersRecommended: number
  /** Whether Ghosts are eligible in solo play for this mode. */
  supportsGhost: boolean
  /** Friendly score unit label displayed on results & HUD (e.g. 'ECTS', 'Pkt', 'Deliveries'). */
  scoreUnit?: string
}

export const GAME_MODES: GameModeDefinition[] = [
  {
    id: 'grand_prix',
    name: 'Grand Prix',
    shortName: 'GP RACE',
    subtitle: 'Klassisches Campus-Rennen',
    description: 'Fahre alle Runden über den Campus — wer zuerst die Ziellinie kreuzt, holt den Pokal!',
    icon: 'i-lucide-flag',
    accent: '#ffd60a',
    usesLaps: true,
    isArenaMinigame: false,
    durationSec: null,
    minRacersRecommended: 1,
    supportsGhost: true
  },
  {
    id: 'mms_klausur',
    name: 'MMS-Klausur',
    shortName: 'MMS-TAG',
    subtitle: '90s Campus-Fangen (Drittversuch!)',
    description: 'Ein Fahrer trägt die glühende MMS-Klausur! Ramme Gegner, um sie abzugeben — wer am Ende am wenigsten Zeit damit hatte, besteht!',
    icon: 'i-lucide-flame',
    accent: '#ff2e63',
    usesLaps: false,
    isArenaMinigame: false,
    durationSec: 90,
    minRacersRecommended: 2,
    supportsGhost: false
  },
  {
    id: 'workday_begins',
    name: 'Workday Begins!',
    shortName: 'WORKDAY',
    subtitle: 'Büro-Stühlerücken um PC-Plätze',
    description: 'Driftet durchs Büro bis die Musik stoppt! Dann spawnen N−1 leuchtende PC-Arbeitsplätze — schnapp dir einen Platz und schubse Rivalen raus!',
    icon: 'i-lucide-monitor',
    accent: '#00e5ff',
    usesLaps: false,
    isArenaMinigame: true,
    durationSec: 150,
    minRacersRecommended: 2,
    supportsGhost: false,
    scoreUnit: 'Runden'
  },
  {
    id: 'achtung_security',
    name: 'Achtung! Security',
    shortName: 'SECURITY',
    subtitle: 'First-Person Security vs. Büro-Props',
    description: '1 Security-Guard patrouilliert in First-Person durch die Räume. Alle anderen tarnen sich als echte Bürostühle, Regale & Monitore — lass dich nicht schnappen!',
    icon: 'i-lucide-shield-alert',
    accent: '#f97316',
    usesLaps: false,
    isArenaMinigame: true,
    durationSec: 105,
    minRacersRecommended: 2,
    supportsGhost: false,
    scoreUnit: 'Überlebt'
  },
  {
    id: 'hiwi_delivery',
    name: 'HiWi des Monats',
    shortName: 'VISION PRO',
    subtitle: 'Apple Vision Pro & Prof-Sprechstunde',
    description: 'Schnapp dir die Apple Vision Pro für laufende Punkte! Gib sie während der 12s-Sprechstunde im Prof-Büro für +25 Jackpot ab — aber Vorsicht vor Diebstahl & Meetings!',
    icon: 'i-lucide-glasses',
    accent: '#38bdf8',
    usesLaps: false,
    isArenaMinigame: true,
    durationSec: 90,
    minRacersRecommended: 2,
    supportsGhost: false,
    scoreUnit: 'Pkt'
  },
  {
    id: 'ects_jagd',
    name: 'ECTS-Jagd',
    shortName: 'ECTS-JAGD',
    subtitle: '90s Campus-Credits & Bafög-Hotspots',
    description: 'Sammle silberne (1) & goldene (3) ECTS-Scheine in allen Räumen! Ramme Gegner für ECTS-Drops und nutze alle 25s den 2× Bafög-Hotspot!',
    icon: 'i-lucide-coins',
    accent: '#facc15',
    usesLaps: false,
    isArenaMinigame: true,
    durationSec: 90,
    minRacersRecommended: 2,
    supportsGhost: false,
    scoreUnit: 'ECTS'
  },
  {
    id: 'le_sumo',
    name: 'LE-Foyer Sumo',
    shortName: 'LE SUMO',
    subtitle: 'Schrumpfender Ring & Ramm-Knockout',
    description: 'Bürostuhl-Sumo auf der LE-Foyer-Plattform! Zünde den Rammbock-Dash, stoß alle Rivalen über die Kante und bleib in der schrumpfenden Brandschutz-Zone!',
    icon: 'i-lucide-swords',
    accent: '#4ade80',
    usesLaps: false,
    isArenaMinigame: true,
    durationSec: 90,
    minRacersRecommended: 2,
    supportsGhost: false,
    scoreUnit: 'KOs'
  }
]

const VALID_GAME_MODE_SET = new Set<string>(GAME_MODES.map(m => m.id))

export function getGameMode(id?: string | null): GameModeDefinition {
  return GAME_MODES.find(m => m.id === id) ?? GAME_MODES[0]!
}

export function isArenaMinigameMode(id?: string | null): id is ArenaMinigameModeId {
  return Boolean(GAME_MODES.find(m => m.id === id)?.isArenaMinigame)
}

export function sanitizeGameMode(value: unknown): GameModeId {
  if (typeof value === 'string' && VALID_GAME_MODE_SET.has(value)) {
    return value as GameModeId
  }
  return 'grand_prix'
}

// ============================================================================
// 2. MODULAR CHAOS RULES (STACKABLE LOBBY MUTATORS)
// ============================================================================
export type ChaosRuleId =
  | 'frantic_items'
  | 'low_gravity'
  | 'big_head'
  | 'fanta_frenzy'
  | 'hyper_drift'
  | 'no_brakes'

export interface ChaosRuleDefinition {
  id: ChaosRuleId
  name: string
  shortName: string
  description: string
  icon: string
  accent: string
}

export const CHAOS_RULES: ChaosRuleDefinition[] = [
  {
    id: 'frantic_items',
    name: 'Frantic Items',
    shortName: 'FRANTIC',
    description: 'Item-Boxen respawnen 2,5× schneller & droppen mehr Chaos-Items',
    icon: 'i-lucide-zap',
    accent: '#ffd60a'
  },
  {
    id: 'low_gravity',
    name: 'Moon Campus',
    shortName: 'LOW GRAV',
    description: 'Schwerelosigkeit im LE — riesige Sprünge & wilde Airtime',
    icon: 'i-lucide-moon',
    accent: '#00e5ff'
  },
  {
    id: 'big_head',
    name: 'Big Head Mode',
    shortName: 'BIG HEAD',
    description: '2× riesige Fahrer-Köpfe auf jedem Bürostuhl',
    icon: 'i-lucide-smile',
    accent: '#ff2e63'
  },
  {
    id: 'fanta_frenzy',
    name: 'Fanta-Frenzy',
    shortName: 'FANTA ONLY',
    description: 'Jede Item-Box spuckt deutsche gelbe Fanta-Flaschen aus',
    icon: 'i-lucide-cup-soda',
    accent: '#facc15'
  },
  {
    id: 'hyper_drift',
    name: 'Hyper Drift',
    shortName: 'HYPER DRIFT',
    description: 'Ultra-Turbos laden doppelt so schnell & geben Extrapower',
    icon: 'i-lucide-wind',
    accent: '#a855f7'
  },
  {
    id: 'no_brakes',
    name: 'Turbo-Overdrive',
    shortName: 'OVERDRIVE',
    description: 'Dauerhaft +18% Topspeed für alle Fahrer!',
    icon: 'i-lucide-gauge',
    accent: '#4ade80'
  }
]

const VALID_CHAOS_IDS = new Set<string>(CHAOS_RULES.map(r => r.id))

export function sanitizeChaosRules(value: unknown): ChaosRuleId[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<ChaosRuleId>()
  for (const raw of value) {
    if (typeof raw === 'string' && VALID_CHAOS_IDS.has(raw)) {
      seen.add(raw as ChaosRuleId)
    }
  }
  return Array.from(seen)
}

export interface ResolvedChaosModifiers {
  franticItems: boolean
  lowGravity: boolean
  bigHead: boolean
  fantaFrenzy: boolean
  hyperDrift: boolean
  noBrakes: boolean
  gravityMultiplier: number
  itemRespawnMultiplier: number
  speedMultiplier: number
  miniTurboBonusMultiplier: number
  avatarHeadScale: number
}

export function resolveChaosModifiers(rules?: ChaosRuleId[] | null): ResolvedChaosModifiers {
  const set = new Set<ChaosRuleId>(rules || [])
  const franticItems = set.has('frantic_items')
  const lowGravity = set.has('low_gravity')
  const bigHead = set.has('big_head')
  const fantaFrenzy = set.has('fanta_frenzy')
  const hyperDrift = set.has('hyper_drift')
  const noBrakes = set.has('no_brakes')
  return {
    franticItems,
    lowGravity,
    bigHead,
    fantaFrenzy,
    hyperDrift,
    noBrakes,
    gravityMultiplier: lowGravity ? 0.44 : 1,
    itemRespawnMultiplier: franticItems ? 0.4 : 1,
    speedMultiplier: noBrakes ? 1.18 : 1,
    miniTurboBonusMultiplier: hyperDrift ? 1.32 : 1,
    avatarHeadScale: bigHead ? 2.15 : 1
  }
}

// ============================================================================
// 3. MODULAR SPECTATOR VOTING — KLAUSURAUFSICHT-EVENTS
// ============================================================================
export type KlausuraufsichtEventId =
  | 'randomize_items'
  | 'taeuschungsversuch'
  | 'fanta_rain'
  | 'nachschreibetermin'
  | 'feueralarm_le'
  | 'eduroam_ausfall'

export interface KlausuraufsichtEventDefinition {
  id: KlausuraufsichtEventId
  name: string
  shortLabel: string
  description: string
  icon: string
  accent: string
  /** Announcement shown in the lower-center event feed when executed. */
  announcement: string
}

export const KLAUSURAUFSICHT_EVENTS: KlausuraufsichtEventDefinition[] = [
  {
    id: 'randomize_items',
    name: 'Formelblatt-Tausch',
    shortLabel: 'ITEMS MIXEN',
    description: 'Würfelt die Items ALLER Fahrer sofort neu (auch leere Slots!)',
    icon: 'i-lucide-shuffle',
    accent: '#00e5ff',
    announcement: 'KLAUSURAUFSICHT: Formelblatt-Tausch — ALLE Items wurden neu gewürfelt!'
  },
  {
    id: 'taeuschungsversuch',
    name: 'Täuschungsversuch!',
    shortLabel: 'PLATZ 1 STOP',
    description: 'Stoppt Platz 1 für 3 Sekunden wegen unerlaubter Hilfsmittel!',
    icon: 'i-lucide-octagon-alert',
    accent: '#ff2e63',
    announcement: 'TÄUSCHUNGSVERSUCH! Platz 1 ({leader}) muss 3 Sekunden bei der Aufsicht warten!'
  },
  {
    id: 'fanta_rain',
    name: 'Mensa-Fanta-Regen',
    shortLabel: 'FANTA-REGEN',
    description: 'Wirft sofort 4 gelbe Fanta-Flaschen vor die Spitze auf die Bahn!',
    icon: 'i-lucide-cup-soda',
    accent: '#facc15',
    announcement: 'KLAUSURAUFSICHT: Mensa-Fanta-Regen — Vorsicht, 4 Flaschen auf der Strecke!'
  },
  {
    id: 'nachschreibetermin',
    name: 'Nachschreibetermin',
    shortLabel: 'TURBO LETZTER',
    description: 'Schenkt dem letzten Platz eine sofortige Kaffee-Flatrate!',
    icon: 'i-lucide-coffee',
    accent: '#4ade80',
    announcement: 'NACHSCHREIBETERMIN! {last} bekommt eine Gratis-Kaffee-Flatrate zum Aufholen!'
  },
  {
    id: 'feueralarm_le',
    name: 'Feueralarm in Gebäude LE',
    shortLabel: 'PROJEKTOR ALL',
    description: 'Alle Fahrer werden kurz vom Overhead-Notlicht geblendet!',
    icon: 'i-lucide-siren',
    accent: '#f97316',
    announcement: 'FEUERALARM IN GEBÄUDE LE! Alle Overhead-Notleuchten gehen an!'
  },
  {
    id: 'eduroam_ausfall',
    name: 'Eduroam-Totalausfall',
    shortLabel: 'WI-FI LAG',
    description: 'Die Top 2 Fahrer bekommen 2,5s fiesen Eduroam-WLAN-Lag!',
    icon: 'i-lucide-wifi-off',
    accent: '#a855f7',
    announcement: 'EDUROAM-AUSFALL! {leader} verliert kurz die Campus-WLAN-Verbindung!'
  }
]

export function getKlausuraufsichtEvent(id: string): KlausuraufsichtEventDefinition | null {
  return KLAUSURAUFSICHT_EVENTS.find(e => e.id === id) ?? null
}

export interface KlausuraufsichtPollOption {
  eventId: KlausuraufsichtEventId
  votes: number
}

export interface KlausuraufsichtPollState {
  pollId: string
  options: KlausuraufsichtPollOption[]
  /** Epoch timestamp when this poll closes and executes the winning event. */
  closesAtEpochMs: number
  /** Remaining ms computed by server at broadcast time (avoids clock skew). */
  remainingMs: number
  /** Map of voterPeerId -> chosen eventId so each spectator knows their vote. */
  votesByPeerId: Record<string, KlausuraufsichtEventId>
}

export interface KlausuraufsichtTriggerPayload {
  pollId: string
  eventId: KlausuraufsichtEventId
  leaderId?: string | null
  leaderName?: string | null
  lastId?: string | null
  lastName?: string | null
  targetIds?: string[]
  announcement: string
  durationSec?: number
}

// ============================================================================
// 4. MMS-KLAUSUR (CAMPUS TAG) STATE
// ============================================================================
export interface MmsKlausurState {
  /** Player currently holding the burning MMS-Klausur exam bomb. */
  holderId: string | null
  /** Remaining match duration in milliseconds. */
  remainingMs: number
  /** Remaining fuse countdown before current holder takes an explosion penalty (ms). */
  fuseRemainingMs: number
  /** Accumulated hold time (ms) per playerId — LOWER is better! */
  holdTimeByPlayerId: Record<string, number>
  /** Last pass timestamp to enforce brief pass immunity. */
  lastPassAtEpochMs: number
}

// ============================================================================
// 5. CAMPUS AI BOT PERSONAS
// ============================================================================
export interface AiBotPreset {
  name: string
  faceId: string
  suitComboId: string
  kartId: string
  /** Skill factor 0.86..1.04 for natural pack spread. */
  skill: number
}

export const AI_BOT_PRESETS: AiBotPreset[] = [
  { name: 'Prof. Dr. Drift', faceId: 'richard', suitComboId: 'ocean', kartId: 'office-chair', skill: 0.99 },
  { name: 'LE-Hausmeister', faceId: 'lars', suitComboId: 'gold-rush', kartId: 'shelf', skill: 0.95 },
  { name: 'Bafög-Bot', faceId: 'marius', suitComboId: 'mint', kartId: 'office-chair', skill: 0.92 },
  { name: 'HISinOne-KI', faceId: 'sophia', suitComboId: 'royal', kartId: 'shelf', skill: 1.02 },
  { name: 'Mensa-Bot 3000', faceId: 'vera', suitComboId: 'lava', kartId: 'office-chair', skill: 0.89 },
  { name: 'Bib-Nachteule', faceId: 'julius', suitComboId: 'toxic', kartId: 'shelf', skill: 0.96 }
]
