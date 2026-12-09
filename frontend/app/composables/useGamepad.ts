import { ref, onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import { triggerMobileVibration } from '~/composables/useTouchControls'

export interface DrivingGamepadState {
  connected: boolean
  /** Analog throttle 0..1 (RT trigger or A button) */
  throttle: number
  /** Analog brake/reverse 0..1 (LT trigger or B button) */
  reverse: number
  /** Hop & Drift (RB button) */
  drift: boolean
  /** Hard handbrake (Y button) */
  handbrake: boolean
  /** Analog steering -1 (right) .. +1 (left) to match Three.js yaw sign */
  steer: number
  /** Use held item / boost (LB or X button) */
  useItem: boolean
  /** Unstuck / Respawn to last checkpoint (View/Back or D-Pad Down) */
  unstuck: boolean
  /** Right stick X (-1..+1) for camera / turntable */
  rightStickX: number
  /** Menu / Start button */
  startPressed: boolean
}

export interface GamepadMenuNavOptions {
  /** Only navigate when this returns true (e.g. false during active 3D race) */
  enabled: () => boolean
  /** Root container to search for focusable menu controls */
  containerRef: Ref<HTMLElement | null>
  onMove?: () => void
  onBack?: () => void
  onPrevTab?: () => void
  onNextTab?: () => void
  onStart?: () => void
  onX?: () => void
  onY?: () => void
}

export interface ConnectedGamepadInfo {
  /** Native navigator.getGamepads() index */
  index: number
  /** Friendly display label */
  label: string
}

// Shared reactive singleton state across the app
const isGamepadConnected = ref(false)
const gamepadName = ref<string>('')
const connectedGamepads = ref<ConnectedGamepadInfo[]>([])
const activeInputMode = ref<'keyboard' | 'gamepad'>('keyboard')
const rightStickPreviewX = ref(0)

let preferredGamepadIndex: number | null = null
let globalListenersAttached = false

/** Scans navigator.getGamepads() and keeps `connectedGamepads` in sync (up to 4 pads). */
export function refreshConnectedGamepads(): ConnectedGamepadInfo[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    if (connectedGamepads.value.length > 0) connectedGamepads.value = []
    return []
  }
  const pads = navigator.getGamepads()
  const list: ConnectedGamepadInfo[] = []
  if (pads) {
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i]
      if (!pad || !pad.connected) continue
      list.push({
        index: pad.index,
        label: formatGamepadLabel(pad.id)
      })
    }
  }
  const changed = list.length !== connectedGamepads.value.length
    || list.some((item, idx) => {
      const cur = connectedGamepads.value[idx]
      return !cur || cur.index !== item.index || cur.label !== item.label
    })
  if (changed) {
    connectedGamepads.value = list
  }
  if (list.length > 0) {
    if (!isGamepadConnected.value) isGamepadConnected.value = true
    if (!gamepadName.value) gamepadName.value = list[0]!.label
  } else if (isGamepadConnected.value) {
    isGamepadConnected.value = false
    gamepadName.value = ''
    preferredGamepadIndex = null
  }
  return list
}

function setInputMode(mode: 'keyboard' | 'gamepad') {
  if (activeInputMode.value === mode) return
  activeInputMode.value = mode
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.inputMode = mode
  }
}

function applyDeadzone(raw: number, deadzone = 0.16): number {
  const abs = Math.abs(raw)
  if (abs <= deadzone) return 0
  const scaled = (abs - deadzone) / (1 - deadzone)
  return Math.sign(raw) * Math.min(1, scaled)
}

function getButtonValue(gp: Gamepad, idx: number): number {
  const btn = gp.buttons[idx]
  if (!btn) return 0
  if (typeof btn.value === 'number') return btn.value
  return btn.pressed ? 1 : 0
}

function isButtonPressed(gp: Gamepad, idx: number, threshold = 0.45): boolean {
  const btn = gp.buttons[idx]
  if (!btn) return false
  return btn.pressed || btn.value >= threshold
}

function formatGamepadLabel(id: string): string {
  const lower = id.toLowerCase()
  if (lower.includes('xbox') || lower.includes('xinput') || lower.includes('045e')) {
    return 'Xbox Controller'
  }
  if (lower.includes('dualsense') || lower.includes('dualshock') || lower.includes('054c')) {
    return 'PlayStation Controller'
  }
  if (lower.includes('pro controller') || lower.includes('nintendo')) {
    return 'Nintendo Controller'
  }
  const clean = id.replace(/\s*\(.*?\)\s*/g, '').trim()
  return clean.slice(0, 24) || 'Gamepad'
}

export function getActiveGamepad(): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null
  }
  const pads = navigator.getGamepads()
  if (!pads) return null

  let fallback: Gamepad | null = null
  let standardPad: Gamepad | null = null

  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i]
    if (!pad || !pad.connected) continue

    // If user actively pressed something on this pad, prefer it
    const hasActivity = pad.buttons.some(b => b.pressed || b.value > 0.35)
      || pad.axes.some(a => Math.abs(a) > 0.35)
    if (hasActivity) {
      preferredGamepadIndex = pad.index
    }

    if (!fallback) fallback = pad
    if (!standardPad && pad.mapping === 'standard') standardPad = pad
  }

  let chosen: Gamepad | null = null
  if (preferredGamepadIndex !== null) {
    const pref = pads[preferredGamepadIndex]
    if (pref && pref.connected) {
      chosen = pref
    }
  }
  if (!chosen) {
    chosen = standardPad ?? fallback
  }

  if (chosen) {
    if (!isGamepadConnected.value) {
      isGamepadConnected.value = true
    }
    const label = formatGamepadLabel(chosen.id)
    if (gamepadName.value !== label) {
      gamepadName.value = label
    }
  } else if (isGamepadConnected.value) {
    isGamepadConnected.value = false
    gamepadName.value = ''
    preferredGamepadIndex = null
  }

  return chosen
}

function createEmptyDrivingState(): DrivingGamepadState {
  return {
    connected: false,
    throttle: 0,
    reverse: 0,
    drift: false,
    handbrake: false,
    steer: 0,
    useItem: false,
    unstuck: false,
    rightStickX: 0,
    startPressed: false
  }
}

function readGamepadIntoState(gp: Gamepad | null, target: DrivingGamepadState): DrivingGamepadState {
  if (!gp || !gp.connected) {
    target.connected = false
    target.throttle = 0
    target.reverse = 0
    target.drift = false
    target.handbrake = false
    target.steer = 0
    target.useItem = false
    target.unstuck = false
    target.rightStickX = 0
    target.startPressed = false
    return target
  }

  const rt = getButtonValue(gp, 7)
  const lt = getButtonValue(gp, 6)
  const btnA = isButtonPressed(gp, 0) ? 1 : 0
  const btnB = isButtonPressed(gp, 1) ? 1 : 0
  const btnX = isButtonPressed(gp, 2)
  const btnY = isButtonPressed(gp, 3)
  const btnLB = isButtonPressed(gp, 4)
  const btnRB = isButtonPressed(gp, 5)
  const btnBack = isButtonPressed(gp, 8)
  const btnStart = isButtonPressed(gp, 9)
  const dpadDown = isButtonPressed(gp, 13)
  const dpadLeft = isButtonPressed(gp, 14)
  const dpadRight = isButtonPressed(gp, 15)

  const rawStickX = applyDeadzone(gp.axes[0] ?? 0, 0.16)
  const curvedStick = Math.sign(rawStickX) * Math.pow(Math.abs(rawStickX), 1.25)
  const dpadSteer = (dpadLeft ? 1 : 0) - (dpadRight ? 1 : 0)
  const steer = dpadSteer !== 0 ? dpadSteer : -curvedStick

  const throttle = Math.max(rt > 0.06 ? rt : 0, btnA)
  const reverse = Math.max(lt > 0.06 ? lt : 0, btnB)
  const rightStickX = applyDeadzone(gp.axes[2] ?? 0, 0.18)

  if (throttle > 0.15 || reverse > 0.15 || Math.abs(steer) > 0.2 || btnX || btnLB || btnRB || btnBack || dpadDown) {
    setInputMode('gamepad')
  }

  target.connected = true
  target.throttle = throttle
  target.reverse = reverse
  target.drift = btnRB
  target.handbrake = btnY
  target.steer = steer
  target.useItem = btnX || btnLB
  target.unstuck = btnBack || dpadDown
  target.rightStickX = rightStickX
  target.startPressed = btnStart
  return target
}

const drivingState: DrivingGamepadState = createEmptyDrivingState()
const slotDrivingStates: DrivingGamepadState[] = [
  createEmptyDrivingState(),
  createEmptyDrivingState(),
  createEmptyDrivingState(),
  createEmptyDrivingState()
]

/**
 * Zero-allocation poll intended for 60-144fps physics/render loops (single-player / any pad).
 */
export function pollDrivingGamepad(): DrivingGamepadState {
  return readGamepadIntoState(getActiveGamepad(), drivingState)
}

/**
 * Resolves the Nth connected gamepad (slot 0 = 1st connected pad, slot 1 = 2nd, etc.)
 * so local multiplayer works seamlessly even if the browser assigns sparse indices.
 */
export function getGamepadBySlot(slot: number): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null
  }
  const pads = navigator.getGamepads()
  if (!pads) return null
  let found = 0
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i]
    if (!pad || !pad.connected) continue
    if (found === slot) return pad
    found += 1
  }
  return null
}

/** Zero-allocation per-slot gamepad poll for 2-4 player local splitscreen. */
export function pollDrivingGamepadSlot(slot: number): DrivingGamepadState {
  const safeSlot = Math.max(0, Math.min(3, slot))
  const target = slotDrivingStates[safeSlot]!
  return readGamepadIntoState(getGamepadBySlot(safeSlot), target)
}

/** Triggers dual-rumble on a specific connected gamepad slot (used in splitscreen). */
export function triggerGamepadRumbleForSlot(
  slot: number,
  durationMs = 140,
  weakMagnitude = 0.35,
  strongMagnitude = 0.25
): void {
  const gp = getGamepadBySlot(slot)
  if (!gp) return
  try {
    const actuator = (gp as Gamepad & {
      vibrationActuator?: {
        playEffect?: (
          type: string,
          params: {
            startDelay?: number
            duration: number
            weakMagnitude: number
            strongMagnitude: number
          }
        ) => Promise<void>
      }
    }).vibrationActuator
    if (actuator?.playEffect) {
      void actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: Math.min(1, Math.max(0, weakMagnitude)),
        strongMagnitude: Math.min(1, Math.max(0, strongMagnitude))
      })
    }
  } catch {
    // Ignore unsupported vibrationActuator
  }
}

/**
 * Triggers dual-rumble vibration on Xbox controllers AND haptic vibration on mobile devices.
 */
export function triggerGamepadRumble(
  durationMs = 140,
  weakMagnitude = 0.35,
  strongMagnitude = 0.25
): void {
  // Mobile Web Vibration API haptics (auto-active on touch devices)
  const clampedDur = Math.max(18, Math.min(400, Math.round(durationMs)))
  if (strongMagnitude >= 0.42 && clampedDur >= 180) {
    triggerMobileVibration([
      Math.round(clampedDur * 0.32),
      26,
      Math.round(clampedDur * 0.52)
    ])
  } else {
    const mobilePulse = Math.max(16, Math.round(clampedDur * (0.45 + strongMagnitude * 0.45)))
    triggerMobileVibration(mobilePulse)
  }

  const gp = getActiveGamepad()
  if (!gp) return
  try {
    const actuator = (gp as Gamepad & {
      vibrationActuator?: {
        playEffect?: (
          type: string,
          params: {
            startDelay?: number
            duration: number
            weakMagnitude: number
            strongMagnitude: number
          }
        ) => Promise<void>
      }
    }).vibrationActuator
    if (actuator?.playEffect) {
      void actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: Math.min(1, Math.max(0, weakMagnitude)),
        strongMagnitude: Math.min(1, Math.max(0, strongMagnitude))
      })
    }
  } catch {
    // Ignore browsers that don't support vibrationActuator
  }
}

function ensureGlobalGamepadListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return
  globalListenersAttached = true

  window.addEventListener('gamepadconnected', (e: GamepadEvent) => {
    preferredGamepadIndex = e.gamepad.index
    isGamepadConnected.value = true
    gamepadName.value = formatGamepadLabel(e.gamepad.id)
    refreshConnectedGamepads()
    setInputMode('gamepad')
  })

  window.addEventListener('gamepaddisconnected', () => {
    getActiveGamepad()
    refreshConnectedGamepads()
  })

  window.addEventListener('pointerdown', () => {
    setInputMode('keyboard')
  }, { passive: true })

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) {
      setInputMode('keyboard')
    }
  }, { passive: true })
}

export function useGamepadStatus() {
  onMounted(() => {
    ensureGlobalGamepadListeners()
    getActiveGamepad()
    refreshConnectedGamepads()
  })

  return {
    isGamepadConnected,
    gamepadName,
    connectedGamepads,
    refreshConnectedGamepads,
    activeInputMode,
    rightStickPreviewX,
    triggerGamepadRumble
  }
}

const FOCUSABLE_SELECTOR = [
  '[data-gp-item]:not([disabled]):not([aria-disabled="true"])',
  'button:not([disabled]):not([aria-disabled="true"])',
  'a[href]:not([aria-disabled="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])'
].join(', ')

function getVisibleFocusableElements(root: HTMLElement): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return nodes.filter((el) => {
    if (el.dataset.gpSkip === 'true') return false
    if (el.tabIndex < 0) return false
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
      return false
    }
    const rect = el.getBoundingClientRect()
    return rect.width > 4 && rect.height > 4
  })
}

function findSpatialNeighbor(
  current: HTMLElement,
  candidates: HTMLElement[],
  dirX: number,
  dirY: number
): HTMLElement | null {
  const curRect = current.getBoundingClientRect()
  const cx = curRect.left + curRect.width * 0.5
  const cy = curRect.top + curRect.height * 0.5

  let bestStrict: HTMLElement | null = null
  let bestStrictScore = Number.POSITIVE_INFINITY
  let bestWide: HTMLElement | null = null
  let bestWideScore = Number.POSITIVE_INFINITY

  for (const el of candidates) {
    if (el === current) continue
    const rect = el.getBoundingClientRect()
    const ex = rect.left + rect.width * 0.5
    const ey = rect.top + rect.height * 0.5
    const dx = ex - cx
    const dy = ey - cy

    const primary = dx * dirX + dy * dirY
    if (primary <= 4) continue

    const perp = Math.abs(dx * -dirY + dy * dirX)

    // Strict cone prefers elements aligned in the same row/column
    if (perp <= primary * 1.45 + 56) {
      const score = primary + perp * 2.1
      if (score < bestStrictScore) {
        bestStrictScore = score
        bestStrict = el
      }
    }

    // Wide fallback lets navigation jump cleanly between columns/sections
    const wideScore = primary + perp * 3.4
    if (wideScore < bestWideScore) {
      bestWideScore = wideScore
      bestWide = el
    }
  }

  return bestStrict ?? bestWide
}

/**
 * Spatial D-Pad / Left-Stick + A/B/X/Y/LB/RB/Start navigation for menus.
 * Also reads Right Stick X into `rightStickPreviewX` to spin the 3D kart turntable.
 */
export function useGamepadMenuNav(options: GamepadMenuNavOptions) {
  let rafId: number | null = null
  let prevButtons: Record<number, boolean> = {}
  let heldDir: 'up' | 'down' | 'left' | 'right' | null = null
  let dirNextFireAt = 0

  const focusElement = (el: HTMLElement) => {
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }

  const moveFocus = (dir: 'up' | 'down' | 'left' | 'right') => {
    const root = options.containerRef.value
    if (!root) return
    const items = getVisibleFocusableElements(root)
    if (items.length === 0) return

    const active = document.activeElement as HTMLElement | null
    if (!active || !root.contains(active) || !items.includes(active)) {
      const preferred = items.find(el => el.dataset.gpDefault === 'true') ?? items[0]!
      focusElement(preferred)
      return
    }

    const dirX = dir === 'right' ? 1 : dir === 'left' ? -1 : 0
    const dirY = dir === 'down' ? 1 : dir === 'up' ? -1 : 0
    const neighbor = findSpatialNeighbor(active, items, dirX, dirY)
    if (neighbor) {
      focusElement(neighbor)
      options.onMove?.()
    }
  }

  const activateFocused = () => {
    const root = options.containerRef.value
    if (!root) return
    const items = getVisibleFocusableElements(root)
    if (items.length === 0) return

    const active = document.activeElement as HTMLElement | null
    if (!active || !root.contains(active)) {
      const preferred = items.find(el => el.dataset.gpDefault === 'true') ?? items[0]!
      focusElement(preferred)
      return
    }

    if (active instanceof HTMLInputElement) {
      active.focus()
      active.select?.()
      return
    }

    if (active instanceof HTMLSelectElement) {
      const nextIdx = (active.selectedIndex + 1) % Math.max(1, active.options.length)
      active.selectedIndex = nextIdx
      active.dispatchEvent(new Event('change', { bubbles: true }))
      return
    }

    active.click()
  }

  const tick = (now: number) => {
    rafId = window.requestAnimationFrame(tick)

    const gp = getActiveGamepad()
    if (!gp) {
      rightStickPreviewX.value = 0
      prevButtons = {}
      heldDir = null
      return
    }

    if (!options.enabled()) {
      rightStickPreviewX.value = 0
      prevButtons = {}
      heldDir = null
      return
    }

    // Update 3D kart turntable rotation from Right Stick X
    const rsX = applyDeadzone(gp.axes[2] ?? 0, 0.18)
    rightStickPreviewX.value = rsX

    const stickX = gp.axes[0] ?? 0
    const stickY = gp.axes[1] ?? 0

    let dir: 'up' | 'down' | 'left' | 'right' | null = null
    if (isButtonPressed(gp, 12) || stickY < -0.55) dir = 'up'
    else if (isButtonPressed(gp, 13) || stickY > 0.55) dir = 'down'
    else if (isButtonPressed(gp, 14) || stickX < -0.55) dir = 'left'
    else if (isButtonPressed(gp, 15) || stickX > 0.55) dir = 'right'

    if (dir) {
      setInputMode('gamepad')
      if (dir !== heldDir) {
        heldDir = dir
        dirNextFireAt = now + 310
        moveFocus(dir)
      } else if (now >= dirNextFireAt) {
        dirNextFireAt = now + 115
        moveFocus(dir)
      }
    } else {
      heldDir = null
    }

    const justPressed = (idx: number): boolean => {
      const down = isButtonPressed(gp, idx)
      const wasDown = Boolean(prevButtons[idx])
      prevButtons[idx] = down
      if (down && !wasDown) {
        setInputMode('gamepad')
        return true
      }
      return false
    }

    if (justPressed(0)) {
      activateFocused()
    } else if (justPressed(1)) {
      const active = document.activeElement as HTMLElement | null
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        active.blur()
      } else {
        options.onBack?.()
      }
    } else if (justPressed(4)) {
      options.onPrevTab?.()
    } else if (justPressed(5)) {
      options.onNextTab?.()
    } else if (justPressed(2)) {
      options.onX?.()
    } else if (justPressed(3)) {
      options.onY?.()
    } else if (justPressed(9)) {
      options.onStart?.()
    }
  }

  onMounted(() => {
    ensureGlobalGamepadListeners()
    getActiveGamepad()
    if (typeof window !== 'undefined') {
      rafId = window.requestAnimationFrame(tick)
    }
  })

  onUnmounted(() => {
    if (rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    rightStickPreviewX.value = 0
  })

  return {
    isGamepadConnected,
    gamepadName,
    activeInputMode,
    rightStickPreviewX
  }
}
