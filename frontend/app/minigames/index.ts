/**
 * Unified Factory & Results Adapter for all 6 Modular Campus Minigames.
 */
import type { ArenaMinigameModeId } from '~/types/gameModes'
import { pointsForPosition } from '~/types/race'
import type { RaceResultEntry, RaceResults } from '~/types/race'
import type {
  IMinigameEngine,
  MinigameParticipant,
  MinigameSpawnContext
} from './types'
import { createWorkdayEngine } from './engines/workdayEngine'
import { createSecurityEngine } from './engines/securityEngine'
import { createHiwiEngine } from './engines/hiwiEngine'
import { createEctsEngine } from './engines/ectsEngine'
import { createSumoEngine } from './engines/sumoEngine'

export function createMinigameEngine(
  modeId: ArenaMinigameModeId,
  participants: MinigameParticipant[],
  ctx: MinigameSpawnContext,
  opts?: { preferredGuardId?: string, rng?: () => number }
): IMinigameEngine {
  switch (modeId) {
    case 'workday_begins':
      return createWorkdayEngine(participants, ctx, opts?.rng)
    case 'achtung_security':
      return createSecurityEngine(participants, ctx, opts)
    case 'hiwi_delivery':
      return createHiwiEngine(participants, ctx, opts?.rng)
    case 'ects_jagd':
      return createEctsEngine(participants, ctx, opts?.rng)
    case 'le_sumo':
      return createSumoEngine(participants, ctx)
  }
}

export function buildMinigameRaceResults(params: {
  raceId: string
  courseId: string
  courseName: string
  modeId: ArenaMinigameModeId
  engine: IMinigameEngine
}): RaceResults {
  const rankings = params.engine.getRankings()
  const entries: RaceResultEntry[] = rankings.map(r => ({
    playerId: r.playerId,
    name: r.name,
    position: r.position,
    finished: true,
    timeMs: null,
    bestLapMs: null,
    points: pointsForPosition(r.position),
    scoreLabel: r.scoreLabel,
    kartId: r.kartId,
    avatar: r.avatar
  }))

  return {
    raceId: params.raceId,
    courseId: params.courseId,
    courseName: params.courseName,
    laps: 1,
    gameMode: params.modeId,
    finishedAt: Date.now(),
    entries
  }
}

export * from './types'
export { extractMinigameSpawnContext } from './engines/spawnContext'
export { createFirstPersonSecurityController } from './controllers/firstPersonSecurityController'
export { createPropHideController } from './controllers/propHideController'
export { createKartMinigameController } from './controllers/kartMinigameController'
