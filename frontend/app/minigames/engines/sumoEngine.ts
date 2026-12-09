/**
 * Minigame Engine 6: "LE-Foyer Sumo" (Shrinking-Ring Office-Chair Knockout)
 *
 * - Played on a raised LE-Foyer arena platform (`le-foyer-sumo-arena`).
 * - Best of 3 rounds: a glowing neon "Brandschutz-Sperrzone" ring steadily shrinks!
 * - Every kart has an infinite 2.2s cooldown RAMMBOCK DASH (`sumo_dash`) that blasts them
 *   forward and sends colliding rivals flying across the waxed LE floor!
 * - Fall off the deck (`y < floorY - 2.6`) or get pushed outside the neon ring -> KNOCKOUT!
 * - Last chair standing wins the round (+1 Round Win), and whoever landed the last bump gets +1 KO!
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
  SumoState
} from '../types'

const ROUND_DURATION_MS = 32_000
const INTERMISSION_MS = 2_600
const DASH_COOLDOWN_MS = 2_200
const BUMP_RADIUS = 2.05
const BUMP_COOLDOWN_MS = 550

export function createSumoEngine(
  participants: MinigameParticipant[],
  ctx: MinigameSpawnContext
): IMinigameEngine {
  const byId = new Map(participants.map(p => [p.id, p]))
  const maxRounds = participants.length <= 1 ? 1 : 3
  const initialRingRadius = Math.max(8, ctx.arenaRadius)
  const minRingRadius = 3.4

  const koCountByPlayerId: Record<string, number> = {}
  const roundWinsByPlayerId: Record<string, number> = {}
  const firstOutCountByPlayerId: Record<string, number> = {}
  const lastHitterByPlayerId: Record<string, string | null> = {}
  const dashCooldownMsByPlayerId: Record<string, number> = {}
  const activeDashTimerMs: Record<string, number> = {}
  const pairBumpCooldownMs = new Map<string, number>()

  for (const p of participants) {
    koCountByPlayerId[p.id] = 0
    roundWinsByPlayerId[p.id] = 0
    firstOutCountByPlayerId[p.id] = 0
    lastHitterByPlayerId[p.id] = null
    dashCooldownMsByPlayerId[p.id] = 0
    activeDashTimerMs[p.id] = 0
  }

  const state: SumoState = {
    kind: 'le_sumo',
    round: 1,
    maxRounds,
    phase: 'fighting',
    remainingMs: ROUND_DURATION_MS,
    ringCenter: [...ctx.arenaCenter],
    ringRadius: initialRingRadius,
    initialRingRadius,
    minRingRadius,
    aliveIds: participants.map(p => p.id),
    eliminatedOrder: [],
    lastHitterByPlayerId,
    dashCooldownMsByPlayerId,
    koCountByPlayerId,
    roundWinsByPlayerId,
    firstOutCountByPlayerId,
    bannerText: 'RUNDE 1: RING FREI — SCHUBS ALLE ÜBER DIE KANTE!'
  }

  function cloneState(): SumoState {
    return {
      ...state,
      ringCenter: [...state.ringCenter],
      aliveIds: [...state.aliveIds],
      eliminatedOrder: [...state.eliminatedOrder],
      lastHitterByPlayerId: { ...state.lastHitterByPlayerId },
      dashCooldownMsByPlayerId: { ...state.dashCooldownMsByPlayerId },
      koCountByPlayerId: { ...state.koCountByPlayerId },
      roundWinsByPlayerId: { ...state.roundWinsByPlayerId },
      firstOutCountByPlayerId: { ...state.firstOutCountByPlayerId }
    }
  }

  function resetRound() {
    state.round += 1
    state.phase = 'fighting'
    state.remainingMs = ROUND_DURATION_MS
    state.ringRadius = initialRingRadius
    state.aliveIds = participants.map(p => p.id)
    state.eliminatedOrder = []
    pairBumpCooldownMs.clear()
    for (const p of participants) {
      state.lastHitterByPlayerId[p.id] = null
      state.dashCooldownMsByPlayerId[p.id] = 0
      activeDashTimerMs[p.id] = 0
    }
    state.bannerText = `RUNDE ${state.round} / ${maxRounds}: RAMMBOCK-SUMO!`
  }

  function applyAction(action: MinigamePlayerAction, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const impulses: MinigameImpulseEvent[] = []
    const events: MinigameFeedEvent[] = []
    if (state.phase !== 'fighting') {
      return { state: cloneState(), impulses, events, finished: state.phase === 'finished' }
    }

    if (action.type === 'sumo_dash') {
      const pid = action.playerId
      if (!state.aliveIds.includes(pid) || (state.dashCooldownMsByPlayerId[pid] ?? 0) > 0) {
        return { state: cloneState(), impulses, events, finished: false }
      }
      const pose = poses.find(p => p.id === pid)
      if (pose) {
        state.dashCooldownMsByPlayerId[pid] = DASH_COOLDOWN_MS
        activeDashTimerMs[pid] = 650
        const len = Math.hypot(pose.forwardX, pose.forwardZ) || 1
        impulses.push({
          targetId: pid,
          impulseX: (pose.forwardX / len) * 23,
          impulseY: 1.6,
          impulseZ: (pose.forwardZ / len) * 23
        })
      }
    }

    return { state: cloneState(), impulses, events, finished: false }
  }

  function step(dtSec: number, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const dtMs = Math.max(0, dtSec * 1000)
    const events: MinigameFeedEvent[] = []
    const impulses: MinigameImpulseEvent[] = []

    if (state.phase === 'finished') {
      return { state: cloneState(), impulses, events, finished: true }
    }

    state.remainingMs = Math.max(0, state.remainingMs - dtMs)

    if (state.phase === 'intermission') {
      if (state.remainingMs <= 0) {
        resetRound()
      }
      return { state: cloneState(), impulses, events, finished: false }
    }

    // Tick dash cooldowns & bump pair cooldowns
    for (const pid of Object.keys(state.dashCooldownMsByPlayerId)) {
      state.dashCooldownMsByPlayerId[pid] = Math.max(0, (state.dashCooldownMsByPlayerId[pid] ?? 0) - dtMs)
      activeDashTimerMs[pid] = Math.max(0, (activeDashTimerMs[pid] ?? 0) - dtMs)
    }
    for (const [key, cd] of pairBumpCooldownMs.entries()) {
      if (cd - dtMs <= 0) pairBumpCooldownMs.delete(key)
      else pairBumpCooldownMs.set(key, cd - dtMs)
    }

    // Shrink the neon Brandschutz-Sperrzone ring over the round
    const progress = 1 - state.remainingMs / ROUND_DURATION_MS
    state.ringRadius = initialRingRadius - (initialRingRadius - minRingRadius) * Math.min(1, progress)

    const aliveSet = new Set(state.aliveIds)
    const alivePoses = poses.filter(p => aliveSet.has(p.id))

    // High-energy Sumo knockback collisions!
    for (let i = 0; i < alivePoses.length; i++) {
      for (let j = i + 1; j < alivePoses.length; j++) {
        const a = alivePoses[i]!
        const b = alivePoses[j]!
        const dx = b.x - a.x
        const dy = Math.abs(b.y - a.y)
        const dz = b.z - a.z
        if (dy > 2.2 || dx * dx + dz * dz > BUMP_RADIUS * BUMP_RADIUS) continue
        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`
        if ((pairBumpCooldownMs.get(pairKey) ?? 0) > 0) continue
        pairBumpCooldownMs.set(pairKey, BUMP_COOLDOWN_MS)

        const len = Math.hypot(dx, dz) || 1
        const nx = dx / len
        const nz = dz / len

        const aDash = (activeDashTimerMs[a.id] ?? 0) > 0
        const bDash = (activeDashTimerMs[b.id] ?? 0) > 0
        const forceOnB = (aDash ? 28 : 15) + Math.min(12, a.speed * 0.65)
        const forceOnA = (bDash ? 28 : 15) + Math.min(12, b.speed * 0.65)

        state.lastHitterByPlayerId[b.id] = a.id
        state.lastHitterByPlayerId[a.id] = b.id

        impulses.push({
          targetId: b.id,
          impulseX: nx * forceOnB,
          impulseY: aDash ? 5.2 : 2.8,
          impulseZ: nz * forceOnB
        })
        impulses.push({
          targetId: a.id,
          impulseX: -nx * forceOnA,
          impulseY: bDash ? 5.2 : 2.8,
          impulseZ: -nz * forceOnA
        })
      }
    }

    // Ring-out / fall-off knockouts!
    const knockedOutNow: string[] = []
    for (const pose of alivePoses) {
      const distFromCenter = Math.hypot(pose.x - state.ringCenter[0], pose.z - state.ringCenter[2])
      const fellOff = pose.y < ctx.floorY - 2.6
      const outsideZone = distFromCenter > state.ringRadius + 1.15
      if (fellOff || outsideZone) {
        knockedOutNow.push(pose.id)
      }
    }

    if (knockedOutNow.length > 0) {
      for (const kid of knockedOutNow) {
        if (state.eliminatedOrder.length === 0) {
          state.firstOutCountByPlayerId[kid] = (state.firstOutCountByPlayerId[kid] ?? 0) + 1
        }
        state.eliminatedOrder.push(kid)
        const hitterId = state.lastHitterByPlayerId[kid]
        if (hitterId && hitterId !== kid) {
          state.koCountByPlayerId[hitterId] = (state.koCountByPlayerId[hitterId] ?? 0) + 1
        }
        const victimName = byId.get(kid)?.name ?? 'Fahrer'
        const hitterName = hitterId ? byId.get(hitterId)?.name : null
        events.push({
          text: hitterName
            ? `K.O.! ${hitterName} katapultiert ${victimName} aus der Sperrzone!`
            : `RING-OUT! ${victimName} fliegt über die LE-Foyer-Kante!`,
          badge: 'RING-OUT!',
          icon: 'i-lucide-swords',
          accent: 'magenta',
          actorId: hitterId ?? kid
        })
      }
      const koSet = new Set(knockedOutNow)
      state.aliveIds = state.aliveIds.filter(id => !koSet.has(id))
    }

    // Check round end (last chair standing, or timer expired)
    const roundOver = (participants.length > 1 && state.aliveIds.length <= 1)
      || (participants.length <= 1 && state.aliveIds.length === 0)
      || state.remainingMs <= 0

    if (roundOver) {
      if (state.aliveIds.length >= 1) {
        for (const survivorId of state.aliveIds) {
          state.roundWinsByPlayerId[survivorId] = (state.roundWinsByPlayerId[survivorId] ?? 0) + 1
        }
        const winnerName = byId.get(state.aliveIds[0]!)?.name ?? 'Champion'
        state.bannerText = `RUNDE ${state.round} AN ${winnerName.toUpperCase()}!`
      } else {
        state.bannerText = `DOPPEL-K.O. IN RUNDE ${state.round}!`
      }

      if (state.round >= maxRounds) {
        state.phase = 'finished'
        state.remainingMs = 0
        state.bannerText = 'LE-FOYER SUMO-CHAMPION GEKÜRT!'
      } else {
        state.phase = 'intermission'
        state.remainingMs = INTERMISSION_MS
      }
    }

    return {
      state: cloneState(),
      impulses,
      events,
      finished: state.phase === 'finished'
    }
  }

  function getRankings(): MinigameRankingEntry[] {
    const sorted = [...participants].sort((a, b) => {
      const wDiff = (state.roundWinsByPlayerId[b.id] ?? 0) - (state.roundWinsByPlayerId[a.id] ?? 0)
      if (wDiff !== 0) return wDiff
      const koDiff = (state.koCountByPlayerId[b.id] ?? 0) - (state.koCountByPlayerId[a.id] ?? 0)
      if (koDiff !== 0) return koDiff
      return state.eliminatedOrder.indexOf(b.id) - state.eliminatedOrder.indexOf(a.id)
    })

    return sorted.map((p, idx) => {
      const wins = state.roundWinsByPlayerId[p.id] ?? 0
      const kos = state.koCountByPlayerId[p.id] ?? 0
      return {
        playerId: p.id,
        name: p.name,
        position: idx + 1,
        score: wins * 25 + kos * 10,
        scoreLabel: `${wins} Siege • ${kos} KO`,
        kartId: p.kartId,
        avatar: p.avatar
      }
    })
  }

  return {
    modeId: 'le_sumo',
    getState: cloneState,
    applyAction,
    step,
    getRankings
  }
}
