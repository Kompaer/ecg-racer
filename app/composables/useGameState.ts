import { ref, computed, reactive } from 'vue'
import {
  CHARACTERS,
  TRACKS,
  type CharacterConfig,
  type TrackConfig,
  type ItemType
} from '~/utils/gameData'

export type GameScreen = 'character-select' | 'track-select' | 'race' | 'results'
export type RacePhase = 'countdown' | 'racing' | 'finished'
export type BotDifficulty = '100cc' | '150cc' | '200cc'
export type KartBodyStyle = 'racer' | 'truck'

export interface RacerState {
  id: string
  character: CharacterConfig
  bodyStyle: KartBodyStyle
  isPlayer: boolean
  position: [number, number, number]
  velocity: [number, number, number]
  yaw: number
  visualYawOffset: number
  visualPitch: number
  visualRoll: number
  hopOffsetY: number
  speed: number
  lap: number
  lastCheckPointZone: number // 0 = start, 1 = 25%, 2 = 50%, 3 = 75%
  trackT: number
  totalProgress: number
  rank: number
  coins: number
  currentItem: ItemType | null
  itemRouletteTimer: number
  driftDirection: -1 | 0 | 1
  driftCharge: number
  driftLevel: 0 | 1 | 2 | 3
  boostTimer: number
  boostMultiplier: number
  starTimer: number
  shrinkTimer: number
  spinOutTimer: number
  offRoad: boolean
  wrongWay: boolean
  finished: boolean
  finishTimeMs: number | null
}

export interface TrackHazardOrProjectile {
  id: string
  type: 'green_shell' | 'red_shell' | 'banana'
  ownerId: string
  position: [number, number, number]
  velocity: [number, number, number]
  yaw: number
  trackT: number
  targetRacerId?: string
  ttl: number
  active: boolean
}

export interface RaceFeedMessage {
  id: string
  text: string
  color: string
  timestamp: number
}

const currentScreen = ref<GameScreen>('character-select')
const selectedCharacterId = ref<string>(CHARACTERS[0]!.id)
const selectedBodyStyle = ref<KartBodyStyle>('racer')
const selectedTrackId = ref<string>(TRACKS[0]!.id)
const botDifficulty = ref<BotDifficulty>('150cc')

const racePhase = ref<RacePhase>('countdown')
const countdownStage = ref<3 | 2 | 1 | 0 | -1>(3)
const raceElapsedMs = ref<number>(0)
const isPaused = ref<boolean>(false)
const showPhysicsDebug = ref<boolean>(false)
const cameraDistanceMode = ref<'normal' | 'close' | 'far'>('normal')
const lookBackActive = ref<boolean>(false)

const racers = ref<RacerState[]>([])
const hazards = ref<TrackHazardOrProjectile[]>([])
const feedMessages = ref<RaceFeedMessage[]>([])
const lightningFlashTimer = ref<number>(0)

// Keyboard / touch input state for the player
const playerInput = reactive({
  forward: false,
  backward: false,
  left: false,
  right: false,
  drift: false,
  useItem: false,
  resetKart: false
})

export function useGameState() {
  const selectedCharacter = computed<CharacterConfig>(() => {
    return CHARACTERS.find(c => c.id === selectedCharacterId.value) ?? CHARACTERS[0]!
  })

  const selectedTrack = computed<TrackConfig>(() => {
    return TRACKS.find(t => t.id === selectedTrackId.value) ?? TRACKS[0]!
  })

  const playerRacer = computed<RacerState | undefined>(() => {
    return racers.value.find(r => r.isPlayer)
  })

  const sortedRacers = computed<RacerState[]>(() => {
    return [...racers.value].sort((a, b) => a.rank - b.rank)
  })

  function pushFeed(text: string, color = '#38bdf8') {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    feedMessages.value.unshift({
      id,
      text,
      color,
      timestamp: Date.now()
    })
    if (feedMessages.value.length > 4) {
      feedMessages.value.pop()
    }
  }

  function initRacersForTrack(spawnSlots: { position: [number, number, number]; yaw: number; t: number }[]) {
    const playerChar = selectedCharacter.value
    const botChars = CHARACTERS.filter(c => c.id !== playerChar.id)

    const allDrivers: { char: CharacterConfig; isPlayer: boolean; style: KartBodyStyle }[] = [
      ...botChars.map((c, idx) => ({
        char: c,
        isPlayer: false,
        style: (idx % 2 === 1 ? 'truck' : 'racer') as KartBodyStyle
      })),
      {
        char: playerChar,
        isPlayer: true,
        style: selectedBodyStyle.value
      }
    ]

    racers.value = allDrivers.map((d, idx) => {
      const slot = spawnSlots[idx] ?? { position: [0, 2, 0] as [number, number, number], yaw: 0, t: 0.97 }
      return {
        id: d.isPlayer ? 'player' : `bot-${d.char.id}`,
        character: d.char,
        bodyStyle: d.style,
        isPlayer: d.isPlayer,
        position: [...slot.position] as [number, number, number],
        velocity: [0, 0, 0],
        yaw: slot.yaw,
        visualYawOffset: 0,
        visualPitch: 0,
        visualRoll: 0,
        hopOffsetY: 0,
        speed: 0,
        lap: 1,
        lastCheckPointZone: 0,
        trackT: slot.t,
        totalProgress: slot.t - 1, // starts slightly behind start line (t ~ 0.97)
        rank: idx + 1,
        coins: 0,
        currentItem: null,
        itemRouletteTimer: 0,
        driftDirection: 0,
        driftCharge: 0,
        driftLevel: 0,
        boostTimer: 0,
        boostMultiplier: 1,
        starTimer: 0,
        shrinkTimer: 0,
        spinOutTimer: 0,
        offRoad: false,
        wrongWay: false,
        finished: false,
        finishTimeMs: null
      }
    })

    hazards.value = []
    feedMessages.value = []
    raceElapsedMs.value = 0
    isPaused.value = false
    lightningFlashTimer.value = 0
  }

  function cycleCameraMode() {
    if (cameraDistanceMode.value === 'normal') cameraDistanceMode.value = 'close'
    else if (cameraDistanceMode.value === 'close') cameraDistanceMode.value = 'far'
    else cameraDistanceMode.value = 'normal'
  }

  return {
    currentScreen,
    selectedCharacterId,
    selectedBodyStyle,
    selectedTrackId,
    botDifficulty,
    selectedCharacter,
    selectedTrack,
    racePhase,
    countdownStage,
    raceElapsedMs,
    isPaused,
    showPhysicsDebug,
    cameraDistanceMode,
    lookBackActive,
    racers,
    playerRacer,
    sortedRacers,
    hazards,
    feedMessages,
    lightningFlashTimer,
    playerInput,
    pushFeed,
    initRacersForTrack,
    cycleCameraMode
  }
}
