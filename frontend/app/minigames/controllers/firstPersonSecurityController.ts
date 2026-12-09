/**
 * Dedicated First-Person Walking Controller for the Security Guard in "Achtung! Security".
 *
 * Completely independent from `useCarControls.ts`:
 *  - Smooth directional walking (WASD / Arrows / Gamepad Left Stick) + Sprint (Shift / LT)
 *  - Pointer-Lock mouse look (plus Q/E / Right-Stick / Arrows fallback when pointer isn't locked)
 *  - Hop / Jump (Space / A)
 *  - Edge-triggered GRAB action (Left Click / F / E / Enter / Gamepad X or RB)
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

export function createFirstPersonSecurityController(
  binding: ControlBinding,
  getKeys: () => Record<string, boolean>,
  initialYaw = 0
): IMinigamePlayerController {
  let yaw = initialYaw
  let pitch = -0.06
  let wasPrimaryHeld = false
  let pendingPointerGrab = false
  let wasJumpHeld = false
  let jumpCooldown = 0
  const gamepadSlot = getSlot(binding)

  const readInput = () => {
    const k = getKeys()
    if (binding === 'kb_wasd') {
      return {
        moveForward: (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0),
        moveRight: (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0),
        turnYaw: (k.KeyQ ? 1 : 0) - (k.KeyE ? 1 : 0),
        sprint: Boolean(k.ShiftLeft),
        jump: Boolean(k.Space),
        grab: Boolean(k.KeyF || k.KeyE)
      }
    }
    if (binding === 'kb_arrows') {
      return {
        moveForward: (k.ArrowUp ? 1 : 0) - (k.ArrowDown ? 1 : 0),
        moveRight: 0,
        turnYaw: (k.ArrowLeft ? 1 : 0) - (k.ArrowRight ? 1 : 0),
        sprint: Boolean(k.ShiftRight || k.ControlRight),
        jump: Boolean(k.Numpad0 || k.Period),
        grab: Boolean(k.Enter || k.NumpadEnter || k.Slash || k.Backspace)
      }
    }
    if (gamepadSlot !== null) {
      const gp = pollDrivingGamepadSlot(gamepadSlot)
      return {
        moveForward: gp.throttle - gp.reverse,
        moveRight: 0,
        turnYaw: -gp.rightStickX * 1.45 + gp.steer * 0.9,
        sprint: gp.drift,
        jump: gp.handbrake,
        grab: gp.useItem
      }
    }
    // Single-player 'all': WASD + Arrows + Mouse Look + Gamepad
    const gp = pollDrivingGamepad()
    const kbFwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0)
    const kbStrafe = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0)
    const kbTurn = (k.KeyQ || k.ArrowLeft ? 1 : 0) - (k.ArrowRight ? 1 : 0)
    return {
      moveForward: kbFwd !== 0 ? kbFwd : gp.throttle - gp.reverse,
      moveRight: kbStrafe,
      turnYaw: kbTurn !== 0 ? kbTurn : (-gp.rightStickX * 1.45 + gp.steer * 0.75),
      sprint: Boolean(k.ShiftLeft || k.ShiftRight) || gp.drift,
      jump: Boolean(k.Space),
      grab: Boolean(k.KeyF || k.KeyE || k.Enter) || gp.useItem
    }
  }

  return {
    kind: 'fps_security',
    addLookDelta(deltaX: number, deltaY: number) {
      yaw -= deltaX * 0.0024
      pitch = Math.max(-0.85, Math.min(0.68, pitch - deltaY * 0.0022))
    },
    triggerPointerPrimary() {
      pendingPointerGrab = true
    },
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
      const speedMult = options?.speedMultiplier ?? 1

      const primaryNow = input.grab || pendingPointerGrab
      const primaryActionPressed = enabled && primaryNow && (!wasPrimaryHeld || pendingPointerGrab)
      wasPrimaryHeld = input.grab
      pendingPointerGrab = false

      if (enabled && Math.abs(input.turnYaw) > 0.01) {
        const turnSign = options?.invertSteer ? -1 : 1
        yaw += input.turnYaw * turnSign * 2.45 * dt
      }

      // Compute forward & right vectors in Three.js (-Z forward when yaw = 0)
      const sinY = Math.sin(yaw)
      const cosY = Math.cos(yaw)
      const fwdX = -sinY
      const fwdZ = -cosY
      const rightX = cosY
      const rightZ = -sinY

      let speed = 0
      if (body) {
        const vel = body.linvel()
        const halfYaw = yaw * 0.5
        body.setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) }, true)
        body.setAngvel({ x: 0, y: 0, z: 0 }, true)

        if (!enabled || options?.frozen) {
          const damp = Math.exp(-10 * dt)
          body.setLinvel({ x: vel.x * damp, y: vel.y, z: vel.z * damp }, true)
        } else {
          const walkBase = (input.sprint ? 11.4 : 7.8) * speedMult
          let wishX = fwdX * input.moveForward + rightX * input.moveRight
          let wishZ = fwdZ * input.moveForward + rightZ * input.moveRight
          const wishLen = Math.hypot(wishX, wishZ)
          if (wishLen > 1e-4) {
            wishX = (wishX / wishLen) * walkBase
            wishZ = (wishZ / wishLen) * walkBase
          } else {
            wishX = 0
            wishZ = 0
          }

          const accelRate = wishLen > 1e-4 ? 14 : 12
          const blend = 1 - Math.exp(-accelRate * dt)
          const nextVx = vel.x + (wishX - vel.x) * blend
          const nextVz = vel.z + (wishZ - vel.z) * blend

          let nextVy = vel.y
          if (input.jump && !wasJumpHeld && jumpCooldown <= 0 && Math.abs(vel.y) < 0.65) {
            nextVy = 5.4
            jumpCooldown = 0.5
          }
          wasJumpHeld = input.jump

          body.setLinvel({ x: nextVx, y: nextVy, z: nextVz }, true)
          speed = Math.hypot(nextVx, nextVz)
        }
      }

      return {
        speed,
        steer: input.moveRight,
        accel: input.moveForward,
        hopOffset: 0,
        wallImpact: 0,
        lookYaw: yaw,
        lookPitch: pitch,
        isFirstPerson: true,
        primaryActionPressed,
        secondaryActionPressed: false
      }
    },
    reset() {
      pitch = -0.06
      wasPrimaryHeld = false
      pendingPointerGrab = false
      wasJumpHeld = false
      jumpCooldown = 0
    }
  }
}
