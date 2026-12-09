/**
 * Kart Minigame Controller adapter.
 *
 * Wraps `createKartDriverController` cleanly behind `IMinigamePlayerController`
 * so kart-based minigames (Workday Begins, HiWi Vision Pro, ECTS-Jagd, Prüfungsamt,
 * LE-Foyer Sumo) share crisp arcade driving while remaining decoupled from Grand Prix.
 */
import type { ExposedRigidBody } from '@tresjs/rapier'
import { createKartDriverController } from '~/composables/useCarControls'
import type { ControlBinding } from '~/composables/useCarControls'
import type {
  IMinigamePlayerController,
  MinigameControllerStepOptions,
  MinigameControllerTelemetry
} from './baseController'

export function createKartMinigameController(
  binding: ControlBinding,
  getKeys: () => Record<string, boolean>
): IMinigamePlayerController {
  const inner = createKartDriverController(binding, getKeys)
  let wasPrimaryHeld = false

  return {
    kind: 'kart',
    step(
      body: ExposedRigidBody['instance'] | null | undefined,
      dt: number,
      options?: MinigameControllerStepOptions
    ): MinigameControllerTelemetry {
      const enabled = (options?.inputEnabled ?? true) && !options?.frozen
      const t = inner.drive(body, dt, {
        speedMultiplier: options?.speedMultiplier ?? 1,
        slippiness: options?.slippiness ?? 0,
        boostBonusSpeed: options?.boostBonusSpeed ?? 0,
        maxSpeed: options?.maxSpeed ?? 21,
        acceleration: options?.acceleration ?? 32,
        turnSpeed: options?.turnSpeed ?? 2.9,
        invertSteer: options?.invertSteer ?? false,
        inputEnabled: enabled
      })

      const primaryNow = inner.isUseItemPressed()
      const primaryActionPressed = enabled && primaryNow && !wasPrimaryHeld
      wasPrimaryHeld = primaryNow

      let yaw = 0
      if (body) {
        const r = body.rotation()
        yaw = Math.atan2(2 * (r.w * r.y + r.x * r.z), 1 - 2 * (r.y * r.y + r.z * r.z))
      }

      return {
        speed: t.forwardSpeed,
        steer: t.steerInput,
        accel: t.accelFactor,
        hopOffset: t.hopOffset,
        wallImpact: t.impactIntensity,
        lookYaw: yaw,
        lookPitch: 0,
        isFirstPerson: false,
        primaryActionPressed,
        secondaryActionPressed: false
      }
    },
    reset() {
      inner.reset()
      wasPrimaryHeld = false
    }
  }
}
