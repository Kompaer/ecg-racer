/**
 * Automated Verification Suite for Campus Achievements, Sync Codes, Anti-Solo Guard & Roster Progress.
 *
 * Run with:
 *   node --test tests/achievements.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyAchievementEvent,
  getAchievementsCatalog,
  mergeAchievementProfiles,
  normalizeProfileId
} from '../app/types/achievements.ts'
import type { PlayerAchievementProfile } from '../app/types/achievements.ts'

function makeProfile(id = 'UDE-7K4M-9P2Q'): PlayerAchievementProfile {
  return {
    profileId: id,
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: '2026-12-09T10:00:00.000Z',
    unlocked: {},
    stats: {},
    uniqueItemsUsed: [],
    avatarsPlayed: [],
    avatarsWon: [],
    avatarModeWins: []
  }
}

test('1. Editable achievements.json catalog has unique IDs, all difficulties & icon/image support', () => {
  const catalog = getAchievementsCatalog()
  assert.ok(catalog.length >= 50, `Expected >= 50 achievements, got ${catalog.length}`)

  const ids = new Set<string>()
  const diffs = new Set<string>()
  for (const a of catalog) {
    assert.ok(!ids.has(a.id), `Duplicate achievement id: ${a.id}`)
    ids.add(a.id)
    diffs.add(a.difficulty)
    assert.ok(a.title.length > 0)
    assert.ok(a.description.length > 0)
    assert.ok(a.color.startsWith('#'))
    assert.ok(a.icon || a.image, `Achievement ${a.id} must have icon or image`)
  }
  assert.ok(diffs.has('easy') && diffs.has('medium') && diffs.has('hard') && diffs.has('legend'))
})

test('2. Passport Sync Code normalization accepts friendly formats & rejects invalid ones', () => {
  assert.equal(normalizeProfileId('ude-7k4m-9p2q'), 'UDE-7K4M-9P2Q')
  assert.equal(normalizeProfileId('UDE7K4M9P2Q'), 'UDE-7K4M-9P2Q')
  assert.equal(normalizeProfileId('7k4m9p2q'), 'UDE-7K4M-9P2Q')
  assert.equal(normalizeProfileId('not-valid'), null)
  assert.equal(normalizeProfileId(''), null)
})

test('3. Racing achievements unlock accurately with >= 2 participants (200cc, Mirror, Legend, Shelf, Clean, Chaos, Ghost, Drifts, Items)', () => {
  const p = makeProfile()

  const firstWin = applyAchievementEvent(p, {
    type: 'race_finish',
    participantCount: 4,
    faceId: 'david',
    finished: true,
    position: 1,
    speedClass: '200cc',
    mirrored: true,
    chaosRuleCount: 2,
    kartId: 'shelf',
    cleanRun: true,
    beatGhost: true
  })
  const ids = firstWin.map(a => a.id)
  assert.ok(ids.includes('race_first_finish'))
  assert.ok(ids.includes('race_first_win'))
  assert.ok(ids.includes('race_200cc_win'))
  assert.ok(ids.includes('race_mirror_win'))
  assert.ok(ids.includes('race_200cc_mirror_legend'))
  assert.ok(ids.includes('race_chaos_win'))
  assert.ok(ids.includes('race_shelf_win'))
  assert.ok(ids.includes('race_clean_win'))
  assert.ok(ids.includes('race_ghost_beater'))

  // Re-sending the exact same win should NOT re-unlock single-shot achievements
  const repeat = applyAchievementEvent(p, {
    type: 'race_finish',
    participantCount: 4,
    faceId: 'david',
    finished: true,
    position: 1,
    speedClass: '200cc',
    mirrored: true
  })
  assert.equal(repeat.length, 0)

  // Ultra turbo & all 8 unique items
  const driftRes = applyAchievementEvent(p, { type: 'drift_turbo', participantCount: 2, driftTier: 3 })
  assert.ok(driftRes.some(a => a.id === 'race_drift_first'))
  assert.ok(driftRes.some(a => a.id === 'race_ultra_turbo_1'))

  const allItems = [
    'mushroom', 'klausuren', 'overhead_projector', 'rammbock',
    'vr_teleport', 'fanta_bottle', 'eduroam_lag', 'kaffee_flatrate'
  ]
  let unlockedAllItems = false
  for (const itemId of allItems) {
    const res = applyAchievementEvent(p, { type: 'item_used', participantCount: 2, itemId })
    if (res.some(a => a.id === 'race_all_items')) unlockedAllItems = true
  }
  assert.equal(unlockedAllItems, true)
})

test('4. Minigame, MMS, Secret & Social achievements + Device Sync Profile Merge', () => {
  const devA = makeProfile('UDE-AAAA-1111')
  const devB = makeProfile('UDE-BBBB-2222')

  applyAchievementEvent(devA, { type: 'mms_finish', participantCount: 3, faceId: 'vera', won: true, mmsHoldMs: 1200 })
  applyAchievementEvent(devA, { type: 'minigame_finish', participantCount: 5, faceId: 'vera', gameMode: 'achtung_security', won: true, role: 'guard' })
  applyAchievementEvent(devA, { type: 'minigame_finish', participantCount: 4, faceId: 'vera', gameMode: 'ects_jagd', won: true, score: 34 })
  applyAchievementEvent(devA, { type: 'minigame_finish', participantCount: 4, faceId: 'vera', gameMode: 'le_sumo', won: true, koCount: 3 })
  assert.ok(devA.unlocked.mms_untouchable)
  assert.ok(devA.unlocked.security_guard_sweep)
  assert.ok(devA.unlocked.ects_30_single)
  assert.ok(devA.unlocked.sumo_3_kos)

  applyAchievementEvent(devB, { type: 'fanta_slip', participantCount: 2 })
  applyAchievementEvent(devB, { type: 'unstuck_used', participantCount: 2 })
  applyAchievementEvent(devB, { type: 'lobby_chat' })
  applyAchievementEvent(devB, { type: 'spectator_vote' })
  applyAchievementEvent(devB, { type: 'item_used', participantCount: 2, itemId: 'vr_teleport' })

  mergeAchievementProfiles(devA, devB)
  assert.ok(devA.unlocked.mms_untouchable)
  assert.ok(devA.unlocked.race_fanta_slip)
  assert.ok(devA.unlocked.race_unstuck_secret)
  assert.ok(devA.unlocked.social_chat)
  assert.ok(devA.unlocked.social_spectator_vote)
  assert.ok(devA.uniqueItemsUsed.includes('vr_teleport'))
})

test('5. Custom & Creative Achievements: VR Clutch, Bachelor/Master ECTS, Security 4-in-60s, HiWi Hold, SuMo Loser, Campus-FM & more', () => {
  const p = makeProfile('UDE-5555-9999')

  const resRace = applyAchievementEvent(p, {
    type: 'race_finish',
    participantCount: 4,
    faceId: 'marius',
    finished: true,
    position: 1,
    vrLastToFirstClutch: true,
    winMarginMs: 240,
    raceRammbockHits: 3,
    raceFantaSlips: 3,
    hitByEduroam: true,
    hitByKlausuren: true
  })
  const raceIds = resRace.map(a => a.id)
  assert.ok(raceIds.includes('race_vr_clutch_win'))
  assert.ok(raceIds.includes('race_photo_finish'))
  assert.ok(raceIds.includes('race_rammbock_spree'))
  assert.ok(raceIds.includes('race_fanta_magnet'))
  assert.ok(raceIds.includes('race_win_despite_eduroam'))
  assert.ok(raceIds.includes('race_win_despite_klausuren'))

  const resEcts = applyAchievementEvent(p, {
    type: 'minigame_finish',
    participantCount: 3,
    gameMode: 'ects_jagd',
    won: true,
    score: 306
  })
  assert.ok(resEcts.some(a => a.id === 'ects_180_bachelor'))
  assert.ok(resEcts.some(a => a.id === 'ects_300_master'))

  const resSec = applyAchievementEvent(p, {
    type: 'minigame_finish',
    participantCount: 5,
    gameMode: 'achtung_security',
    won: true,
    role: 'guard',
    securityCaughtWithin60s: 4
  })
  assert.ok(resSec.some(a => a.id === 'security_speedrun_4'))

  const resHiwiFail = applyAchievementEvent(p, {
    type: 'minigame_finish',
    participantCount: 3,
    gameMode: 'hiwi_delivery',
    won: true,
    hiwiHoldMs: 50_000,
    hiwiMatchDurationMs: 90_000,
    hiwiDeliveries: 1
  })
  assert.ok(!resHiwiFail.some(a => a.id === 'hiwi_its_mine_now'))

  const resHiwiOk = applyAchievementEvent(p, {
    type: 'minigame_finish',
    participantCount: 3,
    gameMode: 'hiwi_delivery',
    won: false,
    hiwiHoldMs: 46_000,
    hiwiMatchDurationMs: 90_000,
    hiwiDeliveries: 0
  })
  assert.ok(resHiwiOk.some(a => a.id === 'hiwi_its_mine_now'))

  const resSumo = applyAchievementEvent(p, {
    type: 'minigame_finish',
    participantCount: 4,
    gameMode: 'le_sumo',
    won: false,
    sumoFirstOutRounds: 3
  })
  assert.ok(resSumo.some(a => a.id === 'sumo_first_out_loser'))

  let unlockedCampusFm = false
  for (let i = 0; i < 10; i++) {
    const out = applyAchievementEvent(p, { type: 'music_changed' })
    if (out.some(a => a.id === 'social_campus_fm')) unlockedCampusFm = true
  }
  assert.equal(unlockedCampusFm, true)

  assert.ok(applyAchievementEvent(p, { type: 'kaffee_flatrate_spree', participantCount: 2, kaffeeSpamsInBurst: 5 }).some(a => a.id === 'race_kaffee_flatrate_5'))
  assert.ok(applyAchievementEvent(p, { type: 'puddle_drift', participantCount: 2 }).some(a => a.id === 'race_puddle_surfer'))
  assert.ok(applyAchievementEvent(p, { type: 'splitscreen_started' }).some(a => a.id === 'social_splitscreen_play'))
})

test('6. Anti-Solo Guard: playing alone (participantCount < 2) cannot unlock ANY in-round achievements', () => {
  const p = makeProfile('UDE-SOLO-0001')

  assert.equal(applyAchievementEvent(p, { type: 'race_finish', participantCount: 1, faceId: 'david', finished: true, position: 1, speedClass: '200cc', mirrored: true }).length, 0)
  assert.equal(applyAchievementEvent(p, { type: 'drift_turbo', participantCount: 1, driftTier: 3 }).length, 0)
  assert.equal(applyAchievementEvent(p, { type: 'fanta_slip', participantCount: 1 }).length, 0)
  assert.equal(applyAchievementEvent(p, { type: 'top_speed', participantCount: 1, speedKmh: 150 }).length, 0)
  assert.equal(applyAchievementEvent(p, { type: 'minigame_finish', participantCount: 1, faceId: 'david', gameMode: 'ects_jagd', won: true, score: 350 }).length, 0)
  assert.equal(applyAchievementEvent(p, { type: 'mms_finish', faceId: 'david', won: true, mmsHoldMs: 0 }).length, 0)
  assert.equal(Object.keys(p.unlocked).length, 0)
  assert.equal(p.avatarsPlayed.length, 0)

  // Non-round social actions (Lobby Chat, Campus-FM) still work outside a round
  assert.ok(applyAchievementEvent(p, { type: 'lobby_chat' }).some(a => a.id === 'social_chat'))
})

test('7. Character Roster Mastery: Who am I?, We are Awesome, and This is getting out of Hand (8 avatars × 7 modes)', () => {
  const p = makeProfile('UDE-ROST-ER88')
  const avatars = ['anastasia', 'marius', 'julius', 'vera', 'sophia', 'richard', 'lars', 'david']
  const modes = ['grand_prix', 'mms_klausur', 'workday_begins', 'achtung_security', 'hiwi_delivery', 'ects_jagd', 'le_sumo']

  // Playing (without winning) as all 8 avatars unlocks "Who am I?" ONLY
  for (const faceId of avatars) {
    applyAchievementEvent(p, {
      type: 'race_finish',
      participantCount: 2,
      faceId,
      finished: true,
      position: 2
    })
  }
  assert.ok(p.unlocked.roster_who_am_i, 'Expected Who am I? unlocked')
  assert.ok(!p.unlocked.roster_we_are_awesome, 'Should NOT unlock We are Awesome without wins')
  assert.equal(p.stats.avatarsPlayedCount, 8)

  // Winning once as every avatar in Grand Prix unlocks "We are Awesome"
  for (const faceId of avatars) {
    applyAchievementEvent(p, {
      type: 'race_finish',
      participantCount: 2,
      faceId,
      finished: true,
      position: 1
    })
  }
  assert.ok(p.unlocked.roster_we_are_awesome, 'Expected We are Awesome unlocked')
  assert.ok(!p.unlocked.roster_out_of_hand, 'Should NOT unlock This is getting out of Hand with only 1 mode')
  assert.equal(p.stats.avatarModeWinsCount, 8)

  // Winning as every avatar across the remaining 6 modes unlocks "This is getting out of Hand" (56/56!)
  for (const mode of modes.slice(1)) {
    for (const faceId of avatars) {
      if (mode === 'mms_klausur') {
        applyAchievementEvent(p, { type: 'mms_finish', participantCount: 2, faceId, won: true, mmsHoldMs: 5000 })
      } else {
        applyAchievementEvent(p, { type: 'minigame_finish', participantCount: 2, faceId, gameMode: mode, won: true })
      }
    }
  }
  assert.equal(p.stats.avatarModeWinsCount, 56)
  assert.ok(p.unlocked.roster_out_of_hand, 'Expected This is getting out of Hand unlocked at 56/56')
})
