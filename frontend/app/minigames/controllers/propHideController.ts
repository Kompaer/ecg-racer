/**
 * Dedicated Full-Scale Office Prop Controller for Hiders in "Achtung! Security".
 *
 * Unlike tiny karts, players pilot a realistic full-size office chair, filing shelf,
 * PC monitor, or archive box:
 *  - Agile arcade rolling & turning to slip into rooms and park naturally at desks
 *  - Hop (`Space`) to hop smoothly over door thresholds or align near furniture
 *  - Freeze / Lock (`E` / `Q` / `Enter` / Gamepad `X`): freezes motion & hides nametag
 *  - Cycle Disguise (`C` / `F` / Gamepad `Y`): swaps between Office Chair, Shelf, PC Monitor, Box
 */
import type { ExposedRigidBody } from '@tresjs/rapier'
import type { ControlBinding } from '~/composables/useCarControls'
import { pollDrivingGamepad, pollDrivingGamepadSlot } from '~/composables/useGamepad'
import type {
  IMinigamePlayerController,
  MinigameControllerStepOptions,
  MinigameControllerTelemetry
} from './baseController'

function getSlot(binding: ControlBinding): number | null {
  if (binding === 'gamepad_0') return 0
  if (binding === 'gamepad_1') return 1
  if (binding === 'gamepad_2') return 2
  if (binding === 'gamepad_3') return 3
  return null
}

export function createPropHideController(
  binding: ControlBinding,
  getKeys: () => Record<string, boolean>,
  initialYaw = 0
): IMinigamePlayerController {
  let yaw = initialYaw
  let wasPrimaryHeld = false
  let wasSecondaryHeld = false
  let wasJumpHeld = false
  let jumpCooldown = 0
  const gamepadSlot = getSlot(binding)

  const readInput = () => {
    const k = getKeys()
    if (binding === 'kb_wasd') {
      return {
        forward: (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0),
        turn: (k.KeyA ? 1 : 0) - (k.KeyD ? 1 : 0),
        hop: Boolean(k.Space),
        lock: Boolean(k.KeyE || k.KeyQ),
        cycle: Boolean(k.KeyC || k.KeyF)
      }
    }
    if (binding === 'kb_arrows') {
      return {
        forward: (k.ArrowUp ? 1 : 0) - (k.ArrowDown ? 1 : 0),
        turn: (k.ArrowLeft ? 1 : 0) - (k.ArrowRight ? 1 : 0),
        hop: Boolean(k.ShiftRight || k.Numpad0),
        lock: Boolean(k.Enter || k.NumpadEnter || k.Slash),
        cycle: Boolean(k.Period || k.ControlRight)
      }
    }
    if (gamepadSlot !== null) {
      const gp = pollDrivingGamepadSlot(gamepadSlot)
      return {
        forward: gp.throttle - gp.reverse,
        turn: gp.steer,
        hop: gp.drift,
        lock: gp.useItem,
        cycle: gp.handbrake
      }
    }
    const gp = pollDrivingGamepad()
    const kbFwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0)
    const kbTurn = (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0)
    return {
      forward: kbFwd !== 0 ? kbFwd : gp.throttle - gp.reverse,
      turn: kbTurn !== 0 ? kbTurn : gp.steer,
      hop: Boolean(k.Space) || gp.drift,
      lock: Boolean(k.KeyE || k.KeyQ || k.Enter) || gp.useItem,
      cycle: Boolean(k.KeyC || k.KeyF) || gp.handbrake
    }
  }

  return {
    kind: 'prop_hider',
    setYaw(yawRad: number) {
      yaw = yawRad
    },
    step(
      body: ExposedRigidBody['instance'] | null | undefined,
      dtRaw: number,
      options?: MinigameControllerStepOptions
    ): MinigameControllerTelemetry {
      const dt = Math.min(Math.max(dtRaw, 1 / 240), 0.1)
      if (jumpCooldown > 0) jumpCooldown = Math.max(0, jumpCooldown - dt)

      const input = readInput()
      const enabled = options?.inputEnabled ?? true
      const frozen = Boolean(options?.frozen)
      const speedMult = options?.speedMultiplier ?? 1

      const primaryActionPressed = enabled && input.lock && !wasPrimaryHeld
      wasPrimaryHeld = input.lock

      const secondaryActionPressed = enabled && input.cycle && !wasSecondaryHeld
      wasSecondaryHeld = input.cycle

      let speed = 0
      if (body) {
        const vel = body.linvel()
        if (!enabled || frozen) {
          // Completely lock prop motionless so it blends seamlessly with real room furniture!
          body.setLinvel({ x: 0, y: Math.min(vel.y, 0), z: 0 }, true)
          body.setAngvel({ x: 0, y: 0, z: 0 }, true)
        } else {
          const turnSign = options?.invertSteer ? -1 : 1
          yaw += input.turn * turnSign * 3.1 * dt
          const halfYaw = yaw * 0.5
          body.setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) }, true)
          body.setAngvel({ x: 0, y: 0, z: 0 }, true)

          const maxSpd = 10.6 * speedMult
          const fwdX = -Math.sin(yaw)
          const fwdZ = -Math.cos(yaw)
          const targetVx = fwdX * input.forward * maxSpd
          const targetVz = fwdZ * input.forward * maxSpd
          const blend = 1 - Math.exp(-11 * dt)
          const nextVx = vel.x + (targetVx - vel.x) * blend
          const nextVz = vel.z + (targetVz - vel.z) * blend

          let nextVy = vel.y
          if (input.hop && !wasJumpHeld && jumpCooldown <= 0 && Math.abs(vel.y) < 0.7) {
            nextVy = 5.6
            jumpCooldown = 0.55
          }
          wasJumpHeld = input.hop

          body.setLinvel({ x: nextVx, y: nextVy, z: nextVz }, true)
          speed = Math.hypot(nextVx, nextVz)
        }
      }

      return {
        speed,
        steer: input.turn,
        accel: input.forward,
        hopOffset: 0,
        wallImpact: 0,
        lookYaw: yaw,
        lookPitch: 0,
        isFirstPerson: false,
        primaryActionPressed,
        secondaryActionPressed
      }
    },
    reset() {
      wasPrimaryHeld = false
      wasSecondaryHeld = false
      wasJumpHeld = false
      jumpCooldown = 0
    }
  }
}
