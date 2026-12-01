import { ref, computed, onMounted } from 'vue'

export interface TouchDrivingState {
  /** Whether touch driving controls are currently active */
  active: boolean
  /** Analog throttle 0..1 */
  throttle: number
  /** Analog brake/reverse 0..1 */
  reverse: number
  /** Analog steering -1 (right) .. +1 (left), matching Three.js yaw sign */
  steer: number
  /** Hold to hop & drift */
  drift: boolean
  /** Use held item / boost */
  useItem: boolean
  /** Auto-accelerate toggle for effortless mobile driving */
  autoAccelerate: boolean
}

const isTouchDevice = ref(false)
const touchOverride = ref<boolean | null>(null)
const autoAccelerate = ref(false)
const touchShowroomSpinDelta = ref(0)

let listenersAttached = false

const touchState: TouchDrivingState = {
  active: false,
  throttle: 0,
  reverse: 0,
  steer: 0,
  drift: false,
  useItem: false,
  autoAccelerate: false
}

function detectTouchHardware(): boolean {
  if (typeof window === 'undefined') return false
  const coarse = typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches
  const touchPoints = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
  const hasTouchEvents = 'ontouchstart' in window
  const mobileUa = typeof navigator !== 'undefined'
    && /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent)
  return Boolean(coarse || mobileUa || (touchPoints && hasTouchEvents))
}

function ensureTouchDetectionListeners() {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true

  isTouchDevice.value = detectTouchHardware()

  window.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      isTouchDevice.value = true
    }
  }, { passive: true })

  window.addEventListener('touchstart', () => {
    isTouchDevice.value = true
  }, { passive: true })
}

/**
 * Triggers mobile haptic vibration via the Web Vibration API (`navigator.vibrate`).
 * Safely no-ops on desktop browsers or devices without vibration support (e.g. iOS Safari).
 */
export function triggerMobileVibration(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  if (!isTouchDevice.value && touchOverride.value !== true) return
  try {
    navigator.vibrate(pattern)
  } catch {
    // Ignore blocked/unsupported vibration calls
  }
}

/** Zero-allocation read for the 60-144fps physics loop. */
export function pollTouchControls(): TouchDrivingState {
  const enabled = touchOverride.value !== null ? touchOverride.value : isTouchDevice.value
  touchState.active = enabled
  touchState.autoAccelerate = autoAccelerate.value
  if (!enabled) {
    touchState.throttle = 0
    touchState.reverse = 0
    touchState.steer = 0
    touchState.drift = false
    touchState.useItem = false
  }
  return touchState
}

export function setTouchSteer(val: number): void {
  touchState.steer = Math.max(-1, Math.min(1, val))
}

export function setTouchThrottle(val: number): void {
  touchState.throttle = Math.max(0, Math.min(1, val))
}

export function setTouchReverse(val: number): void {
  touchState.reverse = Math.max(0, Math.min(1, val))
}

export function setTouchDrift(pressed: boolean): void {
  touchState.drift = pressed
}

export function setTouchUseItem(pressed: boolean): void {
  touchState.useItem = pressed
}

export function resetTouchControls(): void {
  touchState.throttle = 0
  touchState.reverse = 0
  touchState.steer = 0
  touchState.drift = false
  touchState.useItem = false
}

export function addShowroomSwipeVelocity(deltaRadPerSec: number): void {
  touchShowroomSpinDelta.value = deltaRadPerSec
}

export function useTouchControls() {
  onMounted(() => {
    ensureTouchDetectionListeners()
  })

  const showTouchControls = computed(() => {
    return touchOverride.value !== null ? touchOverride.value : isTouchDevice.value
  })

  const toggleTouchControls = () => {
    touchOverride.value = !showTouchControls.value
    if (!touchOverride.value) {
      resetTouchControls()
    }
  }

  const toggleAutoAccelerate = () => {
    autoAccelerate.value = !autoAccelerate.value
    triggerMobileVibration(16)
  }

  return {
    isTouchDevice,
    showTouchControls,
    autoAccelerate,
    touchShowroomSpinDelta,
    toggleTouchControls,
    toggleAutoAccelerate,
    triggerMobileVibration
  }
}
