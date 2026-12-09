/**
 * Minigame Engine 4: "ECTS-Jagd" (Campus Coin Runners + Bafög-Nachweis 2× Hotspots)
 *
 * - Silver (1 ECTS) & Golden (3 ECTS) spinning tokens spawn across all rooms.
 * - Every 25s, "BAFÖG-NACHWEIS!" designates one random room as a 2× ECTS Hotspot!
 * - Ramming another driver knocks up to 3 of their ECTS flying onto the floor as grab-able drops!
 * - Highest ECTS total after 90s wins!
 */
import type {
  EctsState,
  EctsToken,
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
const TARGET_TOKEN_COUNT = 15
const HOTSPOT_DURATION_MS = 25_000
const PICKUP_RADIUS = 2.05
const RAM_SPILL_RADIUS = 1.95
const RAM_COOLDOWN_MS = 2_200

export function createEctsEngine(
  participants: MinigameParticipant[],
  ctx: MinigameSpawnContext,
  rng: () => number = Math.random
): IMinigameEngine {
  const byId = new Map(participants.map(p => [p.id, p]))
  const scoresByPlayerId: Record<string, number> = {}
  for (const p of participants) {
    scoresByPlayerId[p.id] = 0
  }

  let tokenSeq = 1
  const ramCooldowns = new Map<string, number>()

  function spawnToken(preferHotspot = false): EctsToken {
    const rooms = ctx.rooms
    let room = rooms[Math.floor(rng() * rooms.length)]!
    if (preferHotspot && state.hotspotRoomId) {
      const hr = rooms.find(r => r.id === state.hotspotRoomId)
      if (hr) room = hr
    }
    const angle = rng() * Math.PI * 2
    const dist = (0.35 + rng() * 0.65) * Math.min(3.8, room.radius)
    const isGold = rng() < 0.24
    return {
      id: `ects-${tokenSeq++}`,
      pos: [
        room.center[0] + Math.cos(angle) * dist,
        room.center[1] + 0.55,
        room.center[2] + Math.sin(angle) * dist
      ],
      value: isGold ? 6 : 3
    }
  }

  const firstHotspot = ctx.rooms[Math.floor(rng() * ctx.rooms.length)] ?? null
  const state: EctsState = {
    kind: 'ects_jagd',
    remainingMs: MATCH_DURATION_MS,
    tokens: [],
    hotspotRoomId: firstHotspot?.id ?? null,
    hotspotRoomName: firstHotspot?.name ?? null,
    hotspotCenter: firstHotspot ? [...firstHotspot.center] : null,
    hotspotRadius: firstHotspot ? Math.max(4.5, firstHotspot.radius + 1.5) : 5.5,
    hotspotRemainingMs: HOTSPOT_DURATION_MS,
    scoresByPlayerId,
    bannerText: firstHotspot
      ? `BAFÖG-HOTSPOT (2× ECTS): ${firstHotspot.name.toUpperCase()}!`
      : 'SAMMLE SO VIELE ECTS WIE MÖGLICH!'
  }

  for (let i = 0; i < TARGET_TOKEN_COUNT; i++) {
    state.tokens.push(spawnToken(i < 4))
  }

  function cloneState(): EctsState {
    return {
      ...state,
      tokens: state.tokens.map(t => ({ ...t, pos: [...t.pos] })),
      hotspotCenter: state.hotspotCenter ? [...state.hotspotCenter] : null,
      scoresByPlayerId: { ...state.scoresByPlayerId }
    }
  }

  function spillTokensFromVictim(victimPose: MinigamePlayerPose, attackerId: string, events: MinigameFeedEvent[], impulses: MinigameImpulseEvent[], dx: number, dz: number) {
    const victimScore = state.scoresByPlayerId[victimPose.id] ?? 0
    if (victimScore <= 0) return
    const dropCount = Math.min(3, Math.max(1, Math.floor(victimScore / 3)))
    const lostEcts = Math.min(victimScore, dropCount * 3)
    state.scoresByPlayerId[victimPose.id] = victimScore - lostEcts

    for (let i = 0; i < dropCount; i++) {
      const ang = (i / dropCount) * Math.PI * 2 + rng() * 0.6
      state.tokens.push({
        id: `ects-drop-${tokenSeq++}`,
        pos: [
          victimPose.x + Math.cos(ang) * 2.4,
          victimPose.y + 0.55,
          victimPose.z + Math.sin(ang) * 2.4
        ],
        value: 3,
        droppedById: victimPose.id,
        graceMs: 900
      })
    }

    const len = Math.hypot(dx, dz) || 1
    impulses.push({
      targetId: victimPose.id,
      impulseX: (dx / len) * 15,
      impulseY: 3.4,
      impulseZ: (dz / len) * 15
    })
    const aName = byId.get(attackerId)?.name ?? 'Rival'
    const vName = byId.get(victimPose.id)?.name ?? 'Student'
    events.push({
      text: `${aName} rammt ${vName} — ${dropCount} ECTS fliegen durchs Büro!`,
      badge: `-${dropCount} ECTS`,
      icon: 'i-lucide-coins',
      accent: 'yellow',
      actorId: attackerId
    })
  }

  function applyAction(action: MinigamePlayerAction, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const events: MinigameFeedEvent[] = []
    const impulses: MinigameImpulseEvent[] = []
    if (action.type === 'ram_bump' && state.remainingMs > 0) {
      const victimPose = poses.find(p => p.id === action.victimId)
      if (victimPose && (ramCooldowns.get(action.victimId) ?? 0) <= 0) {
        ramCooldowns.set(action.victimId, RAM_COOLDOWN_MS)
        spillTokensFromVictim(victimPose, action.attackerId, events, impulses, action.impulseX, action.impulseZ)
      }
    }
    return { state: cloneState(), impulses, events, finished: state.remainingMs <= 0 }
  }

  function step(dtSec: number, poses: MinigamePlayerPose[]): MinigameTickOutput {
    const dtMs = Math.max(0, dtSec * 1000)
    const events: MinigameFeedEvent[] = []
    const impulses: MinigameImpulseEvent[] = []
    if (state.remainingMs <= 0) {
      return { state: cloneState(), impulses, events, finished: true }
    }

    state.remainingMs = Math.max(0, state.remainingMs - dtMs)
    state.hotspotRemainingMs = Math.max(0, state.hotspotRemainingMs - dtMs)

    for (const [k, cd] of ramCooldowns.entries()) {
      const next = cd - dtMs
      if (next <= 0) ramCooldowns.delete(k)
      else ramCooldowns.set(k, next)
    }

    // Rotate 2× Bafög Hotspot every 25s
    if (state.hotspotRemainingMs <= 0 && ctx.rooms.length > 0) {
      const others = ctx.rooms.filter(r => r.id !== state.hotspotRoomId)
      const pick = (others.length > 0 ? others : ctx.rooms)[Math.floor(rng() * (others.length > 0 ? others.length : ctx.rooms.length))]!
      state.hotspotRoomId = pick.id
      state.hotspotRoomName = pick.name
      state.hotspotCenter = [...pick.center]
      state.hotspotRadius = Math.max(4.5, pick.radius + 1.5)
      state.hotspotRemainingMs = HOTSPOT_DURATION_MS
      state.bannerText = `BAFÖG-NACHWEIS! 2× ECTS IN „${pick.name.toUpperCase()}“!`
      events.push({
        text: `BAFÖG-NACHWEIS! Doppelte ECTS-Credits jetzt in ${pick.name}!`,
        badge: '2× HOTSPOT',
        icon: 'i-lucide-sparkles',
        accent: 'violet'
      })
      // Drop 3 bonus tokens into the new hotspot!
      for (let i = 0; i < 3; i++) {
        state.tokens.push(spawnToken(true))
      }
    }

    // Tick drop grace timers & collect tokens
    const remainingTokens: EctsToken[] = []
    for (const tok of state.tokens) {
      if (tok.graceMs && tok.graceMs > 0) {
        tok.graceMs = Math.max(0, tok.graceMs - dtMs)
      }
      let collected = false
      for (const pose of poses) {
        if (tok.droppedById === pose.id && (tok.graceMs ?? 0) > 0) continue
        const dx = pose.x - tok.pos[0]
        const dy = Math.abs(pose.y - tok.pos[1])
        const dz = pose.z - tok.pos[2]
        if (dy <= 2.3 && dx * dx + dz * dz <= PICKUP_RADIUS * PICKUP_RADIUS) {
          let mult = 1
          if (state.hotspotCenter) {
            const hdx = tok.pos[0] - state.hotspotCenter[0]
            const hdz = tok.pos[2] - state.hotspotCenter[2]
            if (hdx * hdx + hdz * hdz <= state.hotspotRadius * state.hotspotRadius) {
              mult = 2
            }
          }
          const gain = tok.value * mult
          state.scoresByPlayerId[pose.id] = (state.scoresByPlayerId[pose.id] ?? 0) + gain
          collected = true
          break
        }
      }
      if (!collected) {
        remainingTokens.push(tok)
      }
    }
    state.tokens = remainingTokens

    while (state.tokens.length < TARGET_TOKEN_COUNT) {
      state.tokens.push(spawnToken(rng() < 0.35))
    }

    // High-speed ram collisions knock ECTS out of slower rival!
    for (let i = 0; i < poses.length; i++) {
      for (let j = i + 1; j < poses.length; j++) {
        const a = poses[i]!
        const b = poses[j]!
        const dx = b.x - a.x
        const dy = Math.abs(b.y - a.y)
        const dz = b.z - a.z
        if (dy > 1.9 || dx * dx + dz * dz > RAM_SPILL_RADIUS * RAM_SPILL_RADIUS) continue
        if (a.speed > b.speed + 3.5 && (ramCooldowns.get(b.id) ?? 0) <= 0) {
          ramCooldowns.set(b.id, RAM_COOLDOWN_MS)
          spillTokensFromVictim(b, a.id, events, impulses, dx, dz)
        } else if (b.speed > a.speed + 3.5 && (ramCooldowns.get(a.id) ?? 0) <= 0) {
          ramCooldowns.set(a.id, RAM_COOLDOWN_MS)
          spillTokensFromVictim(a, b.id, events, impulses, -dx, -dz)
        }
      }
    }

    if (state.remainingMs <= 0) {
      state.bannerText = 'SEMESTERENDE! ECTS WERDEN GEZÄHLT!'
    }

    return {
      state: cloneState(),
      impulses,
      events,
      finished: state.remainingMs <= 0
    }
  }

  function getRankings(): MinigameRankingEntry[] {
    const sorted = [...participants].sort(
      (a, b) => (state.scoresByPlayerId[b.id] ?? 0) - (state.scoresByPlayerId[a.id] ?? 0)
    )
    return sorted.map((p, idx) => {
      const ects = state.scoresByPlayerId[p.id] ?? 0
      return {
        playerId: p.id,
        name: p.name,
        position: idx + 1,
        score: ects,
        scoreLabel: `${ects} ECTS`,
        kartId: p.kartId,
        avatar: p.avatar
      }
    })
  }

  return {
    modeId: 'ects_jagd',
    getState: cloneState,
    applyAction,
    step,
    getRankings
  }
}
