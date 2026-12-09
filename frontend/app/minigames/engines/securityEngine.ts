/**
 * Minigame Engine 2: "Achtung! Security" (First-Person Security vs. Full-Scale Office Props)
 *
 * - 1 Security Guard (`guardId`) walks in First-Person using `security-dude.glb` (Idle / Walk / Grab).
 * - All other players transform into full-scale realistic office props (`office_chair`, `shelf`,
 *   `pc_monitor`, `archive_box` — NEVER tiny karts!) so they blend into real office rooms.
 * - Phase 1 (`hide`, 15s): Guard is blindfolded & frozen (in local splitscreen, Guard's quadrant
 *   shows a full-opacity "WEGSCHAUEN!" blackout curtain until Hide Phase ends!). Hiders scatter,
 *   cycle props, and lock/freeze motionless.
 * - Phase 2 (`seek`, 85s): Guard patrols and triggers GRAB (`security_grab`) in a 3.3m forward cone.
 *   Catching a prop eliminates them; grabbing empty air triggers a brief 0.9s miss-stun!
 * - Every 15s, an uncaught prop emits a faint involuntary chair squeak (`sonarPings`) clue!
 */
import type {
  IMinigameEngine,
  MinigameFeedEvent,
  MinigameImpulseEvent,
  MinigameParticipant,
  MinigamePlayerAction,
  MinigamePlayerPose,
  MinigameRankingEntry,
  MinigameSpawnContext,
  MinigameTickOutput,
  PropDisguiseId,
  SecurityState
} from '../types'

const DISGUISE_CYCLE: readonly PropDisguiseId[] = ['office_chair', 'shelf', 'pc_monitor', 'archive_box']

const HIDE_PHASE_MS = 15_000
const SEEK_PHASE_MS = 85_000
const GRAB_RANGE = 3.45
const GRAB_MIN_DOT = 0.42
const GRAB_ANIM_MS = 520
const GRAB_COOLDOWN_MS = 900
const GRAB_MISS_STUN_MS = 900
const SONAR_INTERVAL_MS = 15_000

export function createSecurityEngine(
  participants: MinigameParticipant[],
  _ctx: MinigameSpawnContext,
  opts?: {
    preferredGuardId?: string
    rng?: () => number
  }
): IMinigameEngine {
  const rng = opts?.rng ?? Math.random
  const byId = new Map(participants.map(p => [p.id, p]))

  // Prefer a human player as the First-Person Security Guard (especially fun in solo+bots or online!)
  const humans = participants.filter(p => !p.isBot)
  const guardCandidatePool = humans.length > 0 ? humans : participants
  const guardId = opts?.preferredGuardId && byId.has(opts.preferredGuardId)
    ? opts.preferredGuardId
    : guardCandidatePool[Math.floor(rng() * guardCandidatePool.length)]?.id ?? participants[0]?.id ?? 'guard'

  const disguiseByPlayerId: Record<string, PropDisguiseId> = {}
  const lockedByPlayerId: Record<string, boolean> = {}
  const survivalMsByPlayerId: Record<string, number> = {}

  participants.forEach((p, idx) => {
    survivalMsByPlayerId[p.id] = 0
    if (p.id !== guardId) {
      disguiseByPlayerId[p.id] = DISGUISE_CYCLE[idx % DISGUISE_CYCLE.length]!
      lockedByPlayerId[p.id] = false
    }
  })

  let sonarTimerMs = SONAR_INTERVAL_MS
  let elapsedSeekMs = 0

  const state: SecurityState = {
    kind: 'achtung_security',
    phase: 'hide',
    phaseRemainingMs: HIDE_PHASE_MS,
    guardId,
    disguiseByPlayerId,
    lockedByPlayerId,
    caughtIds: [],
    survivalMsByPlayerId,
    guardGrabAnimMs: 0,
    guardGrabCooldownMs: 0,
    guardStunMs: 0,
    sonarPings: [],
    winnerTeam: null,
    bannerText: `VERSTECK-PHASE! ${byId.get(guardId)?.name ?? 'Security'} SCHAUT WEG!`
  }

  const hiderIds = participants.filter(p => p.id !== guardId).map(p => p.id)

  function cloneState(): SecurityState {
    return {
      ...state,
      disguiseByPlayerId: { ...state.disguiseByPlayerId },
      lockedByPlayerId: { ...state.lockedByPlayerId },
      caughtIds: [...state.caughtIds],
      survivalMsByPlayerId: { ...state.survivalMsByPlayerId },
      sonarPings: state.sonarPings.map(s => ({ ...s, pos: [...s.pos] }))
    }
  }

  function applyAction(action: MinigamePlayerAction, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const events: MinigameFeedEvent[] = []
    const impulses: MinigameImpulseEvent[] = []
    if (state.phase === 'finished') {
      return { state: cloneState(), impulses, events, finished: true }
    }

    if (action.type === 'security_toggle_lock') {
      if (action.playerId !== state.guardId && !state.caughtIds.includes(action.playerId)) {
        state.lockedByPlayerId[action.playerId] = !state.lockedByPlayerId[action.playerId]
      }
      return { state: cloneState(), impulses, events, finished: false }
    }

    if (action.type === 'security_cycle_prop') {
      if (action.playerId !== state.guardId && !state.caughtIds.includes(action.playerId)) {
        const cur = state.disguiseByPlayerId[action.playerId] ?? 'office_chair'
        const idx = DISGUISE_CYCLE.indexOf(cur)
        state.disguiseByPlayerId[action.playerId] = DISGUISE_CYCLE[(idx + 1) % DISGUISE_CYCLE.length]!
      }
      return { state: cloneState(), impulses, events, finished: false }
    }

    if (action.type === 'security_grab') {
      if (
        action.playerId !== state.guardId
        || state.phase !== 'seek'
        || state.guardGrabCooldownMs > 0
        || state.guardStunMs > 0
      ) {
        return { state: cloneState(), impulses, events, finished: false }
      }

      state.guardGrabAnimMs = GRAB_ANIM_MS
      state.guardGrabCooldownMs = GRAB_COOLDOWN_MS

      const guardPose = poses.find(p => p.id === state.guardId)
      if (!guardPose) {
        return { state: cloneState(), impulses, events, finished: false }
      }

      const fLen = Math.hypot(guardPose.forwardX, guardPose.forwardZ) || 1
      const fx = guardPose.forwardX / fLen
      const fz = guardPose.forwardZ / fLen

      let caughtTargetId: string | null = null
      let bestDistSq = GRAB_RANGE * GRAB_RANGE

      for (const pose of poses) {
        if (pose.id === state.guardId || state.caughtIds.includes(pose.id)) continue
        const dx = pose.x - guardPose.x
        const dy = Math.abs(pose.y - guardPose.y)
        const dz = pose.z - guardPose.z
        const distSq = dx * dx + dz * dz
        if (dy > 2.4 || distSq > bestDistSq) continue

        const dist = Math.sqrt(distSq)
        const dot = dist > 0.15 ? (dx * fx + dz * fz) / dist : 1
        if (dot >= GRAB_MIN_DOT) {
          bestDistSq = distSq
          caughtTargetId = pose.id
        }
      }

      if (caughtTargetId) {
        state.caughtIds.push(caughtTargetId)
        state.lockedByPlayerId[caughtTargetId] = false
        state.survivalMsByPlayerId[caughtTargetId] = Math.round(elapsedSeekMs)
        const victimName = byId.get(caughtTargetId)?.name ?? 'Prop'
        const guardName = byId.get(state.guardId)?.name ?? 'Security'
        state.bannerText = `ERWISCHT! ${guardName} SCHNAPPT ${victimName}!`
        events.push({
          text: `ACHTUNG SECURITY! ${guardName} hat ${victimName} enttarnt!`,
          badge: 'ERWISCHT!',
          icon: 'i-lucide-hand',
          accent: 'magenta',
          actorId: state.guardId
        })

        // Did Security catch EVERY hider?
        if (hiderIds.length > 0 && hiderIds.every(id => state.caughtIds.includes(id))) {
          state.phase = 'finished'
          state.phaseRemainingMs = 0
          state.winnerTeam = 'security'
          state.bannerText = `SECURITY GEWINNT! ALLE ${hiderIds.length} PROPS ENTDECKT!`
        }
      } else {
        // Missed grab penalty so Security inspects carefully instead of button-mashing!
        state.guardStunMs = GRAB_MISS_STUN_MS
        state.bannerText = 'DANEBEN! NUR EIN NORMALER STUHL...'
      }
    }

    return {
      state: cloneState(),
      impulses,
      events,
      finished: state.phase === 'finished'
    }
  }

  function step(dtSec: number, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const dtMs = Math.max(0, dtSec * 1000)
    const events: MinigameFeedEvent[] = []
    if (state.phase === 'finished') {
      return { state: cloneState(), impulses: [], events, finished: true }
    }

    state.guardGrabAnimMs = Math.max(0, state.guardGrabAnimMs - dtMs)
    state.guardGrabCooldownMs = Math.max(0, state.guardGrabCooldownMs - dtMs)
    state.guardStunMs = Math.max(0, state.guardStunMs - dtMs)
    state.phaseRemainingMs = Math.max(0, state.phaseRemainingMs - dtMs)

    if (state.phase === 'hide' && state.phaseRemainingMs <= 0) {
      state.phase = 'seek'
      state.phaseRemainingMs = SEEK_PHASE_MS
      sonarTimerMs = SONAR_INTERVAL_MS
      const guardName = byId.get(state.guardId)?.name ?? 'Security'
      state.bannerText = `ACHTUNG! ${guardName} IST UNTERWEGS!`
      events.push({
        text: `ACHTUNG! SECURITY! ${guardName} beginnt den Rundgang — bloß nicht wackeln!`,
        badge: 'RUNDGANG!',
        icon: 'i-lucide-flashlight',
        accent: 'yellow',
        actorId: state.guardId
      })
    } else if (state.phase === 'seek') {
      elapsedSeekMs += dtMs
      // Expire old sonar pings (> 4.5s old)
      const nowStamp = elapsedSeekMs
      state.sonarPings = state.sonarPings.filter(p => nowStamp - p.createdAtMs < 4_500)

      // Periodic chair squeak clue from a random remaining uncaught hider
      sonarTimerMs -= dtMs
      if (sonarTimerMs <= 0) {
        sonarTimerMs = SONAR_INTERVAL_MS
        const uncaught = hiderIds.filter(id => !state.caughtIds.includes(id))
        if (uncaught.length > 0) {
          const pickedId = uncaught[Math.floor(rng() * uncaught.length)]!
          const pose = poses.find(p => p.id === pickedId)
          if (pose) {
            state.sonarPings.push({
              id: `ping-${Math.round(nowStamp)}-${pickedId}`,
              playerId: pickedId,
              pos: [pose.x, pose.y, pose.z],
              createdAtMs: nowStamp
            })
            events.push({
              text: 'QUIETSCH! Irgendwo im Büro hat sich ein Bürostuhl bewegt...',
              badge: 'HINWEIS!',
              icon: 'i-lucide-radio',
              accent: 'cyan'
            })
          }
        }
      }

      if (state.phaseRemainingMs <= 0) {
        for (const hid of hiderIds) {
          if (!state.caughtIds.includes(hid)) {
            state.survivalMsByPlayerId[hid] = SEEK_PHASE_MS
          }
        }
        state.phase = 'finished'
        state.winnerTeam = 'props'
        state.bannerText = 'FEIERABEND! DIE VERSTECKTEN PROPS HABEN ÜBERLEBT!'
      }
    }

    return {
      state: cloneState(),
      impulses: [],
      events,
      finished: state.phase === 'finished'
    }
  }

  function getRankings(): MinigameRankingEntry[] {
    const caughtCount = state.caughtIds.length
    const totalHiders = hiderIds.length
    const securityWon = state.winnerTeam === 'security'

    const scored = participants.map((p) => {
      if (p.id === state.guardId) {
        const pts = caughtCount * 20 + (securityWon ? 35 : 0)
        return {
          p,
          score: pts,
          scoreLabel: `Security (${caughtCount}/${totalHiders})`
        }
      }
      const survived = !state.caughtIds.includes(p.id)
      const sec = Math.round((state.survivalMsByPlayerId[p.id] ?? 0) / 1000)
      const pts = (survived ? 55 : 0) + sec
      return {
        p,
        score: pts,
        scoreLabel: survived ? 'Unentdeckt!' : `Erwischt (${sec}s)`
      }
    })

    scored.sort((a, b) => b.score - a.score)
    return scored.map((item, idx) => ({
      playerId: item.p.id,
      name: item.p.name,
      position: idx + 1,
      score: item.score,
      scoreLabel: item.scoreLabel,
      kartId: item.p.kartId,
      avatar: item.p.avatar
    }))
  }

  return {
    modeId: 'achtung_security',
    getState: cloneState,
    applyAction,
    step,
    getRankings
  }
}
