// composables/useCarControls.ts
import { ref, onMounted, onUnmounted } from 'vue'
import type { ExposedRigidBody } from '@tresjs/rapier'
import { pollDrivingGamepad } from '~/composables/useGamepad'
import { pollTouchControls } from '~/composables/useTouchControls'

const CONTROL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space'
])

export interface DriveModifiers {
  speedMultiplier?: number
  slippiness?: number
  boostBonusSpeed?: number
  /** Kart stats (defaults: 22 / 28 / 2.6) */
  maxSpeed?: number
  acceleration?: number
  turnSpeed?: number
  /** When false, player input is ignored and the kart coasts (countdown / finished). */
  inputEnabled?: boolean
}

export interface DriveTelemetry {
  forwardSpeed: number
  lateralSpeed: number
  steerInput: number
  /** -1 (hard brake) .. +1 (hard accel/boost) for visual chassis pitch */
  accelFactor: number
  /** Locked drift direction: +1 left, -1 right, 0 not drifting */
  driftDir: -1 | 0 | 1
  /** Mini-turbo charge tier: 0 none, 1 blue, 2 orange, 3 ultra */
  driftTier: 0 | 1 | 2 | 3
  /** Normalized progress [0..1] toward max drift tier */
  driftCharge: number
  /** Visual parabolic hop offset in meters (0..0.38) */
  hopOffset: number
  /** True on the exact tick a hop starts */
  hopTriggered: boolean
  /** True on the exact tick a hop lands */
  hopLanded: boolean
  /** Non-zero on the exact tick a new drift tier is reached */
  driftTierUp: 0 | 1 | 2 | 3
  /** Non-zero on the exact tick a mini-turbo is released */
  miniTurboTriggered: 0 | 1 | 2 | 3
  /** 0..1 collision jolt detected from sudden physics velocity drop */
  impactIntensity: number
}

const DRIFT_TIER_1_SEC = 0.55
const DRIFT_TIER_2_SEC = 1.35
const DRIFT_TIER_3_SEC = 2.3
const HOP_DURATION_SEC = 0.22

export const useCarControls = () => {
  const keys = ref<Record<string, boolean>>({})
  let steerVelocity = 0

  // Hop & drift state
  let wasDriftPressed = false
  let driftDir: -1 | 0 | 1 = 0
  let driftTime = 0
  let driftTier: 0 | 1 | 2 | 3 = 0
  let hopTimer = 0
  let hopWasActive = false

  // Impact detection state (expected horizontal speed vs actual after Rapier step)
  let prevTargetVx = 0
  let prevTargetVz = 0
  let hasPrevVel = false
  let impactCooldown = 0

  const telemetry: DriveTelemetry = {
    forwardSpeed: 0,
    lateralSpeed: 0,
    steerInput: 0,
    accelFactor: 0,
    driftDir: 0,
    driftTier: 0,
    driftCharge: 0,
    hopOffset: 0,
    hopTriggered: false,
    hopLanded: false,
    driftTierUp: 0,
    miniTurboTriggered: 0,
    impactIntensity: 0
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement
      || e.target instanceof HTMLTextAreaElement
    ) {
      return
    }
    if (CONTROL_KEYS.has(e.code)) {
      e.preventDefault()
    }
    keys.value[e.code] = true
  }

  const handleKeyUp = (e: KeyboardEvent) => {
    keys.value[e.code] = false
  }

  const handleBlur = () => {
    keys.value = {}
  }

  onMounted(() => {
    window.addEventListener('keydown', handleKeyDown, { passive: false })
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', handleKeyDown)
    window.removeEventListener('keyup', handleKeyUp)
    window.removeEventListener('blur', handleBlur)
  })

  const drive = (
    body: ExposedRigidBody['instance'] | null | undefined,
    delta = 1 / 60,
    modifiers?: DriveModifiers
  ): DriveTelemetry => {
    telemetry.hopTriggered = false
    telemetry.hopLanded = false
    telemetry.driftTierUp = 0
    telemetry.miniTurboTriggered = 0
    telemetry.impactIntensity = 0

    if (!body) return telemetry

    const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
    if (impactCooldown > 0) {
      impactCooldown = Math.max(0, impactCooldown - dt)
    }

    const speedMult = modifiers?.speedMultiplier ?? 1
    const slip = Math.min(Math.max(modifiers?.slippiness ?? 0, 0), 0.96)
    const boostBonus = modifiers?.boostBonusSpeed ?? 0
    const baseMaxSpeed = modifiers?.maxSpeed ?? 22
    const baseAcceleration = modifiers?.acceleration ?? 28
    const inputEnabled = modifiers?.inputEnabled ?? true

    const maxForwardSpeed = baseMaxSpeed * speedMult + boostBonus
    const maxReverseSpeed = 10 * speedMult
    const acceleration = baseAcceleration * speedMult + (boostBonus > 0 ? 44 : 0)
    const reverseAcceleration = 18 * speedMult
    const brakeDeceleration = 48
    const coastDeceleration = 5.5 * (1 - slip * 0.7)
    const maxSteerSpeed = modifiers?.turnSpeed ?? 2.6

    const rot = body.rotation()
    // Local forward vector (-Z in Three.js) projected onto the horizontal XZ plane
    let forwardX = -2 * (rot.x * rot.z + rot.w * rot.y)
    let forwardZ = -(1 - 2 * (rot.x * rot.x + rot.y * rot.y))
    const forwardLen = Math.hypot(forwardX, forwardZ) || 1
    forwardX /= forwardLen
    forwardZ /= forwardLen

    // Local right vector (+X in Three.js) on the horizontal XZ plane
    const rightX = -forwardZ
    const rightZ = forwardX

    const vel = body.linvel()

    // Detect sudden collision velocity changes caused by Rapier wall/kart impacts
    if (hasPrevVel && impactCooldown <= 0) {
      const prevSpeed = Math.hypot(prevTargetVx, prevTargetVz)
      const deltaVx = vel.x - prevTargetVx
      const deltaVz = vel.z - prevTargetVz
      const impulseMag = Math.hypot(deltaVx, deltaVz)
      if (prevSpeed > 5 && impulseMag > 4.2) {
        telemetry.impactIntensity = Math.min(1, (impulseMag - 3.5) / 14)
        impactCooldown = 0.22
      }
    }

    let forwardSpeed = vel.x * forwardX + vel.z * forwardZ
    let lateralSpeed = vel.x * rightX + vel.z * rightZ

    const gp = pollDrivingGamepad()
    const touch = pollTouchControls()

    const kbForward = (keys.value.ArrowUp || keys.value.KeyW) ? 1 : 0
    const kbBackward = (keys.value.ArrowDown || keys.value.KeyS) ? 1 : 0
    const kbLeft = (keys.value.ArrowLeft || keys.value.KeyA) ? 1 : 0
    const kbRight = (keys.value.ArrowRight || keys.value.KeyD) ? 1 : 0
    const kbDrift = Boolean(keys.value.Space)

    const touchAutoGas = touch.active && touch.autoAccelerate && touch.reverse <= 0.05 ? 1 : 0
    const touchThrottle = touch.active ? Math.max(touch.throttle, touchAutoGas) : 0
    const touchReverse = touch.active ? touch.reverse : 0

    const throttleAmount = inputEnabled ? Math.max(kbForward, gp.throttle, touchThrottle) : 0
    const reverseAmount = inputEnabled ? Math.max(kbBackward, gp.reverse, touchReverse) : 0
    const isDriftHeld = inputEnabled && (kbDrift || gp.drift || (touch.active && touch.drift))
    const isHandbrake = inputEnabled && gp.handbrake

    const kbSteer = kbLeft - kbRight
    const rawSteer = inputEnabled
      ? (kbSteer !== 0
          ? kbSteer
          : Math.abs(gp.steer) > 0.01
            ? gp.steer
            : (touch.active ? touch.steer : 0))
      : 0
    const steerInput = Math.max(-1, Math.min(1, rawSteer))

    // --- Hop & Drift State Machine ---
    const driftJustPressed = isDriftHeld && !wasDriftPressed
    wasDriftPressed = isDriftHeld

    if (driftJustPressed && hopTimer <= 0 && forwardSpeed > 3.5) {
      hopTimer = HOP_DURATION_SEC
      hopWasActive = true
      telemetry.hopTriggered = true
    }

    if (hopTimer > 0) {
      hopTimer = Math.max(0, hopTimer - dt)
      const progress = 1 - hopTimer / HOP_DURATION_SEC
      telemetry.hopOffset = Math.sin(progress * Math.PI) * 0.36
      if (hopTimer === 0 && hopWasActive) {
        hopWasActive = false
        telemetry.hopLanded = true
      }
    } else {
      telemetry.hopOffset = 0
    }

    const canSustainDrift = inputEnabled && isDriftHeld && forwardSpeed > 6.5 && reverseAmount <= 0.1
    if (canSustainDrift) {
      if (driftDir === 0 && Math.abs(steerInput) > 0.14) {
        driftDir = steerInput > 0 ? 1 : -1
        driftTime = 0
        driftTier = 0
        // Slight outward kick so entering a drift feels immediate and playful
        lateralSpeed += driftDir * 2.2
      }

      if (driftDir !== 0) {
        // Steering tighter into the corner charges mini-turbo faster!
        const intoCorner = steerInput * driftDir
        const chargeRate = intoCorner > 0.2 ? 1.38 : intoCorner < -0.2 ? 0.55 : 0.95
        driftTime += dt * chargeRate

        let nextTier: 0 | 1 | 2 | 3 = 0
        if (driftTime >= DRIFT_TIER_3_SEC) nextTier = 3
        else if (driftTime >= DRIFT_TIER_2_SEC) nextTier = 2
        else if (driftTime >= DRIFT_TIER_1_SEC) nextTier = 1

        if (nextTier > driftTier) {
          driftTier = nextTier
          telemetry.driftTierUp = nextTier
        }
      }
    } else {
      if (driftDir !== 0 && driftTier > 0 && inputEnabled) {
        telemetry.miniTurboTriggered = driftTier
      }
      driftDir = 0
      driftTime = 0
      driftTier = 0
    }

    // --- Longitudinal Speed ---
    let accelFactor = 0
    const driftSpeedCap = driftDir !== 0 ? maxForwardSpeed * 0.95 : maxForwardSpeed

    if (boostBonus > 0) {
      forwardSpeed = Math.min(Math.max(forwardSpeed, 16) + acceleration * dt, maxForwardSpeed)
      accelFactor = 1
    } else if (isHandbrake) {
      const brakeStep = brakeDeceleration * dt
      if (Math.abs(forwardSpeed) <= brakeStep) {
        forwardSpeed = 0
      } else {
        forwardSpeed -= Math.sign(forwardSpeed) * brakeStep
      }
      accelFactor = -0.9
    } else if (throttleAmount > 0.05 && reverseAmount <= 0.05) {
      const targetSpeed = driftSpeedCap * (0.28 + 0.72 * throttleAmount)
      // Extra low-end torque so launch feels snappy instead of sluggish
      const lowEndPunch = forwardSpeed < maxForwardSpeed * 0.45 ? 1.3 : 1.0
      const rate = forwardSpeed < 0
        ? brakeDeceleration
        : acceleration * lowEndPunch * Math.max(0.4, throttleAmount)
      if (forwardSpeed > targetSpeed) {
        forwardSpeed = Math.max(targetSpeed, forwardSpeed - coastDeceleration * 1.8 * dt)
        accelFactor = 0.15
      } else {
        forwardSpeed = Math.min(forwardSpeed + rate * dt, targetSpeed)
        accelFactor = throttleAmount * (forwardSpeed < targetSpeed - 1 ? 0.85 : 0.25)
      }
    } else if (reverseAmount > 0.05 && throttleAmount <= 0.05) {
      const targetRev = -maxReverseSpeed * reverseAmount
      const rate = forwardSpeed > 0
        ? brakeDeceleration * Math.max(0.55, reverseAmount)
        : reverseAcceleration * reverseAmount
      forwardSpeed = Math.max(forwardSpeed - rate * dt, targetRev)
      accelFactor = forwardSpeed > 0 ? -1 : -0.45
    } else {
      forwardSpeed *= Math.exp(-coastDeceleration * dt)
      if (Math.abs(forwardSpeed) < 0.05) {
        forwardSpeed = 0
      }
    }

    // --- Lateral Grip & Arcade Drift Carving ---
    const isDrifting = driftDir !== 0
    const baseLateralGrip = isDrifting ? 3.4 : 10.5
    const lateralGrip = baseLateralGrip * (1 - slip * 0.85)
    lateralSpeed *= Math.exp(-lateralGrip * dt)

    // Keep a gentle outward slip while drifting so karts carve curves cleanly
    if (isDrifting) {
      const targetSlide = driftDir * Math.min(4.8, Math.abs(forwardSpeed) * 0.19)
      lateralSpeed += (targetSlide - lateralSpeed) * Math.min(1, dt * 4.5)
    }

    // --- Steering Angular Velocity ---
    const speedFactor = Math.min(Math.abs(forwardSpeed) / 2.2, 1)
    const reverseFactor = forwardSpeed < -0.1 ? -1 : 1

    let effectiveSteer = steerInput
    if (isDrifting) {
      // Classic Mario Kart drift control: steer in to tighten apex, counter-steer to widen arc
      const intoCorner = steerInput * driftDir
      const driftTurnStrength = 0.76 + intoCorner * 0.58 // ranges ~0.18 (wide) to ~1.34 (tight)
      effectiveSteer = driftDir * driftTurnStrength
    }

    const steerResponse = (isDrifting ? 13 : 11.5) * (1 - slip * 0.45)
    const targetAngVel = effectiveSteer * maxSteerSpeed * speedFactor * reverseFactor

    steerVelocity += (targetAngVel - steerVelocity) * (1 - Math.exp(-steerResponse * dt))
    if (Math.abs(steerVelocity) < 0.001 && targetAngVel === 0) {
      steerVelocity = 0
    }

    const newVx = forwardX * forwardSpeed + rightX * lateralSpeed
    const newVz = forwardZ * forwardSpeed + rightZ * lateralSpeed

    // Keep slight physical hop pop when grounded
    const newVy = telemetry.hopTriggered && Math.abs(vel.y) < 1.2 ? Math.max(vel.y, 2.4) : vel.y

    body.setLinvel({ x: newVx, y: newVy, z: newVz }, true)
    body.setAngvel({ x: 0, y: steerVelocity, z: 0 }, true)

    prevTargetVx = newVx
    prevTargetVz = newVz
    hasPrevVel = true

    telemetry.forwardSpeed = forwardSpeed
    telemetry.lateralSpeed = lateralSpeed
    telemetry.steerInput = steerInput
    telemetry.accelFactor = accelFactor
    telemetry.driftDir = driftDir
    telemetry.driftTier = driftTier
    telemetry.driftCharge = Math.min(1, driftTime / DRIFT_TIER_3_SEC)

    return telemetry
  }

  /** Current steering input (-1 right .. +1 left), useful for wheel visuals. */
  const getSteerInput = () => {
    const isLeft = Boolean(keys.value.ArrowLeft || keys.value.KeyA)
    const isRight = Boolean(keys.value.ArrowRight || keys.value.KeyD)
    const kbSteer = (isLeft ? 1 : 0) - (isRight ? 1 : 0)
    if (kbSteer !== 0) return kbSteer
    const gpSteer = pollDrivingGamepad().steer
    if (Math.abs(gpSteer) > 0.01) return gpSteer
    const touch = pollTouchControls()
    return touch.active ? touch.steer : 0
  }

  /** Whether the Use Item / Boost button is pressed on keyboard, Xbox controller, or touch. */
  const isUseItemPressed = () => {
    if (keys.value.KeyE || keys.value.ShiftLeft || keys.value.ShiftRight) {
      return true
    }
    if (pollDrivingGamepad().useItem) return true
    const touch = pollTouchControls()
    return touch.active && touch.useItem
  }

  return { keys, drive, getSteerInput, isUseItemPressed }
}
