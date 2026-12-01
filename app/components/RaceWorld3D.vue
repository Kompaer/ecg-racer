<script setup lang="ts">
import { shallowRef, ref, computed, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useLoop } from '@tresjs/core'
import { RigidBody, useRapier, type ExposedRigidBody } from '@tresjs/rapier'
import { useGameState, type RacerState } from '~/composables/useGameState'
import {
  buildTrackGeometry,
  findClosestTrackSample,
  getSampleAtT,
  rollItemForRank,
  ITEMS,
  type ItemType
} from '~/utils/gameData'
import { getClonedModel } from '~/utils/modelLoader'
import { soundFX } from '~/utils/sound'

const {
  currentScreen,
  selectedTrack,
  botDifficulty,
  racePhase,
  countdownStage,
  raceElapsedMs,
  isPaused,
  cameraDistanceMode,
  lookBackActive,
  racers,
  playerRacer,
  hazards,
  lightningFlashTimer,
  playerInput,
  pushFeed,
  initRacersForTrack
} = useGameState()

const { onBeforeStep } = useRapier()
const { onBeforeRender } = useLoop()

const builtTrack = computed(() => buildTrackGeometry(selectedTrack.value))

// Initialize racers on mount
initRacersForTrack(builtTrack.value.spawnSlots)

// Refs to Rapier RigidBodies and Visual 3D Groups for each racer
const kartBodyRefs = new Map<string, ExposedRigidBody>()
const kartVisualRefs = new Map<string, THREE.Group>()

function setKartBodyRef(id: string, el: unknown) {
  if (el) {
    kartBodyRefs.set(id, el as ExposedRigidBody)
  } else {
    kartBodyRefs.delete(id)
  }
}

function setKartVisualRef(id: string, el: unknown) {
  if (el) {
    kartVisualRefs.set(id, el as THREE.Group)
  } else {
    kartVisualRefs.delete(id)
  }
}

// Camera ref for smooth chase camera tracking
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const currentCamPos = new THREE.Vector3(0, 8, 15)
const currentCamLook = new THREE.Vector3(0, 2, 0)
let cameraInitialized = false

// Loaded 3D Scenery Props & Start Gate
const sceneryContainerRef = shallowRef<THREE.Group | null>(null)
const itemBoxSpinRef = ref(0)

async function populateSceneryModels() {
  const container = sceneryContainerRef.value
  if (!container) return
  while (container.children.length > 0) {
    container.remove(container.children[0]!)
  }

  const trackData = builtTrack.value

  // Start/Finish Overhead Lights Gate
  try {
    const gate = await getClonedModel('/models/overheadLights.glb', {
      targetSize: selectedTrack.value.roadWidth + 4.5,
      castShadow: true,
      receiveShadow: true
    })
    gate.position.set(
      trackData.startLineTransform.position[0],
      trackData.startLineTransform.position[1],
      trackData.startLineTransform.position[2]
    )
    gate.rotation.y = trackData.startLineTransform.rotationY
    container.add(gate)
  } catch {
    // Fallback gate arch is rendered in template
  }

  // Trackside Props (Trees, Tents, Pylons, Grandstands, Checkered Flags)
  const modelMap: Record<string, string> = {
    treeLarge: '/models/treeLarge.glb',
    treeSmall: '/models/treeSmall.glb',
    tent: '/models/tent.glb',
    pylon: '/models/pylon.glb',
    grandStand: '/models/grandStandCovered.glb',
    flagCheckers: '/models/flagCheckers.glb'
  }

  for (const prop of trackData.sceneryProps) {
    const url = modelMap[prop.model]
    if (!url) continue
    try {
      const mdl = await getClonedModel(url, {
        targetSize: prop.scale,
        rotationY: prop.rotationY,
        castShadow: true,
        receiveShadow: true
      })
      mdl.position.set(prop.position[0], prop.position[1], prop.position[2])
      container.add(mdl)
    } catch {
      // Ignore individual prop load failure
    }
  }
}

// Countdown Timer Sequence
let countdownTimeouts: ReturnType<typeof setTimeout>[] = []

function startCountdownSequence() {
  countdownTimeouts.forEach(clearTimeout)
  countdownTimeouts = []
  racePhase.value = 'countdown'
  countdownStage.value = 3
  soundFX.playCountdown(3)

  countdownTimeouts.push(
    setTimeout(() => {
      countdownStage.value = 2
      soundFX.playCountdown(2)
    }, 1000),
    setTimeout(() => {
      countdownStage.value = 1
      soundFX.playCountdown(1)
    }, 2000),
    setTimeout(() => {
      countdownStage.value = 0
      racePhase.value = 'racing'
      soundFX.playCountdown(0)
      pushFeed('🏁 GO! Race started!', '#22c55e')
    }, 3000),
    setTimeout(() => {
      countdownStage.value = -1
    }, 4000)
  )
}

onMounted(() => {
  populateSceneryModels()
  startCountdownSequence()
})

onUnmounted(() => {
  countdownTimeouts.forEach(clearTimeout)
  soundFX.updateEngineSound(0, false, false)
})

// Trigger Item Action for any racer (Player or AI Bot)
function activateRacerItem(racer: RacerState) {
  const item = racer.currentItem
  if (!item || racer.itemRouletteTimer > 0) return
  racer.currentItem = null

  const forwardX = Math.sin(racer.yaw)
  const forwardZ = Math.cos(racer.yaw)

  if (item === 'mushroom') {
    racer.boostTimer = Math.max(racer.boostTimer, 2.2)
    racer.boostMultiplier = 1.38
    if (racer.isPlayer) soundFX.playBoost()
    pushFeed(`🍄 ${racer.character.name} used a Turbo Mushroom!`, racer.character.color)
  } else if (item === 'star') {
    racer.starTimer = 6.0
    racer.boostTimer = Math.max(racer.boostTimer, 6.0)
    racer.boostMultiplier = 1.32
    racer.shrinkTimer = 0
    if (racer.isPlayer) soundFX.playBoost()
    pushFeed(`⭐ ${racer.character.name} activated SUPER STAR!`, '#facc15')
  } else if (item === 'lightning') {
    lightningFlashTimer.value = 0.65
    soundFX.playLightning()
    pushFeed(`⚡ ${racer.character.name} struck rivals with Thunderbolt!`, '#38bdf8')
    for (const other of racers.value) {
      if (other.id !== racer.id && other.starTimer <= 0) {
        other.spinOutTimer = 1.25
        other.shrinkTimer = 5.5
        other.speed *= 0.35
      }
    }
  } else if (item === 'banana') {
    if (racer.isPlayer) soundFX.playDropBanana()
    hazards.value.push({
      id: `haz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'banana',
      ownerId: racer.id,
      position: [
        racer.position[0] - forwardX * 2.8,
        racer.position[1] - 0.6,
        racer.position[2] - forwardZ * 2.8
      ],
      velocity: [0, 0, 0],
      yaw: racer.yaw,
      trackT: racer.trackT,
      ttl: 28,
      active: true
    })
  } else if (item === 'green_shell' || item === 'red_shell') {
    if (racer.isPlayer) soundFX.playShootShell()
    const shellSpeed = 76
    // Find target ahead if red shell
    let targetId: string | undefined
    if (item === 'red_shell') {
      const ahead = racers.value
        .filter(r => r.id !== racer.id)
        .sort((a, b) => a.rank - b.rank)
      const targetRacer = ahead.find(r => r.rank < racer.rank) ?? ahead[0]
      targetId = targetRacer?.id
    }
    hazards.value.push({
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: item,
      ownerId: racer.id,
      position: [
        racer.position[0] + forwardX * 3.1,
        racer.position[1] - 0.4,
        racer.position[2] + forwardZ * 3.1
      ],
      velocity: [forwardX * shellSpeed, 0, forwardZ * shellSpeed],
      yaw: racer.yaw,
      trackT: (racer.trackT + 0.01) % 1,
      targetRacerId: targetId,
      ttl: 9,
      active: true
    })
  }
}

// Track previous drift button state to detect hop & drift release
let prevPlayerDriftPressed = false

// Rapier Fixed Physics Step Callback
onBeforeStep((dt) => {
  if (isPaused.value) return

  const trackData = builtTrack.value
  const samples = trackData.samples
  const halfRoad = selectedTrack.value.roadWidth * 0.5

  if (racePhase.value === 'racing') {
    raceElapsedMs.value += dt * 1000
  }

  if (lightningFlashTimer.value > 0) {
    lightningFlashTimer.value = Math.max(0, lightningFlashTimer.value - dt)
  }

  // Respawn timers for item boxes and coins
  for (const box of trackData.itemBoxes) {
    if (!box.active) {
      box.respawnTimer -= dt
      if (box.respawnTimer <= 0) box.active = true
    }
  }
  for (const coin of trackData.coins) {
    if (!coin.active) {
      coin.respawnTimer -= dt
      if (coin.respawnTimer <= 0) coin.active = true
    }
  }

  // Handle Player manual track reset ('R' key)
  if (playerInput.resetKart && playerRacer.value) {
    playerInput.resetKart = false
    const pr = playerRacer.value
    const smp = getSampleAtT(samples, pr.trackT)
    const rb = kartBodyRefs.get(pr.id)?.instance
    if (rb) {
      rb.setTranslation({ x: smp.position.x, y: smp.position.y + 1.8, z: smp.position.z }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      pr.yaw = Math.atan2(smp.tangent.x, smp.tangent.z)
      pr.speed = 0
    }
  }

  // Check player item trigger
  if (playerInput.useItem && playerRacer.value && racePhase.value === 'racing') {
    playerInput.useItem = false
    activateRacerItem(playerRacer.value)
  }

  // Difficulty speed scale for bots
  const diffMult =
    botDifficulty.value === '100cc' ? 0.88 : botDifficulty.value === '150cc' ? 0.97 : 1.05

  // Step each Kart
  for (let rIdx = 0; rIdx < racers.value.length; rIdx++) {
    const racer = racers.value[rIdx]!
    const rbWrapper = kartBodyRefs.get(racer.id)
    const rb = rbWrapper?.instance
    if (!rb) continue

    const pos = rb.translation()
    const vel = rb.linvel()

    // Lock karts in place during 3-2-1 countdown
    if (racePhase.value === 'countdown') {
      const slot = trackData.spawnSlots[rIdx]
      if (slot) {
        rb.setTranslation(
          { x: slot.position[0], y: slot.position[1], z: slot.position[2] },
          true
        )
        rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      }
      continue
    }

    // Decrement active timers
    if (racer.itemRouletteTimer > 0) {
      racer.itemRouletteTimer = Math.max(0, racer.itemRouletteTimer - dt)
    }
    if (racer.boostTimer > 0) {
      racer.boostTimer = Math.max(0, racer.boostTimer - dt)
      if (racer.boostTimer <= 0) racer.boostMultiplier = 1
    }
    if (racer.starTimer > 0) {
      racer.starTimer = Math.max(0, racer.starTimer - dt)
    }
    if (racer.shrinkTimer > 0) {
      racer.shrinkTimer = Math.max(0, racer.shrinkTimer - dt)
    }
    if (racer.spinOutTimer > 0) {
      racer.spinOutTimer = Math.max(0, racer.spinOutTimer - dt)
    }

    // Closest sample on track spline
    const closest = findClosestTrackSample(samples, pos.x, pos.z, racer.trackT)
    const sample = closest.sample

    // Respawn if kart fell far off the world
    if (pos.y < sample.position.y - 14) {
      rb.setTranslation(
        { x: sample.position.x, y: sample.position.y + 2.2, z: sample.position.z },
        true
      )
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      racer.yaw = Math.atan2(sample.tangent.x, sample.tangent.z)
      racer.speed = 0
      continue
    }

    // Update lap & checkpoint progress
    const prevT = racer.trackT
    const newT = sample.t
    racer.trackT = newT

    const zone = Math.min(3, Math.floor(newT * 4))
    if (zone === (racer.lastCheckPointZone + 1) % 4 && zone !== 0) {
      racer.lastCheckPointZone = zone
    }

    // Detect crossing start/finish line forward
    if (prevT > 0.82 && newT < 0.18 && racer.lastCheckPointZone >= 2) {
      racer.lastCheckPointZone = 0
      if (!racer.finished) {
        if (racer.lap >= selectedTrack.value.laps) {
          racer.finished = true
          racer.finishTimeMs = raceElapsedMs.value
          if (racer.isPlayer) {
            soundFX.playVictoryFanfare()
            pushFeed(`🏆 Finished in Position #${racer.rank}!`, '#facc15')
            setTimeout(() => {
              if (currentScreen.value === 'race') {
                racePhase.value = 'finished'
                currentScreen.value = 'results'
              }
            }, 2200)
          } else {
            pushFeed(`🏁 ${racer.character.name} finished the race!`, racer.character.color)
          }
        } else {
          racer.lap += 1
          if (racer.isPlayer) {
            const isFinal = racer.lap === selectedTrack.value.laps
            soundFX.playLapFanfare(isFinal)
            pushFeed(
              isFinal ? '🔥 FINAL LAP! Give it everything!' : `⏱️ Lap ${racer.lap}/${selectedTrack.value.laps}`,
              isFinal ? '#f97316' : '#38bdf8'
            )
          }
        }
      }
    }

    racer.totalProgress = (racer.lap - 1) + newT

    // Determine off-road state (outside asphalt width)
    const absLat = Math.abs(closest.lateralOffset)
    racer.offRoad = absLat > halfRoad * 0.92 && absLat < halfRoad + 2.8

    // Check wrong-way indicator
    const fwdX = Math.sin(racer.yaw)
    const fwdZ = Math.cos(racer.yaw)
    const dotTangent = fwdX * sample.tangent.x + fwdZ * sample.tangent.z
    racer.wrongWay = dotTangent < -0.35 && racer.speed > 6

    // Determine throttle, brake, steering, and drift inputs (Player vs AI Bot)
    let throttle = 0
    let steer = 0
    let wantDrift = false

    const useAiControl = !racer.isPlayer || racer.finished

    if (!useAiControl) {
      if (playerInput.forward) throttle += 1
      if (playerInput.backward) throttle -= 1
      if (playerInput.left) steer += 1
      if (playerInput.right) steer -= 1
      wantDrift = playerInput.drift

      // Hop when drift key is newly pressed
      if (wantDrift && !prevPlayerDriftPressed) {
        racer.hopOffsetY = 0.55
        soundFX.playHop()
        if (Math.abs(steer) > 0.1 && racer.speed > 15 && racer.driftDirection === 0) {
          racer.driftDirection = steer > 0 ? 1 : -1
          racer.driftCharge = 0
          racer.driftLevel = 0
        }
      }

      // Release drift -> trigger Mini-Turbo boost!
      if (!wantDrift && prevPlayerDriftPressed) {
        if (racer.driftLevel > 0) {
          const boostDurations = [0, 0.95, 1.55, 2.35]
          const boostMults = [1, 1.25, 1.34, 1.44]
          racer.boostTimer = Math.max(racer.boostTimer, boostDurations[racer.driftLevel]!)
          racer.boostMultiplier = boostMults[racer.driftLevel]!
          soundFX.playBoost()
        }
        racer.driftDirection = 0
        racer.driftCharge = 0
        racer.driftLevel = 0
      }
      prevPlayerDriftPressed = wantDrift
    } else {
      // Smart Spline-Following Bot AI
      throttle = 1
      const lanePref = ((rIdx % 3) - 1) * (halfRoad * 0.36)
      const lookAheadSample = getSampleAtT(samples, (newT + 0.036) % 1)
      const targetPos = lookAheadSample.position
        .clone()
        .addScaledVector(lookAheadSample.binormal, lanePref)

      const toTargetX = targetPos.x - pos.x
      const toTargetZ = targetPos.z - pos.z
      const desiredYaw = Math.atan2(toTargetX, toTargetZ)
      let angleDiff = desiredYaw - racer.yaw
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2

      steer = Math.max(-1, Math.min(1, angleDiff * 2.4))
      if (Math.abs(angleDiff) > 0.36 && racer.speed > 24) {
        wantDrift = true
        if (racer.driftDirection === 0) {
          racer.driftDirection = steer > 0 ? 1 : -1
          racer.driftCharge = 0
        }
      } else if (racer.driftDirection !== 0 && Math.abs(angleDiff) < 0.16) {
        if (racer.driftLevel > 0) {
          racer.boostTimer = Math.max(racer.boostTimer, 1.1)
          racer.boostMultiplier = 1.26
        }
        racer.driftDirection = 0
        racer.driftCharge = 0
        racer.driftLevel = 0
      }

      // AI item use
      if (racer.currentItem && racer.itemRouletteTimer <= 0 && Math.random() < dt * 0.75) {
        activateRacerItem(racer)
      }
    }

    // Decay hop animation offset
    if (racer.hopOffsetY > 0) {
      racer.hopOffsetY = Math.max(0, racer.hopOffsetY - dt * 2.4)
    }

    // Charge Drift Sparks while drifting
    if (racer.driftDirection !== 0 && wantDrift && racer.speed > 14 && racer.spinOutTimer <= 0) {
      const inwardBonus = steer * racer.driftDirection > 0 ? 1.35 : 0.85
      racer.driftCharge += dt * racer.character.physics.driftChargeRate * inwardBonus
      const prevLevel = racer.driftLevel
      if (racer.driftCharge >= 2.6) racer.driftLevel = 3
      else if (racer.driftCharge >= 1.5) racer.driftLevel = 2
      else if (racer.driftCharge >= 0.65) racer.driftLevel = 1

      if (racer.isPlayer && racer.driftLevel > prevLevel) {
        soundFX.playDriftCharge(racer.driftLevel as 1 | 2 | 3)
      }
    } else if (!wantDrift) {
      racer.driftDirection = 0
      racer.driftCharge = 0
      racer.driftLevel = 0
    }

    // Compute Effective Top Speed & Acceleration
    const coinBonus = 1 + racer.coins * 0.008 // +0.8% top speed per coin (up to +8%)
    let maxSpd = racer.character.physics.maxSpeed * coinBonus
    if (!racer.isPlayer) {
      // Gentle rubber-banding for exciting pack racing
      const playerProg = playerRacer.value?.totalProgress ?? racer.totalProgress
      const progGap = playerProg - racer.totalProgress
      const rubberBand = Math.max(0.9, Math.min(1.12, 1 + progGap * 0.22))
      maxSpd *= diffMult * rubberBand
    }
    if (racer.boostTimer > 0) {
      maxSpd *= racer.boostMultiplier
    }
    if (racer.shrinkTimer > 0) {
      maxSpd *= 0.72
    }
    if (racer.offRoad && racer.boostTimer <= 0 && racer.starTimer <= 0) {
      maxSpd *= 0.65
    }

    // Steering & Rotation
    if (racer.spinOutTimer <= 0) {
      const speedFactor = Math.min(1, Math.abs(racer.speed) / 10 + 0.25)
      if (racer.driftDirection !== 0) {
        // Drift turn rate
        const driftSteer = racer.driftDirection * 0.72 + steer * 0.52
        racer.yaw += driftSteer * racer.character.physics.turnSpeed * dt
        racer.visualYawOffset = THREE.MathUtils.lerp(
          racer.visualYawOffset,
          racer.driftDirection * 0.34,
          0.18
        )
      } else {
        const reverseSign = racer.speed < -1 ? -1 : 1
        racer.yaw += steer * reverseSign * racer.character.physics.turnSpeed * speedFactor * dt
        racer.visualYawOffset = THREE.MathUtils.lerp(racer.visualYawOffset, 0, 0.2)
      }
    } else {
      racer.visualYawOffset += dt * 14
    }

    // Acceleration / Braking
    const accel = racer.character.physics.accel * (racer.boostTimer > 0 ? 1.85 : 1)
    if (racer.spinOutTimer > 0) {
      racer.speed = THREE.MathUtils.lerp(racer.speed, 0, dt * 4.5)
    } else if (throttle > 0 || racer.boostTimer > 0) {
      const target = maxSpd
      if (racer.speed < target) {
        racer.speed = Math.min(target, racer.speed + accel * dt)
      } else {
        racer.speed = THREE.MathUtils.lerp(racer.speed, target, dt * 3.2)
      }
    } else if (throttle < 0) {
      racer.speed = Math.max(-maxSpd * 0.42, racer.speed - accel * 1.15 * dt)
    } else {
      // Natural coasting drag
      racer.speed = THREE.MathUtils.lerp(racer.speed, 0, dt * 2.2)
    }

    // Blend current Rapier horizontal velocity with Kart arcade heading velocity
    const dirX = Math.sin(racer.yaw)
    const dirZ = Math.cos(racer.yaw)
    const desiredVx = dirX * racer.speed
    const desiredVz = dirZ * racer.speed

    const grip = racer.driftDirection !== 0 ? 0.14 : 0.28
    const nextVx = THREE.MathUtils.lerp(vel.x, desiredVx, grip)
    const nextVz = THREE.MathUtils.lerp(vel.z, desiredVz, grip)
    let nextVy = vel.y

    // Ensure kart stays supported on the elevated 3D track ribbon
    const minSurfaceY = sample.position.y + 1.08
    if (pos.y <= minSurfaceY + 0.08 && absLat <= halfRoad + 3.2) {
      if (pos.y < minSurfaceY) {
        rb.setTranslation({ x: pos.x, y: minSurfaceY, z: pos.z }, true)
      }
      if (nextVy < 0) nextVy = 0
    }

    // Check Boost Pads
    for (const bp of trackData.boostPadMeshes) {
      const dx = pos.x - bp.position[0]
      const dz = pos.z - bp.position[2]
      if (dx * dx + dz * dz < 18) {
        if (racer.boostTimer < 0.8) {
          racer.boostTimer = 1.45
          racer.boostMultiplier = 1.36
          if (racer.isPlayer) soundFX.playBoost()
        }
      }
    }

    // Check Ramps (Launch into the air!)
    for (const rmp of trackData.rampMeshes) {
      const dx = pos.x - rmp.position[0]
      const dz = pos.z - rmp.position[2]
      if (dx * dx + dz * dz < 16 && pos.y < rmp.position[1] + 2.5 && nextVy < 6) {
        nextVy = 13.5
        racer.boostTimer = Math.max(racer.boostTimer, 1.2)
        racer.boostMultiplier = Math.max(racer.boostMultiplier, 1.3)
        if (racer.isPlayer) soundFX.playBoost()
      }
    }

    // Check Item Boxes
    for (const box of trackData.itemBoxes) {
      if (!box.active) continue
      const dx = pos.x - box.position[0]
      const dz = pos.z - box.position[2]
      if (dx * dx + dz * dz < 6.2) {
        box.active = false
        box.respawnTimer = 4.5
        if (!racer.currentItem) {
          racer.currentItem = rollItemForRank(racer.rank)
          racer.itemRouletteTimer = 1.15
          if (racer.isPlayer) soundFX.playItemBox()
        }
      }
    }

    // Check Coins
    for (const coin of trackData.coins) {
      if (!coin.active) continue
      const dx = pos.x - coin.position[0]
      const dz = pos.z - coin.position[2]
      if (dx * dx + dz * dz < 5.0) {
        coin.active = false
        coin.respawnTimer = 8.0
        if (racer.coins < 10) {
          racer.coins += 1
        }
        if (racer.isPlayer) soundFX.playCoin()
      }
    }

    rb.setLinvel({ x: nextVx, y: nextVy, z: nextVz }, true)

    // Smooth visual pitch & roll
    const targetPitch = -Math.atan2(sample.tangent.y, 1) * 0.7 - Math.max(-0.25, Math.min(0.25, nextVy * 0.018))
    racer.visualPitch = THREE.MathUtils.lerp(racer.visualPitch, targetPitch, 0.2)
    racer.visualRoll = THREE.MathUtils.lerp(racer.visualRoll, -steer * 0.08, 0.2)

    const updatedPos = rb.translation()
    racer.position[0] = updatedPos.x
    racer.position[1] = updatedPos.y
    racer.position[2] = updatedPos.z
  }

  // Kart-to-Kart Star Knockback Check
  for (let i = 0; i < racers.value.length; i++) {
    for (let j = i + 1; j < racers.value.length; j++) {
      const a = racers.value[i]!
      const b = racers.value[j]!
      const dx = a.position[0] - b.position[0]
      const dz = a.position[2] - b.position[2]
      if (dx * dx + dz * dz < 6.2) {
        if (a.starTimer > 0 && b.starTimer <= 0 && b.spinOutTimer <= 0) {
          b.spinOutTimer = 1.1
          b.speed *= 0.25
          if (b.isPlayer) soundFX.playSpinOut()
        } else if (b.starTimer > 0 && a.starTimer <= 0 && a.spinOutTimer <= 0) {
          a.spinOutTimer = 1.1
          a.speed *= 0.25
          if (a.isPlayer) soundFX.playSpinOut()
        }
      }
    }
  }

  // Update Active Shells & Bananas
  for (const h of hazards.value) {
    if (!h.active) continue
    h.ttl -= dt
    if (h.ttl <= 0) {
      h.active = false
      continue
    }

    if (h.type === 'green_shell' || h.type === 'red_shell') {
      const shellSpd = 76
      if (h.type === 'red_shell' && h.targetRacerId) {
        const target = racers.value.find(r => r.id === h.targetRacerId)
        if (target) {
          const tx = target.position[0] - h.position[0]
          const tz = target.position[2] - h.position[2]
          const distSq = tx * tx + tz * tz
          if (distSq < 900) {
            const targetYaw = Math.atan2(tx, tz)
            h.yaw = targetYaw
            h.velocity[0] = Math.sin(h.yaw) * shellSpd
            h.velocity[2] = Math.cos(h.yaw) * shellSpd
          } else {
            // Follow spline until close to target
            const smp = findClosestTrackSample(samples, h.position[0], h.position[2], h.trackT)
            h.trackT = smp.sample.t
            const nextSmp = getSampleAtT(samples, (h.trackT + 0.025) % 1)
            const dirX = nextSmp.position.x - h.position[0]
            const dirZ = nextSmp.position.z - h.position[2]
            h.yaw = Math.atan2(dirX, dirZ)
            h.velocity[0] = Math.sin(h.yaw) * shellSpd
            h.velocity[2] = Math.cos(h.yaw) * shellSpd
          }
        }
      }

      h.position[0] += h.velocity[0] * dt
      h.position[2] += h.velocity[2] * dt

      const smp = findClosestTrackSample(samples, h.position[0], h.position[2], h.trackT)
      h.trackT = smp.sample.t
      h.position[1] = smp.sample.position.y + 0.65

      // Bounce green shell off track borders
      if (h.type === 'green_shell' && Math.abs(smp.lateralOffset) > halfRoad) {
        const normalX = smp.sample.binormal.x
        const normalZ = smp.sample.binormal.z
        const dot = h.velocity[0] * normalX + h.velocity[2] * normalZ
        h.velocity[0] -= 2 * dot * normalX
        h.velocity[2] -= 2 * dot * normalZ
      }
    }

    // Check collision between hazard/projectile and any Kart
    for (const racer of racers.value) {
      if (racer.id === h.ownerId && h.ttl > (h.type === 'banana' ? 27.3 : 8.6)) continue
      const dx = racer.position[0] - h.position[0]
      const dz = racer.position[2] - h.position[2]
      if (dx * dx + dz * dz < 4.8) {
        h.active = false
        if (racer.starTimer <= 0) {
          racer.spinOutTimer = 1.2
          racer.speed *= 0.2
          if (racer.coins > 0) racer.coins = Math.max(0, racer.coins - 2)
          if (racer.isPlayer) soundFX.playSpinOut()
          const owner = racers.value.find(r => r.id === h.ownerId)
          const itemLabel = ITEMS[h.type]?.name ?? 'Hazard'
          pushFeed(
            `💥 ${racer.character.name} was hit by ${owner ? owner.character.name + "'s " : ''}${itemLabel}!`,
            '#f43f5e'
          )
        }
        break
      }
    }
  }

  // Prune inactive hazards
  if (hazards.value.some(h => !h.active)) {
    hazards.value = hazards.value.filter(h => h.active)
  }

  // Update Race Standings (Rank 1..4)
  const ranked = [...racers.value].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0)
    }
    if (a.finished) return -1
    if (b.finished) return 1
    return b.totalProgress - a.totalProgress
  })
  ranked.forEach((r, idx) => {
    r.rank = idx + 1
  })

  // Update Player Engine Audio
  if (playerRacer.value) {
    const pr = playerRacer.value
    const ratio = Math.abs(pr.speed) / pr.character.physics.maxSpeed
    soundFX.updateEngineSound(
      ratio,
      pr.boostTimer > 0 || pr.starTimer > 0,
      racePhase.value === 'racing' && !isPaused.value
    )
  }
})

// Render Frame Loop: Sync visual Kart 3D Groups & Smooth Chase Camera
onBeforeRender(({ delta }) => {
  itemBoxSpinRef.value += delta * 2.2

  for (const racer of racers.value) {
    const vGroup = kartVisualRefs.get(racer.id)
    if (!vGroup) continue
    vGroup.position.set(
      racer.position[0],
      racer.position[1] - 1.08 + racer.hopOffsetY,
      racer.position[2]
    )
    vGroup.rotation.order = 'YXZ'
    vGroup.rotation.y = racer.yaw + racer.visualYawOffset
    vGroup.rotation.x = racer.visualPitch
    vGroup.rotation.z = racer.visualRoll
  }

  // Smooth Chase Camera following Player Kart
  const pr = playerRacer.value
  const cam = cameraRef.value
  if (pr && cam) {
    const distSetting =
      cameraDistanceMode.value === 'close' ? 6.8 : cameraDistanceMode.value === 'far' ? 12.2 : 9.2
    const heightSetting =
      cameraDistanceMode.value === 'close' ? 3.2 : cameraDistanceMode.value === 'far' ? 5.2 : 4.1

    const boostExtraDist = pr.boostTimer > 0 ? 1.15 : 0
    const lookDirSign = lookBackActive.value ? -1 : 1
    const camYaw = pr.yaw
    const offsetX = -Math.sin(camYaw) * (distSetting + boostExtraDist) * lookDirSign
    const offsetZ = -Math.cos(camYaw) * (distSetting + boostExtraDist) * lookDirSign

    const desiredPos = new THREE.Vector3(
      pr.position[0] + offsetX,
      pr.position[1] + heightSetting,
      pr.position[2] + offsetZ
    )
    const desiredLook = new THREE.Vector3(
      pr.position[0] + Math.sin(camYaw) * 4.5 * lookDirSign,
      pr.position[1] + 0.65,
      pr.position[2] + Math.cos(camYaw) * 4.5 * lookDirSign
    )

    if (!cameraInitialized) {
      currentCamPos.copy(desiredPos)
      currentCamLook.copy(desiredLook)
      cameraInitialized = true
    } else {
      const lerpAlpha = Math.min(1, delta * 11)
      currentCamPos.lerp(desiredPos, lerpAlpha)
      currentCamLook.lerp(desiredLook, lerpAlpha)
    }

    cam.position.copy(currentCamPos)
    cam.lookAt(currentCamLook)

    // Dynamic FOV punch when boosting
    const targetFov = pr.boostTimer > 0 || pr.starTimer > 0 ? 68 : 56
    cam.fov = THREE.MathUtils.lerp(cam.fov, targetFov, Math.min(1, delta * 8))
    cam.updateProjectionMatrix()
  }
})
</script>

<template>
  <TresGroup>
    <!-- Chase Perspective Camera -->
    <TresPerspectiveCamera
      ref="cameraRef"
      :position="[0, 8, 16]"
      :fov="56"
      :near="0.2"
      :far="900"
    />

    <!-- Track Lighting -->
    <TresAmbientLight
      :intensity="selectedTrack.theme.ambientIntensity"
      :color="selectedTrack.theme.sunColor"
    />
    <TresDirectionalLight
      :position="[90, 140, 80]"
      :intensity="2.1"
      :color="selectedTrack.theme.sunColor"
      cast-shadow
    />
    <TresHemisphereLight
      :args="[selectedTrack.theme.skyTop, selectedTrack.theme.groundColor, 0.85]"
    />

    <!-- 1. Rapier Fixed Ground Floor -->
    <RigidBody
      type="fixed"
      collider="cuboid"
      :friction="0.2"
      :restitution="0.0"
    >
      <TresMesh :position="[75, -0.6, 0]" receive-shadow>
        <TresBoxGeometry :args="[750, 1.2, 750]" />
        <TresMeshStandardMaterial
          :color="selectedTrack.theme.groundColor"
          :roughness="0.92"
        />
      </TresMesh>
    </RigidBody>

    <!-- 2. Rapier Fixed 3D Track Road Surface (Trimesh Collider) -->
    <RigidBody
      type="fixed"
      collider="trimesh"
      :friction="0.05"
      :restitution="0.0"
    >
      <TresMesh :geometry="builtTrack.roadGeometry" receive-shadow>
        <TresMeshStandardMaterial
          :vertex-colors="true"
          :roughness="selectedTrack.theme.isRainbow ? 0.25 : 0.65"
          :metalness="selectedTrack.theme.isRainbow ? 0.35 : 0.08"
        />
      </TresMesh>
    </RigidBody>

    <!-- Visual Red/White or Neon Curbs & Center Dashed Stripe -->
    <TresMesh :geometry="builtTrack.curbLeftGeometry" receive-shadow>
      <TresMeshStandardMaterial :vertex-colors="true" :roughness="0.4" />
    </TresMesh>
    <TresMesh :geometry="builtTrack.curbRightGeometry" receive-shadow>
      <TresMeshStandardMaterial :vertex-colors="true" :roughness="0.4" />
    </TresMesh>
    <TresMesh :geometry="builtTrack.centerLineGeometry">
      <TresMeshBasicMaterial :color="selectedTrack.theme.roadStripeColor" />
    </TresMesh>

    <!-- Start/Finish Checkered Line Banner on Road -->
    <TresGroup
      :position="builtTrack.startLineTransform.position"
      :rotation="[0, builtTrack.startLineTransform.rotationY, 0]"
    >
      <TresMesh :rotation="[-Math.PI / 2, 0, 0]">
        <TresPlaneGeometry :args="[selectedTrack.roadWidth, 3.2]" />
        <TresMeshBasicMaterial color="#ffffff" />
      </TresMesh>
      <!-- Checkered black squares -->
      <TresMesh
        v-for="n in 8"
        :key="n"
        :position="[-selectedTrack.roadWidth / 2 + (n - 0.5) * (selectedTrack.roadWidth / 8), 0.02, (n % 2 === 0 ? 0.7 : -0.7)]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresPlaneGeometry :args="[selectedTrack.roadWidth / 8, 1.5]" />
        <TresMeshBasicMaterial color="#0f172a" />
      </TresMesh>
    </TresGroup>

    <!-- 3. Rapier Fixed Inner & Outer Track Barrier Walls -->
    <RigidBody
      type="fixed"
      collider="cuboid"
      :friction="0.02"
      :restitution="0.55"
    >
      <TresMesh
        v-for="(wall, wIdx) in builtTrack.wallSegments"
        :key="wIdx"
        :position="wall.position"
        :rotation="wall.rotation"
        cast-shadow
        receive-shadow
      >
        <TresBoxGeometry :args="wall.size" />
        <TresMeshStandardMaterial
          :color="wall.color"
          :roughness="0.35"
          :metalness="0.2"
        />
      </TresMesh>
    </RigidBody>

    <!-- 4. Rapier Fixed Jump Ramps -->
    <RigidBody
      type="fixed"
      collider="cuboid"
      :friction="0.02"
      :restitution="0.1"
    >
      <TresMesh
        v-for="rmp in builtTrack.rampMeshes"
        :key="rmp.id"
        :position="rmp.position"
        :rotation="rmp.rotation"
        cast-shadow
        receive-shadow
      >
        <TresBoxGeometry :args="rmp.size" />
        <TresMeshStandardMaterial
          color="#f97316"
          emissive="#ea580c"
          :emissive-intensity="0.35"
          :roughness="0.3"
        />
      </TresMesh>
    </RigidBody>

    <!-- 5. Glowing Speed Boost Pads on Track -->
    <TresGroup>
      <TresMesh
        v-for="bp in builtTrack.boostPadMeshes"
        :key="bp.id"
        :position="bp.position"
        :rotation="bp.rotation"
      >
        <TresBoxGeometry :args="bp.size" />
        <TresMeshBasicMaterial color="#38bdf8" />
      </TresMesh>
    </TresGroup>

    <!-- 6. Floating Mario-Kart Style Rainbow Item Boxes -->
    <TresGroup>
      <TresGroup
        v-for="box in builtTrack.itemBoxes"
        :key="box.id"
        :visible="box.active"
        :position="box.position"
        :rotation="[itemBoxSpinRef * 0.7, itemBoxSpinRef, itemBoxSpinRef * 0.5]"
      >
        <!-- Outer Translucent Question Cube -->
        <TresMesh cast-shadow>
          <TresBoxGeometry :args="[1.55, 1.55, 1.55]" />
          <TresMeshStandardMaterial
            color="#38bdf8"
            emissive="#ec4899"
            :emissive-intensity="0.45"
            :transparent="true"
            :opacity="0.78"
            :roughness="0.1"
            :metalness="0.3"
          />
        </TresMesh>
        <!-- Inner Golden Core -->
        <TresMesh>
          <TresOctahedronGeometry :args="[0.58, 0]" />
          <TresMeshBasicMaterial color="#fde047" />
        </TresMesh>
      </TresGroup>
    </TresGroup>

    <!-- 7. Collectible Track Coins -->
    <TresGroup>
      <TresMesh
        v-for="coin in builtTrack.coins"
        :key="coin.id"
        :visible="coin.active"
        :position="coin.position"
        :rotation="[Math.PI / 2, itemBoxSpinRef * 1.4, 0]"
        cast-shadow
      >
        <TresCylinderGeometry :args="[0.58, 0.58, 0.16, 18]" />
        <TresMeshStandardMaterial
          color="#facc15"
          emissive="#ca8a04"
          :emissive-intensity="0.35"
          :metalness="0.75"
          :roughness="0.2"
        />
      </TresMesh>
    </TresGroup>

    <!-- 8. Active Shells & Bananas on the Track -->
    <TresGroup>
      <TresGroup
        v-for="haz in hazards"
        :key="haz.id"
        :position="haz.position"
      >
        <!-- Banana Hazard -->
        <TresGroup v-if="haz.type === 'banana'">
          <TresMesh :position="[0, 0.45, 0]">
            <TresConeGeometry :args="[0.55, 1.15, 12]" />
            <TresMeshStandardMaterial color="#facc15" emissive="#ca8a04" :emissive-intensity="0.25" />
          </TresMesh>
        </TresGroup>

        <!-- Green or Red Homing Shell -->
        <TresGroup v-else :rotation="[0, itemBoxSpinRef * 5, 0]">
          <TresMesh :position="[0, 0.35, 0]">
            <TresSphereGeometry :args="[0.68, 16, 12]" />
            <TresMeshStandardMaterial
              :color="haz.type === 'red_shell' ? '#f43f5e' : '#10b981'"
              :emissive="haz.type === 'red_shell' ? '#e11d48' : '#059669'"
              :emissive-intensity="0.4"
              :roughness="0.2"
            />
          </TresMesh>
          <TresMesh :position="[0, 0.25, 0]" :rotation="[Math.PI / 2, 0, 0]">
            <TresTorusGeometry :args="[0.66, 0.12, 8, 20]" />
            <TresMeshBasicMaterial color="#ffffff" />
          </TresMesh>
        </TresGroup>
      </TresGroup>
    </TresGroup>

    <!-- 9. Loaded Kenney Scenery GLB Container -->
    <TresGroup ref="sceneryContainerRef" />

    <!-- 10. Dynamic Rapier RigidBodies for all 4 Karts (Player + 3 Bots) -->
    <RigidBody
      v-for="racer in racers"
      :key="`rb-${racer.id}`"
      :ref="(el) => setKartBodyRef(racer.id, el)"
      type="dynamic"
      collider="ball"
      :position="racer.position"
      :lock-rotations="true"
      :linear-damping="1.15"
      :mass="racer.character.physics.mass"
      :restitution="0.58"
      :friction="0.02"
      :enable-ccd="true"
    >
      <TresMesh :visible="false">
        <TresSphereGeometry :args="[1.1, 14, 14]" />
        <TresMeshBasicMaterial />
      </TresMesh>
    </RigidBody>

    <!-- 11. Visual 3D Karts + Character Drivers Synced to Physics Bodies -->
    <TresGroup
      v-for="racer in racers"
      :key="`vis-${racer.id}`"
      :ref="(el) => setKartVisualRef(racer.id, el)"
    >
      <KartVisual3D
        :character="racer.character"
        :body-style="racer.bodyStyle"
        :speed="racer.speed"
        :steer-input="racer.isPlayer ? (playerInput.left ? 1 : playerInput.right ? -1 : 0) : 0"
        :drift-level="racer.driftLevel"
        :drift-direction="racer.driftDirection"
        :is-boosting="racer.boostTimer > 0"
        :is-starred="racer.starTimer > 0"
        :is-shrunk="racer.shrinkTimer > 0"
        :spin-angle="racer.spinOutTimer > 0 ? racer.visualYawOffset : 0"
      />
    </TresGroup>
  </TresGroup>
</template>
