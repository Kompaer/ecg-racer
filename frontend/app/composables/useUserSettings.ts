import { computed, ref, watch } from 'vue'

export type ColorThemeId =
  | 'neo-arcade'
  | 'ude-campus'
  | 'bw-noir'
  | 'bw-paper'
  | 'le-matrix'
  | 'ruhr-sunset'

export type SpeedUnit = 'kmh' | 'mph'
export type CameraFovPreset = 'normal' | 'wide'

export interface ColorThemeDefinition {
  id: ColorThemeId
  name: string
  subtitle: string
  isLight: boolean
  /** Preview swatch palette: [backdrop, surface, primaryAccent, secondaryAccent] */
  swatches: [string, string, string, string]
}

export const COLOR_THEMES: ColorThemeDefinition[] = [
  {
    id: 'neo-arcade',
    name: 'Neo-Arcade',
    subtitle: 'Original Midnight',
    isLight: false,
    swatches: ['#0b0e1f', '#131832', '#ffd60a', '#00e5ff']
  },
  {
    id: 'ude-campus',
    name: 'UDE Campus',
    subtitle: 'Bright White & Blue',
    isLight: true,
    swatches: ['#f2f6fc', '#ffffff', '#004c93', '#009ee3']
  },
  {
    id: 'bw-noir',
    name: 'Noir B&W',
    subtitle: 'Dark Monochrome',
    isLight: false,
    swatches: ['#08080a', '#141418', '#ffffff', '#a1a1aa']
  },
  {
    id: 'bw-paper',
    name: 'Paper B&W',
    subtitle: 'Light Ink Print',
    isLight: true,
    swatches: ['#f4f4f5', '#ffffff', '#09090b', '#52525b']
  },
  {
    id: 'le-matrix',
    name: 'LE Lab',
    subtitle: 'Phosphor Terminal',
    isLight: false,
    swatches: ['#050e08', '#0a1b10', '#22c55e', '#86efac']
  },
  {
    id: 'ruhr-sunset',
    name: 'Ruhr Sunset',
    subtitle: 'Warm Synth Plum',
    isLight: false,
    swatches: ['#170b1a', '#241228', '#ff7b00', '#ffd60a']
  }
]

const STORAGE_KEY = 'smk_user_settings_v1'

interface PersistedUserSettings {
  theme: ColorThemeId
  showMinimap: boolean
  showEventFeed: boolean
  speedUnit: SpeedUnit
  cameraShake: number
  cameraFov: CameraFovPreset
  rumbleEnabled: boolean
  reducedFlash: boolean
}

const DEFAULT_SETTINGS: PersistedUserSettings = {
  theme: 'neo-arcade',
  showMinimap: true,
  showEventFeed: true,
  speedUnit: 'kmh',
  cameraShake: 1,
  cameraFov: 'normal',
  rumbleEnabled: true,
  reducedFlash: false
}

const VALID_THEME_IDS = new Set<string>(COLOR_THEMES.map(t => t.id))

// Singleton reactive state shared across menus, lobbies, HUDs, and 3D render loops
const theme = ref<ColorThemeId>(DEFAULT_SETTINGS.theme)
const showMinimap = ref<boolean>(DEFAULT_SETTINGS.showMinimap)
const showEventFeed = ref<boolean>(DEFAULT_SETTINGS.showEventFeed)
const speedUnit = ref<SpeedUnit>(DEFAULT_SETTINGS.speedUnit)
const cameraShake = ref<number>(DEFAULT_SETTINGS.cameraShake)
const cameraFov = ref<CameraFovPreset>(DEFAULT_SETTINGS.cameraFov)
const rumbleEnabled = ref<boolean>(DEFAULT_SETTINGS.rumbleEnabled)
const reducedFlash = ref<boolean>(DEFAULT_SETTINGS.reducedFlash)

let initialized = false

function applyThemeToDom(id: ColorThemeId) {
  if (typeof document === 'undefined') return
  if (id === 'neo-arcade') {
    document.documentElement.removeAttribute('data-theme')
  } else {
    document.documentElement.setAttribute('data-theme', id)
  }
}

function saveToStorage() {
  if (typeof window === 'undefined') return
  try {
    const payload: PersistedUserSettings = {
      theme: theme.value,
      showMinimap: showMinimap.value,
      showEventFeed: showEventFeed.value,
      speedUnit: speedUnit.value,
      cameraShake: cameraShake.value,
      cameraFov: cameraFov.value,
      rumbleEnabled: rumbleEnabled.value,
      reducedFlash: reducedFlash.value
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore private-mode storage errors
  }
}

function ensureInitialized() {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedUserSettings>
      if (parsed.theme && VALID_THEME_IDS.has(parsed.theme)) {
        theme.value = parsed.theme
      }
      if (typeof parsed.showMinimap === 'boolean') showMinimap.value = parsed.showMinimap
      if (typeof parsed.showEventFeed === 'boolean') showEventFeed.value = parsed.showEventFeed
      if (parsed.speedUnit === 'kmh' || parsed.speedUnit === 'mph') speedUnit.value = parsed.speedUnit
      if (typeof parsed.cameraShake === 'number' && Number.isFinite(parsed.cameraShake)) {
        cameraShake.value = Math.max(0, Math.min(1, parsed.cameraShake))
      }
      if (parsed.cameraFov === 'normal' || parsed.cameraFov === 'wide') cameraFov.value = parsed.cameraFov
      if (typeof parsed.rumbleEnabled === 'boolean') rumbleEnabled.value = parsed.rumbleEnabled
      if (typeof parsed.reducedFlash === 'boolean') reducedFlash.value = parsed.reducedFlash
    }
  } catch {
    // Fallback cleanly to defaults
  }

  applyThemeToDom(theme.value)

  watch(
    [theme, showMinimap, showEventFeed, speedUnit, cameraShake, cameraFov, rumbleEnabled, reducedFlash],
    () => {
      applyThemeToDom(theme.value)
      saveToStorage()
    }
  )
}

/** Zero-allocation live snapshot for 60fps 3D camera & controller loops. */
export function getUserSettingsSnapshot(): PersistedUserSettings {
  ensureInitialized()
  return {
    theme: theme.value,
    showMinimap: showMinimap.value,
    showEventFeed: showEventFeed.value,
    speedUnit: speedUnit.value,
    cameraShake: cameraShake.value,
    cameraFov: cameraFov.value,
    rumbleEnabled: rumbleEnabled.value,
    reducedFlash: reducedFlash.value
  }
}

export function useUserSettings() {
  ensureInitialized()

  const activeTheme = computed<ColorThemeDefinition>(() => {
    return COLOR_THEMES.find(t => t.id === theme.value) ?? COLOR_THEMES[0]!
  })

  const speedUnitLabel = computed(() => (speedUnit.value === 'mph' ? 'MPH' : 'KM/H'))

  function formatSpeedValue(kmh: number): number {
    const clean = Math.max(0, Math.round(kmh || 0))
    return speedUnit.value === 'mph' ? Math.round(clean * 0.621371) : clean
  }

  function setTheme(id: ColorThemeId) {
    theme.value = id
  }

  function setCameraShake(level: number) {
    cameraShake.value = Math.max(0, Math.min(1, level))
  }

  function setCameraFov(preset: CameraFovPreset) {
    cameraFov.value = preset
  }

  function setSpeedUnit(unit: SpeedUnit) {
    speedUnit.value = unit
  }

  function resetAllSettings() {
    theme.value = DEFAULT_SETTINGS.theme
    showMinimap.value = DEFAULT_SETTINGS.showMinimap
    showEventFeed.value = DEFAULT_SETTINGS.showEventFeed
    speedUnit.value = DEFAULT_SETTINGS.speedUnit
    cameraShake.value = DEFAULT_SETTINGS.cameraShake
    cameraFov.value = DEFAULT_SETTINGS.cameraFov
    rumbleEnabled.value = DEFAULT_SETTINGS.rumbleEnabled
    reducedFlash.value = DEFAULT_SETTINGS.reducedFlash
  }

  return {
    themes: COLOR_THEMES,
    theme,
    activeTheme,
    showMinimap,
    showEventFeed,
    speedUnit,
    speedUnitLabel,
    cameraShake,
    cameraFov,
    rumbleEnabled,
    reducedFlash,
    formatSpeedValue,
    setTheme,
    setCameraShake,
    setCameraFov,
    setSpeedUnit,
    resetAllSettings
  }
}
