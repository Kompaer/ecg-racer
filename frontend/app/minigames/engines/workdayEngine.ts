/**
 * Minigame Engine 1: "Workday Begins!" (Büro-Stühlerücken um PC-Arbeitsplätze)
 *
 * - Phase 1 (`music`, 7.5s): Everyone drifts freely through the office rooms while music plays.
 * - Phase 2 (`scramble`, 13s): "WORKDAY BEGINS!" — N-1 glowing PC workplaces activate in random
 *   rooms! Drive into a glowing PC desk to claim it. Rivals can bump you out before the bell!
 * - Phase 3 (`intermission`, 2.6s): Unseated drivers are eliminated ("Exmatrikuliert!").
 * - Repeats until 1 survivor remains (or 5 rounds complete).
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
  WorkdayDeskSlot,
  WorkdayState
} from '../types'

const MUSIC_PHASE_MS = 7_500
const SCRAMBLE_PHASE_MS = 13_000
const INTERMISSION_MS = 2_600
const DESK_RADIUS = 2.6

export function createWorkdayEngine(
  participants: MinigameParticipant[],
  ctx: MinigameSpawnContext,
  rng: () => number = Math.random
): IMinigameEngine {
  const byId = new Map(participants.map(p => [p.id, p]))
  const roundsSurvivedById: Record<string, number> = {}
  for (const p of participants) {
    roundsSurvivedById[p.id] = 0
  }

  const state: WorkdayState = {
    kind: 'workday_begins',
    round: 1,
    phase: 'music',
    phaseRemainingMs: MUSIC_PHASE_MS,
    desks: [],
    aliveIds: participants.map(p => p.id),
    eliminatedOrder: [],
    roundsSurvivedById,
    bannerText: 'RUNDE 1: DRIFTE DURCHS BÜRO — GLEICH BEGINNT DER WORKDAY!'
  }

  function spawnDesksForRound(): WorkdayDeskSlot[] {
    const aliveCount = state.aliveIds.length
    // Solo playtest gets 1 desk so a single player can practice claiming workplaces
    const deskCount = aliveCount <= 1 ? 1 : Math.max(1, aliveCount - 1)
    const pool = [...ctx.rooms]
    // Fisher-Yates shuffle with deterministic-friendly rng
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      const tmp = pool[i]!
      pool[i] = pool[j]!
      pool[j] = tmp
    }

    const desks: WorkdayDeskSlot[] = []
    for (let i = 0; i < deskCount; i++) {
      const room = pool[i % pool.length]!
      const angle = (i * 2.1) % (Math.PI * 2)
      const jitter = i >= pool.length ? 3.2 : 0.8
      desks.push({
        id: `desk-r${state.round}-${i}`,
        roomName: room.name,
        pos: [
          room.center[0] + Math.cos(angle) * jitter,
          room.center[1],
          room.center[2] + Math.sin(angle) * jitter
        ],
        radius: DESK_RADIUS,
        occupantId: null,
        claimProgress: 0
      })
    }
    return desks
  }

  function cloneState(): WorkdayState {
    return {
      ...state,
      desks: state.desks.map(d => ({ ...d, pos: [...d.pos] })),
      aliveIds: [...state.aliveIds],
      eliminatedOrder: [...state.eliminatedOrder],
      roundsSurvivedById: { ...state.roundsSurvivedById }
    }
  }

  function applyAction(action: MinigamePlayerAction, _poses: MinigamePlayerPose[]): MinigameTickOutput {
    const impulses: MinigameImpulseEvent[] = []
    if (action.type === 'ram_bump' && state.phase === 'scramble') {
      impulses.push({
        targetId: action.victimId,
        impulseX: action.impulseX * 1.15,
        impulseY: 2.2,
        impulseZ: action.impulseZ * 1.15
      })
    }
    return { state: cloneState(), impulses, events: [], finished: state.phase === 'finished' }
  }

  function step(dtSec: number, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const dtMs = Math.max(0, dtSec * 1000)
    const events: MinigameFeedEvent[] = []
    const impulses: MinigameImpulseEvent[] = []

    if (state.phase === 'finished') {
      return { state: cloneState(), impulses, events, finished: true }
    }

    const aliveSet = new Set(state.aliveIds)
    const poseById = new Map(poses.map(p => [p.id, p]))

    // Check gentle chair-bumping during scramble so drivers can shove rivals off a PC workplace!
    if (state.phase === 'scramble') {
      const alivePoses = poses.filter(p => aliveSet.has(p.id))
      for (const desk of state.desks) {
        let closestId: string | null = null
        let closestDistSq = desk.radius * desk.radius
        for (const pose of alivePoses) {
          const dx = pose.x - desk.pos[0]
          const dy = Math.abs(pose.y - desk.pos[1])
          const dz = pose.z - desk.pos[2]
          const dSq = dx * dx + dz * dz
          if (dy <= 2.4 && dSq <= closestDistSq) {
            closestDistSq = dSq
            closestId = pose.id
          }
        }
        if (closestId) {
          if (desk.occupantId === closestId) {
            desk.claimProgress = Math.min(1, desk.claimProgress + dtSec * 0.55)
          } else {
            desk.occupantId = closestId
            desk.claimProgress = 0.25
          }
        } else {
          desk.occupantId = null
          desk.claimProgress = Math.max(0, desk.claimProgress - dtSec * 0.8)
        }
      }
    }

    state.phaseRemainingMs = Math.max(0, state.phaseRemainingMs - dtMs)

    if (state.phase === 'music' && state.phaseRemainingMs <= 0) {
      state.phase = 'scramble'
      state.phaseRemainingMs = SCRAMBLE_PHASE_MS
      state.desks = spawnDesksForRound()
      state.bannerText = `WORKDAY BEGINS! ${state.desks.length} PC-PLÄTZE AKTIV!`
      events.push({
        text: `WORKDAY BEGINS! Schnapp dir einen der ${state.desks.length} leuchtenden PC-Arbeitsplätze!`,
        badge: 'WORKDAY!',
        icon: 'i-lucide-monitor',
        accent: 'cyan'
      })
    } else if (state.phase === 'scramble' && state.phaseRemainingMs <= 0) {
      // Determine seated winners for this round (each player can occupy at most 1 desk)
      const seated = new Set<string>()
      for (const desk of state.desks) {
        if (desk.occupantId && aliveSet.has(desk.occupantId) && !seated.has(desk.occupantId)) {
          seated.add(desk.occupantId)
        }
      }

      // If multiple players are alive, eliminate unseated players (at least 1 if everyone somehow missed)
      const newlyEliminated: string[] = []
      if (state.aliveIds.length > 1) {
        for (const pid of state.aliveIds) {
          if (!seated.has(pid)) {
            newlyEliminated.push(pid)
          }
        }
        // Edge case: if NOBODY reached a desk, eliminate the player farthest from any desk
        if (newlyEliminated.length === state.aliveIds.length) {
          let worstId = state.aliveIds[state.aliveIds.length - 1]!
          let worstDist = -1
          for (const pid of state.aliveIds) {
            const pose = poseById.get(pid)
            let bestDeskDist = 9999
            if (pose) {
              for (const d of state.desks) {
                const dist = Math.hypot(pose.x - d.pos[0], pose.z - d.pos[2])
                if (dist < bestDeskDist) bestDeskDist = dist
              }
            }
            if (bestDeskDist > worstDist) {
              worstDist = bestDeskDist
              worstId = pid
            }
          }
          newlyEliminated.length = 0
          newlyEliminated.push(worstId)
          for (const pid of state.aliveIds) {
            if (pid !== worstId) seated.add(pid)
          }
        }
      }

      for (const pid of seated) {
        state.roundsSurvivedById[pid] = (state.roundsSurvivedById[pid] ?? 0) + 1
      }

      if (newlyEliminated.length > 0) {
        for (const eid of newlyEliminated) {
          state.eliminatedOrder.push(eid)
          const pName = byId.get(eid)?.name ?? 'Fahrer'
          events.push({
            text: `${pName} hat keinen PC-Platz bekommen — FEIERABEND!`,
            badge: 'RAUS!',
            icon: 'i-lucide-user-x',
            accent: 'magenta',
            actorId: eid
          })
        }
        const elimSet = new Set(newlyEliminated)
        state.aliveIds = state.aliveIds.filter(id => !elimSet.has(id))
      } else if (state.aliveIds.length === 1 && seated.has(state.aliveIds[0]!)) {
        events.push({
          text: `${byId.get(state.aliveIds[0]!)?.name ?? 'Driver'} hat den PC-Platz gesichert!`,
          badge: 'SAFE!',
          icon: 'i-lucide-monitor-check',
          accent: 'green',
          actorId: state.aliveIds[0]
        })
      }

      const maxRounds = participants.length <= 1 ? 3 : Math.max(3, participants.length)
      if ((participants.length > 1 && state.aliveIds.length <= 1) || state.round >= maxRounds) {
        state.phase = 'finished'
        state.phaseRemainingMs = 0
        const champ = byId.get(state.aliveIds[0] ?? '')?.name ?? 'Champion'
        state.bannerText = `${champ} ÜBERLEBT DEN WORKDAY!`
      } else {
        state.phase = 'intermission'
        state.phaseRemainingMs = INTERMISSION_MS
        state.desks = []
        state.bannerText = newlyEliminated.length > 0
          ? `${newlyEliminated.length} RAUS! NÄCHSTE RUNDE STARTET...`
          : 'ALLE GESICHERT! NÄCHSTE RUNDE...'
      }
    } else if (state.phase === 'intermission' && state.phaseRemainingMs <= 0) {
      state.round += 1
      state.phase = 'music'
      state.phaseRemainingMs = Math.max(4_500, MUSIC_PHASE_MS - (state.round - 1) * 700)
      state.bannerText = `RUNDE ${state.round}: MUSIK LÄUFT — BLEIB IN BEWEGUNG!`
    }

    return {
      state: cloneState(),
      impulses,
      events,
      finished: state.phase === 'finished'
    }
  }

  function getRankings(): MinigameRankingEntry[] {
    const aliveSet = new Set(state.aliveIds)
    const sorted = [...participants].sort((a, b) => {
      const aAlive = aliveSet.has(a.id) ? 1 : 0
      const bAlive = aliveSet.has(b.id) ? 1 : 0
      if (aAlive !== bAlive) return bAlive - aAlive
      const roundDiff = (state.roundsSurvivedById[b.id] ?? 0) - (state.roundsSurvivedById[a.id] ?? 0)
      if (roundDiff !== 0) return roundDiff
      // Eliminated later ranks higher
      return state.eliminatedOrder.indexOf(b.id) - state.eliminatedOrder.indexOf(a.id)
    })

    return sorted.map((p, idx) => {
      const survived = state.roundsSurvivedById[p.id] ?? 0
      const isWinner = aliveSet.has(p.id) && idx === 0
      return {
        playerId: p.id,
        name: p.name,
        position: idx + 1,
        score: survived * 10 + (isWinner ? 15 : 0),
        scoreLabel: isWinner ? `Überlebt (${survived} R)` : `${survived} ${survived === 1 ? 'Runde' : 'Runden'}`,
        kartId: p.kartId,
        avatar: p.avatar
      }
    })
  }

  return {
    modeId: 'workday_begins',
    getState: cloneState,
    applyAction,
    step,
    getRankings
  }
}
