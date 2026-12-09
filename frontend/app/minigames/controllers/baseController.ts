/**
 * Common interface for modular minigame player controllers.
 *
 * Each game mode selects its own controller implementation (Kart, First-Person Security,
 * Full-Scale Prop Hider, Sumo Dash Kart) so changing physics or controls in one minigame
 * NEVER affects normal Grand Prix racing (`useCarControls.ts`).
 */
import type { ExposedRigidBody } from '@tresjs/rapier'

export interface MinigameControllerTelemetry {
  /** Signed or unsigned horizontal movement speed (m/s) for animations & audio. */
  speed: number
  /** Steering / lateral strafe indicator (-1..+1). */
  steer: number
  /** Longitudinal accel factor (-1..+1). */
  accel: number
  /** Visual parabolic hop offset (m). */
  hopOffset: number
  /** 0..1 sudden wall collision impact (used by HiWi Vision Pro integrity drop!). */
  wallImpact: number
  /** Active camera yaw (rad) for First-Person or Orbit controllers. */
  lookYaw: number
  /** Active camera pitch (rad) for First-Person controllers. */
  lookPitch: number
  /** True when this controller uses a First-Person eye camera instead of 3rd-person follow cam. */
  isFirstPerson: boolean
  /** Edge-triggered primary mode action (e.g., Security GRAB, Prop LOCK, Sumo DASH). */
  primaryActionPressed: boolean
  /** Edge-triggered secondary mode action (e.g., Prop CYCLE DISGUISE). */
  secondaryActionPressed: boolean
}

export interface MinigameControllerStepOptions {
  /** Multiplier from mode / chaos rules (e.g. USB carrier slowdown or Sumo speed). */
  speedMultiplier?: number
  /** When false, player cannot move (countdown, blindfolded Hide Phase, stunned, or eliminated). */
  inputEnabled?: boolean
  /** When true, prop is frozen in place (zeroes horizontal & rotational velocity). */
  frozen?: boolean
  /** Invert horizontal steering (Mirrored mode). */
  invertSteer?: boolean
  /** Kart stats override for kart-based minigames. */
  maxSpeed?: number
  acceleration?: number
  turnSpeed?: number
  boostBonusSpeed?: number
  slippiness?: number
}

export interface IMinigamePlayerController {
  readonly kind: 'kart' | 'fps_security' | 'prop_hider'
  step: (
    body: ExposedRigidBody['instance'] | null | undefined,
    dt: number,
    options?: MinigameControllerStepOptions
  ) => MinigameControllerTelemetry
  /** Optional mouse look delta injection (pointer-lock for First-Person Security). */
  addLookDelta?: (deltaX: number, deltaY: number) => void
  /** Optional pointer click injection (left-click GRAB for First-Person Security). */
  triggerPointerPrimary?: () => void
  /** Sync controller yaw when body is teleported / spawned. */
  setYaw?: (yawRad: number) => void
  reset: () => void
}
