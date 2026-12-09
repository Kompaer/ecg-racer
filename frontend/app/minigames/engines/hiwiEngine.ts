/**
 * Minigame Engine 3: "HiWi des Monats" (Apple Vision Pro + Prof-Büro Sprechstunde!)
 *
 * Fuses the dynamic Öffnungszeiten / Hold-or-Deliver gameplay with the Apple Vision Pro branding:
 *  - A single gleaming 3D Apple Vision Pro headset spawns in the building.
 *  - Carrying it earns +1.5 pts/sec (slightly slower 0.88x speed so rivals can chase & ram-steal!).
 *  - Meanwhile, the Prof-Büro cycles between SPRECHSTUNDE OFFEN (12s, green beacon) and
 *    IM MEETING / BESETZT (6s, red beacon) before reopening in a DIFFERENT room!
 *  - Delivering the Apple Vision Pro into the open Prof-Büro during Sprechstunde awards a
 *    massive +25 JACKPOT and spawns a fresh Vision Pro in another room!
 */
import type {
  HiwiState,
  IMinigameEngine,
  MinigameFeedEvent,
  MinigameImpulseEvent,
  MinigameParticipant,
  MinigamePlayerAction,
  MinigamePlayerPose,
  MinigameRankingEntry,
  MinigameSpawnContext,
  MinigameTickOutput
} from '../types'

const MATCH_DURATION_MS = 90_000
const OFFICE_OPEN_MS = 12_000
const OFFICE_CLOSED_MS = 6_000
const PICKUP_RADIUS = 2.35
const STEAL_RADIUS = 2.15
const STEAL_COOLDOWN_MS = 1_450
const DELIVERY_JACKPOT = 25

export function createHiwiEngine(
  participants: MinigameParticipant[],
  ctx: MinigameSpawnContext,
  rng: () => number = Math.random
): IMinigameEngine {
  const byId = new Map(participants.map(p => [p.id, p]))
  const scoresByPlayerId: Record<string, number> = {}
  const deliveriesByPlayerId: Record<string, number> = {}
  const holdMsByPlayerId: Record<string, number> = {}
  const fractionalHoldPts: Record<string, number> = {}
  for (const p of participants) {
    scoresByPlayerId[p.id] = 0
    deliveriesByPlayerId[p.id] = 0
    holdMsByPlayerId[p.id] = 0
    fractionalHoldPts[p.id] = 0
  }

  function pickRoom(excludeName?: string) {
    const pool = ctx.rooms.filter(r => !excludeName || r.name !== excludeName)
    const list = pool.length > 0 ? pool : ctx.rooms
    return list[Math.floor(rng() * list.length)]!
  }

  const startPickupRoom = pickRoom()
  const firstOfficeRoom = pickRoom(startPickupRoom.name)

  const state: HiwiState = {
    kind: 'hiwi_delivery',
    remainingMs: MATCH_DURATION_MS,
    carrierId: null,
    pickupPos: [...startPickupRoom.center],
    pickupRoomName: startPickupRoom.name,
    stealCooldownMs: 0,
    officeOpen: true,
    officeRoomName: firstOfficeRoom.name,
    officePos: [...firstOfficeRoom.center],
    officeRadius: 3.1,
    officeTimerMs: OFFICE_OPEN_MS,
    scoresByPlayerId,
    deliveriesByPlayerId,
    holdMsByPlayerId,
    matchDurationMs: MATCH_DURATION_MS,
    bannerText: `HOL DIE APPLE VISION PRO -> PROF-SPRECHSTUNDE IN „${firstOfficeRoom.name.toUpperCase()}“!`
  }

  function cloneState(): HiwiState {
    return {
      ...state,
      pickupPos: [...state.pickupPos],
      officePos: [...state.officePos],
      scoresByPlayerId: { ...state.scoresByPlayerId },
      deliveriesByPlayerId: { ...state.deliveriesByPlayerId },
      holdMsByPlayerId: { ...state.holdMsByPlayerId }
    }
  }

  function applyAction(_action: MinigamePlayerAction, _poses: MinigamePlayerPose[]): MinigameTickOutput {
    return { state: cloneState(), impulses: [], events: [], finished: state.remainingMs <= 0 }
  }

  function step(dtSec: number, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const dtMs = Math.max(0, dtSec * 1000)
    const events: MinigameFeedEvent[] = []
    const impulses: MinigameImpulseEvent[] = []

    if (state.remainingMs <= 0) {
      return { state: cloneState(), impulses, events, finished: true }
    }

    state.remainingMs = Math.max(0, state.remainingMs - dtMs)
    state.stealCooldownMs = Math.max(0, state.stealCooldownMs - dtMs)
    state.officeTimerMs = Math.max(0, state.officeTimerMs - dtMs)

    // Cycle Prof-Büro Sprechstunde: Open (12s) <-> Im Meeting / Closed (6s)
    if (state.officeTimerMs <= 0) {
      if (state.officeOpen) {
        state.officeOpen = false
        state.officeTimerMs = OFFICE_CLOSED_MS
        state.bannerText = 'PROF IM MEETING! BÜRO 6s GESCHLOSSEN!'
        events.push({
          text: 'IM MEETING! Das Prof-Büro macht für 6 Sekunden dicht!',
          badge: 'BESETZT!',
          icon: 'i-lucide-door-closed',
          accent: 'magenta'
        })
      } else {
        const nextOffice = pickRoom(state.officeRoomName)
        state.officeOpen = true
        state.officeRoomName = nextOffice.name
        state.officePos = [...nextOffice.center]
        state.officeTimerMs = OFFICE_OPEN_MS
        state.bannerText = `SPRECHSTUNDE OFFEN IN „${nextOffice.name.toUpperCase()}“ (12s)!`
        events.push({
          text: `SPRECHSTUNDE! Prof-Büro jetzt 12s offen in ${nextOffice.name}!`,
          badge: 'OFFEN!',
          icon: 'i-lucide-door-open',
          accent: 'green'
        })
      }
    }

    if (!state.carrierId) {
      // Pick up loose Apple Vision Pro
      for (const pose of poses) {
        const dx = pose.x - state.pickupPos[0]
        const dy = Math.abs(pose.y - state.pickupPos[1])
        const dz = pose.z - state.pickupPos[2]
        if (dy <= 2.35 && dx * dx + dz * dz <= PICKUP_RADIUS * PICKUP_RADIUS) {
          state.carrierId = pose.id
          state.stealCooldownMs = STEAL_COOLDOWN_MS
          const name = byId.get(pose.id)?.name ?? 'HiWi'
          state.bannerText = `${name} HAT DIE APPLE VISION PRO!`
          events.push({
            text: `${name} schnappt sich die Apple Vision Pro!`,
            badge: 'VISION PRO!',
            icon: 'i-lucide-glasses',
            accent: 'cyan',
            actorId: pose.id
          })
          break
        }
      }
    } else {
      const carrierPose = poses.find(p => p.id === state.carrierId)
      if (carrierPose) {
        // Track cumulative hold duration (for "It's mine now." achievement!)
        state.holdMsByPlayerId[carrierPose.id] = (state.holdMsByPlayerId[carrierPose.id] ?? 0) + dtMs
        // Ongoing hold points (+1.5 pts/sec while wearing the Vision Pro!)
        fractionalHoldPts[carrierPose.id] = (fractionalHoldPts[carrierPose.id] ?? 0) + dtSec * 1.5
        if (fractionalHoldPts[carrierPose.id]! >= 1) {
          const whole = Math.floor(fractionalHoldPts[carrierPose.id]!)
          fractionalHoldPts[carrierPose.id]! -= whole
          state.scoresByPlayerId[carrierPose.id] = (state.scoresByPlayerId[carrierPose.id] ?? 0) + whole
        }

        // Rival ram-steal!
        if (state.stealCooldownMs <= 0) {
          for (const other of poses) {
            if (other.id === carrierPose.id) continue
            const dx = other.x - carrierPose.x
            const dy = Math.abs(other.y - carrierPose.y)
            const dz = other.z - carrierPose.z
            if (dy <= 2.1 && dx * dx + dz * dz <= STEAL_RADIUS * STEAL_RADIUS) {
              const oldId = carrierPose.id
              state.carrierId = other.id
              state.stealCooldownMs = STEAL_COOLDOWN_MS
              const len = Math.hypot(dx, dz) || 1
              impulses.push({
                targetId: oldId,
                impulseX: -(dx / len) * 14,
                impulseY: 3.0,
                impulseZ: -(dz / len) * 14
              })
              const thief = byId.get(other.id)?.name ?? 'Rival'
              const victim = byId.get(oldId)?.name ?? 'HiWi'
              state.bannerText = `${thief} KLAUT DIE APPLE VISION PRO!`
              events.push({
                text: `${thief} entreißt ${victim} die Apple Vision Pro vom Schoß!`,
                badge: 'GEKLAUT!',
                icon: 'i-lucide-zap',
                accent: 'yellow',
                actorId: other.id
              })
              break
            }
          }
        }

        // Check delivery if Prof-Büro Sprechstunde is OPEN!
        if (state.officeOpen && state.carrierId) {
          const activePose = poses.find(p => p.id === state.carrierId)
          if (activePose) {
            const dx = activePose.x - state.officePos[0]
            const dy = Math.abs(activePose.y - state.officePos[1])
            const dz = activePose.z - state.officePos[2]
            if (dy <= 2.5 && dx * dx + dz * dz <= state.officeRadius * state.officeRadius) {
              state.scoresByPlayerId[activePose.id] = (state.scoresByPlayerId[activePose.id] ?? 0) + DELIVERY_JACKPOT
              state.deliveriesByPlayerId[activePose.id] = (state.deliveriesByPlayerId[activePose.id] ?? 0) + 1
              const name = byId.get(activePose.id)?.name ?? 'HiWi'
              events.push({
                text: `GELIEFERT! ${name} bringt die Vision Pro ins ${state.officeRoomName} (+${DELIVERY_JACKPOT} JACKPOT)!`,
                badge: `+${DELIVERY_JACKPOT} JACKPOT`,
                icon: 'i-lucide-award',
                accent: 'green',
                actorId: activePose.id
              })
              const nextPickup = pickRoom(state.officeRoomName)
              state.carrierId = null
              state.pickupPos = [...nextPickup.center]
              state.pickupRoomName = nextPickup.name
              state.officeOpen = false
              state.officeTimerMs = OFFICE_CLOSED_MS
              state.bannerText = `+${DELIVERY_JACKPOT} JACKPOT! NEUE VISION PRO IN „${nextPickup.name.toUpperCase()}“`
            }
          }
        }
      }
    }

    if (state.remainingMs <= 0) {
      state.bannerText = 'HIWI DES MONATS GEKÜRT!'
    }

    return {
      state: cloneState(),
      impulses,
      events,
      finished: state.remainingMs <= 0
    }
  }

  function getRankings(): MinigameRankingEntry[] {
    const sorted = [...participants].sort((a, b) => {
      const sDiff = (state.scoresByPlayerId[b.id] ?? 0) - (state.scoresByPlayerId[a.id] ?? 0)
      if (sDiff !== 0) return sDiff
      return (state.deliveriesByPlayerId[b.id] ?? 0) - (state.deliveriesByPlayerId[a.id] ?? 0)
    })
    return sorted.map((p, idx) => {
      const pts = state.scoresByPlayerId[p.id] ?? 0
      const del = state.deliveriesByPlayerId[p.id] ?? 0
      return {
        playerId: p.id,
        name: p.name,
        position: idx + 1,
        score: pts,
        scoreLabel: `${pts} Pkt (${del}×)`,
        kartId: p.kartId,
        avatar: p.avatar
      }
    })
  }

  return {
    modeId: 'hiwi_delivery',
    getState: cloneState,
    applyAction,
    step,
    getRankings
  }
}
