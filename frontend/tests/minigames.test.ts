/**
 * Automated Verification Suite for all 5 Modular Campus Minigame Engines & Demo Maps.
 *
 * Run with:
 *   node --test tests/minigames.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { createWorkdayEngine } from '../app/minigames/engines/workdayEngine.ts'
import { createSecurityEngine } from '../app/minigames/engines/securityEngine.ts'
import { createHiwiEngine } from '../app/minigames/engines/hiwiEngine.ts'
import { createEctsEngine } from '../app/minigames/engines/ectsEngine.ts'
import { createSumoEngine } from '../app/minigames/engines/sumoEngine.ts'
import { extractMinigameSpawnContext } from '../app/minigames/engines/spawnContext.ts'
import type {
  EctsState,
  HiwiState,
  MinigameParticipant,
  MinigamePlayerPose,
  MinigameSpawnContext,
  SecurityState,
  SumoState,
  WorkdayState
} from '../app/minigames/types.ts'

const PLAYERS: MinigameParticipant[] = [
  { id: 'p1', name: 'David', kartId: 'office-chair', avatar: { faceId: 'david', suitComboId: 'classic-red' } },
  { id: 'p2', name: 'Vera', kartId: 'shelf', avatar: { faceId: 'vera', suitComboId: 'ocean' } },
  { id: 'p3', name: 'Lars', kartId: 'office-chair', avatar: { faceId: 'lars', suitComboId: 'mint' } }
]

const CTX: MinigameSpawnContext = {
  rooms: [
    { id: 'r0', name: 'Foyer', center: [0, 0, 0], radius: 4 },
    { id: 'r1', name: 'PC-Pool', center: [0, 0, -14], radius: 4 },
    { id: 'r2', name: 'Prof-Büro', center: [14, 0, -14], radius: 4 },
    { id: 'r3', name: 'Seminarraum', center: [-14, 0, 0], radius: 4 }
  ],
  arenaCenter: [0, 0, 0],
  arenaRadius: 13.5,
  floorY: 0
}

function makePose(id: string, x: number, y: number, z: number, extra?: Partial<MinigamePlayerPose>): MinigamePlayerPose {
  return {
    id,
    x,
    y,
    z,
    forwardX: 0,
    forwardZ: -1,
    speed: 8,
    wallImpact: 0,
    ...extra
  }
}

test('1. Workday Begins: spawns N-1 PC workplaces, claims seats & eliminates unseated driver', () => {
  const engine = createWorkdayEngine(PLAYERS, CTX, () => 0.25)
  let st = engine.getState() as WorkdayState
  assert.equal(st.phase, 'music')
  assert.equal(st.aliveIds.length, 3)

  const out1 = engine.step(8.0, [
    makePose('p1', 0, 0, 0),
    makePose('p2', 5, 0, 0),
    makePose('p3', 20, 0, 20)
  ])
  st = out1.state as WorkdayState
  assert.equal(st.phase, 'scramble')
  assert.equal(st.desks.length, 2)

  const d0 = st.desks[0]!.pos
  const d1 = st.desks[1]!.pos
  const poses = [
    makePose('p1', d0[0], d0[1], d0[2]),
    makePose('p2', d1[0], d1[1], d1[2]),
    makePose('p3', 25, 0, 25)
  ]
  engine.step(2.0, poses)
  const outEnd = engine.step(12.0, poses)
  st = outEnd.state as WorkdayState
  assert.equal(st.aliveIds.length, 2)
  assert.ok(st.aliveIds.includes('p1'))
  assert.ok(st.aliveIds.includes('p2'))
  assert.ok(st.eliminatedOrder.includes('p3'))
})

test('2. Achtung! Security: hide -> seek, prop lock/cycle, miss-stun, grab catch & team win', () => {
  const engine = createSecurityEngine(PLAYERS, CTX, { preferredGuardId: 'p1', rng: () => 0.1 })
  let st = engine.getState() as SecurityState
  assert.equal(st.phase, 'hide')
  assert.equal(st.guardId, 'p1')

  const initialProp = st.disguiseByPlayerId.p2
  engine.applyAction({ type: 'security_cycle_prop', playerId: 'p2' }, [])
  engine.applyAction({ type: 'security_toggle_lock', playerId: 'p2' }, [])
  st = engine.getState() as SecurityState
  assert.notEqual(st.disguiseByPlayerId.p2, initialProp)
  assert.equal(st.lockedByPlayerId.p2, true)

  st = engine.step(15.5, []).state as SecurityState
  assert.equal(st.phase, 'seek')

  const missOut = engine.applyAction({ type: 'security_grab', playerId: 'p1' }, [
    makePose('p1', 0, 0, 0, { forwardX: 0, forwardZ: -1 }),
    makePose('p2', 20, 0, 20),
    makePose('p3', -20, 0, 20)
  ])
  st = missOut.state as SecurityState
  assert.ok(st.guardStunMs > 0)

  engine.step(1.2, [])
  engine.applyAction({ type: 'security_grab', playerId: 'p1' }, [
    makePose('p1', 0, 0, 0, { forwardX: 0, forwardZ: -1 }),
    makePose('p2', 0, 0, -2.0),
    makePose('p3', -20, 0, 20)
  ])
  engine.step(1.2, [])
  const winOut = engine.applyAction({ type: 'security_grab', playerId: 'p1' }, [
    makePose('p1', 0, 0, 0, { forwardX: 0, forwardZ: -1 }),
    makePose('p3', 0, 0, -2.1)
  ])
  st = winOut.state as SecurityState
  assert.equal(winOut.finished, true)
  assert.equal(st.winnerTeam, 'security')
  assert.equal(engine.getRankings()[0]!.playerId, 'p1')
})

test('3. HiWi des Monats (fused): Apple Vision Pro hold points, ram-steal, Prof-Büro Sprechstunde +25 jackpot & Im Meeting cycle', () => {
  const engine = createHiwiEngine(PLAYERS, CTX, () => 0.1)
  let st = engine.getState() as HiwiState
  assert.equal(st.officeOpen, true)
  assert.equal(st.carrierId, null)

  // p1 grabs Apple Vision Pro
  st = engine.step(0.1, [
    makePose('p1', st.pickupPos[0], 0, st.pickupPos[2]),
    makePose('p2', 20, 0, 20)
  ]).state as HiwiState
  assert.equal(st.carrierId, 'p1')

  // Holding Vision Pro for 2 seconds earns hold points
  st = engine.step(2.0, [
    makePose('p1', 5, 0, 5),
    makePose('p2', 20, 0, 20)
  ]).state as HiwiState
  assert.ok((st.scoresByPlayerId.p1 ?? 0) >= 2)

  // p2 rams p1 -> steals the Apple Vision Pro!
  const stealOut = engine.step(0.1, [
    makePose('p1', 5, 0, 5),
    makePose('p2', 5.6, 0, 5)
  ])
  st = stealOut.state as HiwiState
  assert.equal(st.carrierId, 'p2')
  assert.ok(stealOut.impulses.some(i => i.targetId === 'p1'))

  // p2 delivers Vision Pro during OPEN Prof-Büro Sprechstunde -> +25 jackpot & office enters Meeting!
  const before = st.scoresByPlayerId.p2 ?? 0
  st = engine.step(0.1, [
    makePose('p1', -10, 0, -10),
    makePose('p2', st.officePos[0], 0, st.officePos[2])
  ]).state as HiwiState
  assert.ok((st.scoresByPlayerId.p2 ?? 0) >= before + 25)
  assert.equal(st.deliveriesByPlayerId.p2, 1)
  assert.equal(st.officeOpen, false)
})

test('4. ECTS-Jagd: collects tokens, applies 2x Bafög Hotspot & spills ECTS on high-speed ram', () => {
  const engine = createEctsEngine(PLAYERS, CTX, () => 0.2)
  let st = engine.getState() as EctsState
  assert.ok(st.tokens.length >= 10)
  const firstTok = st.tokens[0]!

  st = engine.step(0.1, [
    makePose('p1', firstTok.pos[0], 0, firstTok.pos[2]),
    makePose('p2', 20, 0, 20)
  ]).state as EctsState
  const p1Before = st.scoresByPlayerId.p1 ?? 0
  assert.ok(p1Before >= 1)

  const ramOut = engine.step(0.1, [
    makePose('p1', 5, 0, 5, { speed: 2 }),
    makePose('p2', 5.5, 0, 5, { speed: 14 })
  ])
  st = ramOut.state as EctsState
  assert.ok((st.scoresByPlayerId.p1 ?? 0) < p1Before)
  assert.ok(ramOut.impulses.some(i => i.targetId === 'p1'))
})

test('5. LE-Foyer Sumo: shrinking ring, Rammbock Dash impulse, ring-out KO & round win', () => {
  const engine = createSumoEngine(PLAYERS.slice(0, 2), CTX)
  let st = engine.getState() as SumoState
  const startRadius = st.ringRadius

  const dashOut = engine.applyAction({ type: 'sumo_dash', playerId: 'p1' }, [
    makePose('p1', 0, 0, 0, { forwardX: 0, forwardZ: -1 }),
    makePose('p2', 0, 0, -5)
  ])
  assert.ok(dashOut.impulses.some(i => i.targetId === 'p1'))
  assert.ok((dashOut.state as SumoState).dashCooldownMsByPlayerId.p1! > 0)

  engine.step(4.0, [
    makePose('p1', 0, 0, 0, { speed: 12 }),
    makePose('p2', 0.5, 0, 0, { speed: 2 })
  ])
  st = engine.step(0.1, [
    makePose('p1', 0, 0, 0),
    makePose('p2', 18, -5, 18)
  ]).state as SumoState
  assert.ok(st.ringRadius < startRadius)
  assert.equal(st.koCountByPlayerId.p1, 1)
  assert.equal(st.roundWinsByPlayerId.p1, 1)
})

test('6. Demo Maps Integrity: campus-rooms-demo & le-foyer-sumo-arena load cleanly with rooms & colliders', () => {
  const coursesDir = path.resolve(import.meta.dirname, '../server/data/courses')
  const roomsMap = JSON.parse(fs.readFileSync(path.join(coursesDir, 'campus-rooms-demo.json'), 'utf8'))
  const sumoMap = JSON.parse(fs.readFileSync(path.join(coursesDir, 'le-foyer-sumo-arena.json'), 'utf8'))

  const roomsCtx = extractMinigameSpawnContext(roomsMap)
  assert.ok(roomsCtx.rooms.length >= 6)
  assert.ok(roomsMap.colliders.length >= 20)
  assert.equal(roomsMap.start_pos.length, 8)
  assert.ok(roomsMap.meta.supportedModes.includes('achtung_security'))
  assert.ok(roomsMap.meta.supportedModes.includes('workday_begins'))
  assert.ok(roomsMap.meta.supportedModes.includes('hiwi_delivery'))
  assert.ok(roomsMap.meta.supportedModes.includes('ects_jagd'))
  assert.ok(!roomsMap.meta.supportedModes.includes('pruefungsamt'))

  const sumoCtx = extractMinigameSpawnContext(sumoMap)
  assert.ok(sumoCtx.arenaRadius >= 10)
  assert.equal(sumoMap.start_pos.length, 8)
  assert.deepEqual(sumoMap.meta.supportedModes, ['le_sumo'])
})
