import { ref, computed, watch } from 'vue'
import { useAudioSettings } from '~/composables/useAudioSettings'
import type { SoundtrackSelection } from '~/composables/useAudioSettings'

export type GameMusicMode = 'off' | 'menu' | 'lobby' | 'countdown' | 'race' | 'finish'

export type GameMusicEvent =
  | 'raceGo'
  | 'boost'
  | 'impact'
  | 'bump'
  | 'lap'
  | 'finalLap'
  | 'item'
  | 'finish'

export interface GameplayMusicTelemetry {
  speedRatio: number
  isBoosting: boolean
  isDrifting: boolean
  driftTier: number
  isFinalLap: boolean
  offroad?: boolean
}

export type SoundtrackId = Exclude<SoundtrackSelection, 'auto'>

interface ChordDef {
  root: number
  notes: number[]
}

export interface SoundtrackDefinition {
  id: SoundtrackId
  name: string
  subtitle: string
  menuBpm: number
  raceBpm: number
  leadWave: OscillatorType
  bassStyle: 'octave' | 'driving16' | 'syncopated'
  sleighBells?: boolean
  menuChords: ChordDef[]
  menuMelody: number[]
  raceChords: ChordDef[]
  raceMelody: number[]
}

function midiToHz(midi: number, transposeSemitones = 0): number {
  return 440 * Math.pow(2, (midi + transposeSemitones - 69) / 12)
}

// ---------------------------------------------------------------------------
// 5 DISTINCT ADAPTIVE ARCADE SOUNDTRACKS
// ---------------------------------------------------------------------------
export const GAME_SOUNDTRACKS: SoundtrackDefinition[] = [
  // 1. MARIUS GRAND PRIX — Heroic D Major Mario-Kart / OutRun Brass Anthem
  {
    id: 'grand-prix',
    name: 'Marius Grand Prix',
    subtitle: 'Heroic Brass Anthem',
    menuBpm: 116,
    raceBpm: 136,
    leadWave: 'sawtooth',
    bassStyle: 'octave',
    menuChords: [
      { root: 38, notes: [50, 57, 61, 66] }, // Dmaj7
      { root: 35, notes: [47, 54, 57, 62] }, // Bm7
      { root: 43, notes: [43, 50, 54, 59] }, // Gmaj7
      { root: 45, notes: [45, 52, 55, 61] } // A9
    ],
    menuMelody: [
      74, 0, 0, 78, 0, 0, 81, 0, 0, 0, 78, 0, 76, 0, 74, 0,
      71, 0, 0, 74, 0, 0, 78, 0, 0, 0, 74, 0, 73, 0, 71, 0,
      71, 0, 74, 0, 78, 0, 83, 0, 0, 0, 81, 0, 78, 0, 74, 0,
      76, 0, 0, 73, 0, 0, 76, 0, 78, 0, 81, 0, 76, 0, 0, 0
    ],
    raceChords: [
      { root: 38, notes: [50, 57, 62, 66] }, // D
      { root: 45, notes: [45, 52, 57, 61] }, // A
      { root: 47, notes: [47, 54, 59, 62] }, // Bm
      { root: 43, notes: [43, 50, 55, 59] }, // G
      { root: 43, notes: [43, 50, 55, 59] }, // G
      { root: 45, notes: [45, 52, 57, 61] }, // A
      { root: 42, notes: [42, 49, 54, 57] }, // F#m
      { root: 45, notes: [45, 52, 57, 61] } // A
    ],
    raceMelody: [
      74, 0, 0, 74, 81, 0, 0, 0, 79, 0, 78, 0, 76, 0, 74, 0,
      76, 0, 0, 73, 0, 0, 76, 0, 81, 0, 0, 0, 79, 0, 76, 0,
      83, 0, 0, 83, 81, 0, 78, 0, 74, 0, 0, 78, 81, 0, 0, 0,
      79, 0, 0, 78, 79, 0, 81, 0, 83, 0, 81, 0, 79, 0, 76, 0,
      79, 0, 0, 83, 0, 0, 86, 0, 83, 0, 81, 0, 79, 0, 78, 0,
      81, 0, 0, 85, 0, 0, 88, 0, 85, 0, 81, 0, 79, 0, 76, 0,
      78, 0, 81, 0, 85, 0, 83, 0, 81, 0, 78, 0, 74, 0, 78, 0,
      81, 0, 0, 83, 0, 0, 85, 0, 86, 0, 88, 0, 85, 0, 81, 0
    ]
  },

  // 2. CAMPUS DUISBURG TURBO — High-Energy Ruhrgebiet Speedway with Sparkling Synth Lead (F Major / Dm)
  {
    id: 'winter-drift',
    name: 'Campus Duisburg Turbo',
    subtitle: 'UDE Speedway Synth',
    menuBpm: 118,
    raceBpm: 140,
    leadWave: 'triangle',
    bassStyle: 'octave',
    sleighBells: true,
    menuChords: [
      { root: 41, notes: [53, 57, 60, 65] }, // Fmaj7
      { root: 38, notes: [50, 53, 57, 60] }, // Dm7
      { root: 46, notes: [46, 53, 57, 62] }, // Bbmaj7
      { root: 48, notes: [48, 55, 58, 64] } // C9
    ],
    menuMelody: [
      77, 0, 81, 0, 84, 0, 81, 0, 79, 0, 77, 0, 76, 0, 77, 0,
      74, 0, 77, 0, 81, 0, 79, 0, 77, 0, 74, 0, 72, 0, 0, 0,
      74, 0, 77, 0, 82, 0, 81, 0, 79, 0, 77, 0, 74, 0, 77, 0,
      79, 0, 0, 81, 0, 0, 84, 0, 79, 0, 76, 0, 72, 0, 0, 0
    ],
    raceChords: [
      { root: 38, notes: [50, 53, 57, 62] }, // Dm
      { root: 46, notes: [46, 53, 58, 62] }, // Bb
      { root: 48, notes: [48, 55, 60, 64] }, // C
      { root: 41, notes: [53, 57, 60, 65] }, // F
      { root: 43, notes: [43, 50, 55, 58] }, // Gm
      { root: 48, notes: [48, 55, 60, 64] }, // C
      { root: 41, notes: [53, 57, 60, 65] }, // F
      { root: 45, notes: [45, 52, 57, 61] } // A7 winter turnaround!
    ],
    raceMelody: [
      74, 0, 77, 0, 81, 0, 0, 79, 77, 0, 76, 0, 74, 0, 77, 0,
      82, 0, 0, 81, 79, 0, 77, 0, 74, 0, 77, 0, 82, 0, 0, 0,
      84, 0, 0, 82, 81, 0, 79, 0, 76, 0, 79, 0, 84, 0, 0, 0,
      89, 0, 0, 86, 84, 0, 81, 0, 77, 0, 81, 0, 84, 0, 0, 0,
      79, 0, 82, 0, 86, 0, 84, 0, 82, 0, 81, 0, 79, 0, 77, 0,
      79, 0, 84, 0, 88, 0, 86, 0, 84, 0, 81, 0, 79, 0, 76, 0,
      77, 0, 81, 0, 84, 0, 89, 0, 86, 0, 84, 0, 81, 0, 77, 0,
      81, 0, 0, 85, 0, 0, 88, 0, 85, 0, 81, 0, 79, 0, 76, 0
    ]
  },

  // 3. MIDNIGHT OFFICE DRIFT — Driving A Minor Synthwave / OutRun Night Run
  {
    id: 'neon-office',
    name: 'Midnight Office Drift',
    subtitle: 'OutRun Synthwave',
    menuBpm: 120,
    raceBpm: 144,
    leadWave: 'sawtooth',
    bassStyle: 'driving16',
    menuChords: [
      { root: 33, notes: [45, 52, 57, 60] }, // Am7
      { root: 41, notes: [41, 48, 53, 57] }, // Fmaj7
      { root: 36, notes: [48, 52, 55, 60] }, // Cmaj7
      { root: 43, notes: [43, 50, 55, 59] } // G
    ],
    menuMelody: [
      76, 0, 0, 72, 0, 0, 76, 0, 79, 0, 0, 76, 72, 0, 69, 0,
      72, 0, 0, 76, 0, 0, 79, 0, 77, 0, 76, 0, 72, 0, 0, 0,
      76, 0, 79, 0, 84, 0, 0, 83, 79, 0, 76, 0, 72, 0, 76, 0,
      79, 0, 0, 76, 0, 0, 74, 0, 71, 0, 74, 0, 79, 0, 0, 0
    ],
    raceChords: [
      { root: 33, notes: [45, 52, 57, 60] }, // Am
      { root: 41, notes: [41, 48, 53, 57] }, // F
      { root: 36, notes: [48, 52, 55, 60] }, // C
      { root: 43, notes: [43, 50, 55, 59] }, // G
      { root: 38, notes: [50, 53, 57, 62] }, // Dm
      { root: 41, notes: [41, 48, 53, 57] }, // F
      { root: 40, notes: [40, 47, 52, 56] }, // E7
      { root: 40, notes: [40, 47, 56, 59] } // E7 dramatic climb
    ],
    raceMelody: [
      81, 0, 0, 81, 79, 0, 76, 0, 72, 0, 76, 0, 79, 0, 76, 0,
      77, 0, 0, 77, 76, 0, 72, 0, 69, 0, 72, 0, 76, 0, 77, 0,
      79, 0, 0, 84, 0, 0, 83, 0, 79, 0, 76, 0, 72, 0, 76, 0,
      79, 0, 83, 0, 86, 0, 83, 0, 79, 0, 74, 0, 79, 0, 0, 0,
      81, 0, 0, 84, 0, 0, 86, 0, 84, 0, 81, 0, 77, 0, 74, 0,
      77, 0, 81, 0, 84, 0, 88, 0, 86, 0, 84, 0, 81, 0, 77, 0,
      83, 0, 0, 80, 0, 0, 83, 0, 88, 0, 0, 86, 83, 0, 80, 0,
      83, 0, 86, 0, 88, 0, 91, 0, 88, 0, 83, 0, 80, 0, 76, 0
    ]
  },

  // 4. HYPERSPACE RAINBOW — Euphoric C Major Cosmic Starlight Trance-Kart
  {
    id: 'rainbow-warp',
    name: 'Hyperspace Rainbow',
    subtitle: 'Cosmic Starlight',
    menuBpm: 122,
    raceBpm: 148,
    leadWave: 'square',
    bassStyle: 'octave',
    menuChords: [
      { root: 36, notes: [48, 52, 55, 59] }, // Cmaj7
      { root: 43, notes: [43, 47, 50, 55] }, // G
      { root: 33, notes: [45, 48, 52, 55] }, // Am7
      { root: 41, notes: [41, 45, 48, 52] } // Fmaj7
    ],
    menuMelody: [
      72, 0, 76, 0, 79, 0, 84, 0, 83, 0, 79, 0, 76, 0, 72, 0,
      74, 0, 79, 0, 83, 0, 86, 0, 83, 0, 79, 0, 74, 0, 0, 0,
      76, 0, 79, 0, 84, 0, 88, 0, 84, 0, 81, 0, 76, 0, 72, 0,
      77, 0, 81, 0, 84, 0, 86, 0, 84, 0, 81, 0, 79, 0, 0, 0
    ],
    raceChords: [
      { root: 36, notes: [48, 52, 55, 59] }, // Cmaj7
      { root: 43, notes: [43, 47, 50, 55] }, // G
      { root: 33, notes: [45, 48, 52, 57] }, // Am
      { root: 41, notes: [41, 45, 48, 53] }, // F
      { root: 38, notes: [50, 53, 57, 60] }, // Dm7
      { root: 43, notes: [43, 47, 50, 57] }, // G13
      { root: 40, notes: [40, 47, 52, 55] }, // Em7
      { root: 43, notes: [43, 50, 55, 59] } // G
    ],
    raceMelody: [
      84, 0, 79, 0, 76, 0, 79, 0, 84, 0, 86, 0, 88, 0, 84, 0,
      83, 0, 79, 0, 74, 0, 79, 0, 83, 0, 86, 0, 91, 0, 86, 0,
      88, 0, 84, 0, 81, 0, 84, 0, 88, 0, 86, 0, 84, 0, 81, 0,
      84, 0, 81, 0, 77, 0, 81, 0, 84, 0, 86, 0, 88, 0, 0, 0,
      86, 0, 81, 0, 77, 0, 81, 0, 86, 0, 88, 0, 89, 0, 86, 0,
      86, 0, 83, 0, 79, 0, 83, 0, 86, 0, 88, 0, 91, 0, 88, 0,
      91, 0, 88, 0, 83, 0, 88, 0, 91, 0, 88, 0, 86, 0, 83, 0,
      86, 0, 83, 0, 86, 0, 88, 0, 91, 0, 93, 0, 91, 0, 86, 0
    ]
  },

  // 5. OVERDRIVE SHOWDOWN — High-Octane E Minor Final-Cup Rival Battle!
  {
    id: 'boss-overdrive',
    name: 'Overdrive Showdown',
    subtitle: 'Rival Turbo Shred',
    menuBpm: 124,
    raceBpm: 150,
    leadWave: 'square',
    bassStyle: 'syncopated',
    menuChords: [
      { root: 40, notes: [40, 47, 52, 55] }, // Em
      { root: 36, notes: [48, 52, 55, 60] }, // C
      { root: 38, notes: [50, 54, 57, 62] }, // D
      { root: 35, notes: [47, 51, 54, 59] } // B7
    ],
    menuMelody: [
      76, 0, 0, 79, 0, 0, 83, 0, 81, 0, 79, 0, 76, 0, 74, 0,
      72, 0, 0, 76, 0, 0, 79, 0, 76, 0, 72, 0, 74, 0, 0, 0,
      74, 0, 78, 0, 81, 0, 86, 0, 83, 0, 81, 0, 78, 0, 74, 0,
      75, 0, 0, 78, 0, 0, 83, 0, 81, 0, 78, 0, 75, 0, 0, 0
    ],
    raceChords: [
      { root: 40, notes: [40, 47, 52, 55] }, // Em
      { root: 36, notes: [48, 52, 55, 60] }, // C
      { root: 38, notes: [50, 54, 57, 62] }, // D
      { root: 35, notes: [47, 51, 54, 59] }, // B7
      { root: 33, notes: [45, 48, 52, 57] }, // Am
      { root: 36, notes: [48, 52, 55, 60] }, // C
      { root: 38, notes: [50, 54, 57, 62] }, // D
      { root: 35, notes: [47, 51, 54, 63] } // B7 shred lift
    ],
    raceMelody: [
      76, 0, 76, 79, 83, 0, 0, 81, 79, 0, 78, 0, 76, 0, 74, 0,
      72, 0, 76, 0, 79, 0, 84, 0, 83, 0, 79, 0, 76, 0, 72, 0,
      74, 0, 78, 0, 81, 0, 86, 0, 83, 0, 81, 0, 78, 0, 74, 0,
      83, 0, 0, 81, 78, 0, 75, 0, 78, 0, 81, 0, 83, 0, 0, 0,
      81, 0, 0, 84, 88, 0, 86, 0, 84, 0, 81, 0, 76, 0, 81, 0,
      84, 0, 0, 88, 91, 0, 88, 0, 86, 0, 84, 0, 81, 0, 79, 0,
      86, 0, 83, 0, 81, 0, 78, 0, 81, 0, 83, 0, 86, 0, 88, 0,
      87, 0, 83, 0, 87, 0, 90, 0, 91, 0, 90, 0, 87, 0, 83, 0
    ]
  }
]

// Celebratory victory loop for Finish mode
const FINISH_CHORDS: ChordDef[] = [
  { root: 38, notes: [50, 57, 62, 66] },
  { root: 43, notes: [43, 50, 55, 59] },
  { root: 45, notes: [45, 52, 57, 61] },
  { root: 38, notes: [50, 57, 62, 66] }
]
const FINISH_MELODY: number[] = [
  74, 0, 78, 0, 81, 0, 86, 0, 0, 0, 85, 0, 81, 0, 78, 0,
  79, 0, 83, 0, 86, 0, 83, 0, 81, 0, 79, 0, 78, 0, 74, 0,
  76, 0, 81, 0, 85, 0, 88, 0, 0, 0, 85, 0, 81, 0, 76, 0,
  86, 0, 0, 81, 0, 0, 78, 0, 86, 0, 0, 0, 0, 0, 0, 0
]

// ---------------------------------------------------------------------------
// SINGLETON ADAPTIVE MUSIC ENGINE STATE
// ---------------------------------------------------------------------------
const currentMode = ref<GameMusicMode>('off')
const isMusicPlaying = ref(false)
const liveIntensity = ref(0)
const liveIsFinalLap = ref(false)
const autoTrackIndex = ref(0)

const { effectiveMusicGain, selectedSoundtrack, setSelectedSoundtrack } = useAudioSettings()

const activeTrack = computed<SoundtrackDefinition>(() => {
  if (selectedSoundtrack.value !== 'auto') {
    const found = GAME_SOUNDTRACKS.find(t => t.id === selectedSoundtrack.value)
    if (found) return found
  }
  return GAME_SOUNDTRACKS[autoTrackIndex.value % GAME_SOUNDTRACKS.length] ?? GAME_SOUNDTRACKS[0]!
})

let ctx: AudioContext | null = null
let masterGain: GainNode | null = null
let musicFilter: BiquadFilterNode | null = null
let compressor: DynamicsCompressorNode | null = null
let noiseBuf: AudioBuffer | null = null

let schedulerTimer: number | null = null
let nextNoteTime = 0
let stepIndex = 0
let currentBpm = 118
let impactDuckUntil = 0
let boostStingUntil = 0
let gestureHooksBound = false

const telemetry: GameplayMusicTelemetry = {
  speedRatio: 0,
  isBoosting: false,
  isDrifting: false,
  driftTier: 0,
  isFinalLap: false,
  offroad: false
}

function getTargetMasterGain(): number {
  return effectiveMusicGain.value * 0.42
}

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const AudioCtx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    try {
      ctx = new AudioCtx()

      musicFilter = ctx.createBiquadFilter()
      musicFilter.type = 'lowpass'
      musicFilter.frequency.value = 3400
      musicFilter.Q.value = 0.9

      compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -16
      compressor.knee.value = 18
      compressor.ratio.value = 4.5
      compressor.attack.value = 0.008
      compressor.release.value = 0.14

      masterGain = ctx.createGain()
      masterGain.gain.value = currentMode.value === 'off' ? 0 : getTargetMasterGain()

      musicFilter.connect(compressor)
      compressor.connect(masterGain)
      masterGain.connect(ctx.destination)

      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1
      }
      noiseBuf = buf
    } catch {
      return null
    }
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().then(() => {
      updatePlayingStatus()
    }).catch(() => {})
  }
  return ctx
}

function updatePlayingStatus() {
  isMusicPlaying.value = Boolean(
    ctx
    && ctx.state === 'running'
    && currentMode.value !== 'off'
    && effectiveMusicGain.value > 0.001
  )
}

function scheduleTone(
  time: number,
  f0: number,
  f1: number,
  dur: number,
  type: OscillatorType,
  vol: number,
  cutoff = 3800,
  attack = 0.012
) {
  if (!ctx || !musicFilter) return
  const osc = ctx.createOscillator()
  const filter = ctx.createBiquadFilter()
  const gain = ctx.createGain()

  osc.type = type
  osc.frequency.setValueAtTime(Math.max(24, f0), time)
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), time + dur)
  }

  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(Math.max(120, cutoff), time)

  gain.gain.setValueAtTime(0.0001, time)
  gain.gain.linearRampToValueAtTime(vol, time + Math.min(attack, dur * 0.3))
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur)

  osc.connect(filter)
  filter.connect(gain)
  gain.connect(musicFilter)

  osc.start(time)
  osc.stop(time + dur + 0.03)
}

function scheduleNoise(
  time: number,
  dur: number,
  vol: number,
  freq: number,
  filterType: BiquadFilterType = 'highpass',
  q = 1.0
) {
  if (!ctx || !musicFilter || !noiseBuf) return
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf

  const filter = ctx.createBiquadFilter()
  filter.type = filterType
  filter.frequency.setValueAtTime(freq, time)
  filter.Q.value = q

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, time)
  gain.gain.linearRampToValueAtTime(vol, time + Math.min(0.006, dur * 0.2))
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur)

  src.connect(filter)
  filter.connect(gain)
  gain.connect(musicFilter)

  src.start(time)
  src.stop(time + dur + 0.025)
}

function scheduleStep(step: number, time: number) {
  const mode = currentMode.value
  if (mode === 'off' || effectiveMusicGain.value <= 0.001) return

  const track = activeTrack.value
  const speed = Math.max(0, Math.min(1.4, telemetry.speedRatio))
  const isBoosting = telemetry.isBoosting || time < boostStingUntil
  const isFinal = mode === 'race' && telemetry.isFinalLap
  const transpose = isFinal ? 1 : 0
  const stepInBar = step % 16

  if (mode === 'menu' || mode === 'lobby') {
    const isLobby = mode === 'lobby'
    const bar = Math.floor((step % 64) / 16)
    const chord = track.menuChords[bar] ?? track.menuChords[0]!

    if (stepInBar === 0) {
      chord.notes.forEach((n, idx) => {
        scheduleTone(
          time,
          midiToHz(n),
          midiToHz(n) * 1.002,
          isLobby ? 1.55 : 1.85,
          idx === 0 ? 'sawtooth' : 'triangle',
          idx === 0 ? 0.052 : 0.04,
          isLobby ? 1900 : 1400,
          0.12
        )
      })
    }

    const bassHit = isLobby
      ? (stepInBar % 2 === 0)
      : (stepInBar === 0 || stepInBar === 3 || stepInBar === 6 || stepInBar === 8 || stepInBar === 11 || stepInBar === 14)
    if (bassHit) {
      const octave = (stepInBar === 6 || stepInBar === 14) ? 12 : 0
      scheduleTone(
        time,
        midiToHz(chord.root + octave),
        midiToHz(chord.root + octave),
        isLobby ? 0.14 : 0.2,
        'sawtooth',
        isLobby ? 0.125 : 0.11,
        isLobby ? 980 : 740,
        0.008
      )
    }

    if (stepInBar === 0 || stepInBar === 8 || (isLobby && (stepInBar === 4 || stepInBar === 12))) {
      scheduleTone(time, 118, 38, 0.13, 'sine', isLobby ? 0.24 : 0.2, 260, 0.004)
    }
    if (stepInBar === 4 || stepInBar === 12) {
      scheduleNoise(time, 0.08, isLobby ? 0.095 : 0.065, 2200, 'bandpass', 1.2)
    }
    if (stepInBar % 2 === 0) {
      const bellAccent = track.sleighBells && stepInBar % 4 === 2
      scheduleNoise(time, bellAccent ? 0.075 : 0.035, bellAccent ? 0.07 : 0.04, bellAccent ? 9400 : 7600, 'highpass', 1.2)
    }

    const melNote = track.menuMelody[step % 64] ?? 0
    if (melNote > 0) {
      const melWave: OscillatorType = track.id === 'neon-office' ? 'sawtooth' : 'triangle'
      scheduleTone(time, midiToHz(melNote), midiToHz(melNote), 0.34, melWave, 0.085, 3100, 0.008)
      scheduleTone(time, midiToHz(melNote + 12), midiToHz(melNote + 12), 0.18, 'sine', track.sleighBells ? 0.05 : 0.03, 5200, 0.006)
    }

    if (isLobby && stepInBar % 2 === 1) {
      const arpNote = chord.notes[(stepInBar >> 1) % chord.notes.length]! + 12
      scheduleTone(time, midiToHz(arpNote), midiToHz(arpNote), 0.11, 'triangle', 0.046, 2800, 0.006)
    }
    return
  }

  if (mode === 'countdown') {
    const root = track.raceChords[0]?.root ?? 38
    if (stepInBar % 4 === 0) {
      scheduleTone(time, midiToHz(root), midiToHz(root), 0.18, 'sawtooth', 0.14, 520, 0.008)
      scheduleTone(time, 108, 38, 0.12, 'sine', 0.22, 240, 0.004)
    }
    if (stepInBar % 2 === 1) {
      scheduleNoise(time, 0.03, 0.035, 6800, 'highpass', 1.2)
    }
    return
  }

  if (mode === 'finish') {
    const bar = Math.floor((step % 64) / 16)
    const chord = FINISH_CHORDS[bar] ?? FINISH_CHORDS[0]!

    if (stepInBar === 0 || stepInBar === 6) {
      chord.notes.forEach((n, idx) => {
        scheduleTone(
          time,
          midiToHz(n),
          midiToHz(n) * 1.002,
          stepInBar === 0 ? 0.65 : 0.9,
          idx < 2 ? 'sawtooth' : 'triangle',
          idx < 2 ? 0.068 : 0.052,
          2800,
          0.02
        )
      })
    }
    if (stepInBar % 4 === 0) {
      scheduleTone(time, 128, 38, 0.13, 'sine', 0.25, 280, 0.004)
      scheduleTone(time, midiToHz(chord.root), midiToHz(chord.root), 0.16, 'sawtooth', 0.13, 860, 0.006)
    }
    if (stepInBar === 4 || stepInBar === 12) {
      scheduleNoise(time, 0.09, 0.1, 2400, 'bandpass', 1.1)
    }
    if (stepInBar % 2 === 1) {
      scheduleNoise(time, 0.035, 0.055, 7800, 'highpass', 1.1)
    }
    const mel = FINISH_MELODY[step % 64] ?? 0
    if (mel > 0) {
      scheduleTone(time, midiToHz(mel), midiToHz(mel) * 1.003, 0.34, 'sawtooth', 0.095, 3600, 0.012)
      scheduleTone(time, midiToHz(mel + 12), midiToHz(mel + 12), 0.24, 'triangle', 0.045, 5200, 0.01)
    }
    return
  }

  // =========================================================================
  // RACE MODE — ADAPTIVE MULTI-TRACK ARCADE SOUNDTRACK ENGINE
  // =========================================================================
  const bar = Math.floor((step % 128) / 16)
  const chord = track.raceChords[bar] ?? track.raceChords[0]!

  // 1. Track-specific Bass Style (Octave / OutRun 16th-drive / Syncopated Rival Shred)
  let playBass = false
  let bassOct = 0
  if (track.bassStyle === 'driving16') {
    playBass = true
    bassOct = (stepInBar % 4 === 2 || stepInBar % 4 === 3) ? 12 : 0
  } else if (track.bassStyle === 'syncopated') {
    playBass = stepInBar === 0 || stepInBar === 2 || stepInBar === 3 || stepInBar === 6 || stepInBar === 8 || stepInBar === 10 || stepInBar === 12 || stepInBar === 14
    bassOct = (stepInBar === 3 || stepInBar === 10 || stepInBar === 14) ? 12 : 0
  } else {
    playBass = stepInBar % 2 === 0
    bassOct = (stepInBar % 4 === 2) ? 12 : 0
  }

  if (playBass) {
    const bassFreq = midiToHz(chord.root + bassOct, transpose)
    const bassCutoff = 620 + speed * 980 + (isBoosting ? 800 : 0)
    const bassVol = track.bassStyle === 'driving16' ? 0.115 : 0.142
    scheduleTone(time, bassFreq, bassFreq, track.bassStyle === 'driving16' ? 0.08 : 0.125, 'sawtooth', bassVol, bassCutoff, 0.005)
  }

  // 2. Kick, Snare, Hi-Hats & Optional Festive Sleigh-Bells
  const doubleKick = track.bassStyle === 'syncopated' && (stepInBar === 6 || stepInBar === 14)
  if (stepInBar % 4 === 0 || doubleKick) {
    scheduleTone(time, 144, 36, 0.115, 'sine', doubleKick ? 0.24 : 0.31, 290, 0.004)
  }
  if (stepInBar === 4 || stepInBar === 12 || (isFinal && bar === 7 && stepInBar >= 12)) {
    const snareDur = track.id === 'neon-office' ? 0.145 : 0.105
    scheduleNoise(time, snareDur, 0.145, 2500, 'bandpass', 1.05)
    scheduleTone(time, 225, 110, 0.075, 'triangle', 0.13, 1250, 0.004)
  }
  if (stepInBar % 2 === 1 || (isFinal && speed > 0.7)) {
    const hatVol = stepInBar % 2 === 1 ? 0.066 : 0.032
    scheduleNoise(time, track.sleighBells ? 0.065 : 0.032, hatVol, track.sleighBells ? 9600 : 8000, 'highpass', 1.2)
  }
  // Sparkling holiday sleigh-bell chimes on Türchen 7 Turbo!
  if (track.sleighBells && (stepInBar === 2 || stepInBar === 10)) {
    const bellNote = chord.notes[chord.notes.length - 1]! + 24
    scheduleTone(time, midiToHz(bellNote, transpose), midiToHz(bellNote, transpose), 0.16, 'sine', 0.055, 7600, 0.004)
  }

  // 3. Power Chord Brass/Synth Stabs
  if (stepInBar === 0 || (isBoosting && (stepInBar === 6 || stepInBar === 10))) {
    const stabVol = isBoosting ? 0.076 : 0.054
    const stabCut = 2000 + speed * 1600 + (isBoosting ? 1800 : 0)
    chord.notes.forEach((n, idx) => {
      scheduleTone(
        time,
        midiToHz(n, transpose),
        midiToHz(n, transpose) * 1.003,
        stepInBar === 0 ? 0.44 : 0.18,
        idx < 2 ? 'sawtooth' : 'triangle',
        stabVol,
        stabCut,
        0.014
      )
    })
  }

  // 4. Track Hero Lead Melody
  const mel = track.raceMelody[step % 128] ?? 0
  if (mel > 0) {
    const leadFreq = midiToHz(mel, transpose)
    const leadBaseVol = track.leadWave === 'square' ? 0.065 : 0.08
    const leadVol = leadBaseVol + Math.min(1, speed) * 0.036 + (isBoosting ? 0.024 : 0)
    const leadCutoff = 2200 + speed * 2100 + (isBoosting ? 1800 : 0)
    scheduleTone(time, leadFreq, leadFreq * 1.003, 0.24, track.leadWave, leadVol, leadCutoff, 0.01)
    if (speed > 0.65 || isBoosting || isFinal || track.sleighBells) {
      scheduleTone(
        time,
        leadFreq * 2,
        leadFreq * 2,
        0.18,
        track.sleighBells ? 'sine' : 'triangle',
        isBoosting ? 0.056 : 0.032,
        5800,
        0.008
      )
    }
  }

  // 5. High-Speed 16th-Note Hyper Arpeggio Stem
  if (speed > 0.4 || isBoosting || isFinal) {
    const arpIntensity = isBoosting ? 1.0 : Math.min(1, (speed - 0.35) / 0.75)
    const arpNote = chord.notes[step % chord.notes.length]! + (isBoosting ? 24 : 12)
    scheduleTone(
      time,
      midiToHz(arpNote, transpose),
      midiToHz(arpNote, transpose),
      0.085,
      track.id === 'rainbow-warp' ? 'square' : 'triangle',
      (track.id === 'rainbow-warp' ? 0.014 : 0.02) + arpIntensity * 0.044,
      3600 + arpIntensity * 2600,
      0.005
    )
  }

  // 6. Drift Harmonic Tension Shimmer
  if (telemetry.isDrifting && telemetry.driftTier >= 1 && stepInBar % 2 === 1) {
    const tierOffset = telemetry.driftTier >= 3 ? 24 : telemetry.driftTier === 2 ? 19 : 12
    const driftNote = chord.notes[chord.notes.length - 1]! + tierOffset
    scheduleTone(
      time,
      midiToHz(driftNote, transpose),
      midiToHz(driftNote, transpose) * 1.01,
      0.09,
      'sine',
      0.035 + telemetry.driftTier * 0.014,
      5400,
      0.006
    )
  }
}

function computeTargetBpm(): number {
  const mode = currentMode.value
  const track = activeTrack.value
  if (mode === 'menu') return track.menuBpm
  if (mode === 'lobby') return track.menuBpm + 10
  if (mode === 'countdown') return track.raceBpm - 4
  if (mode === 'finish') return 126
  if (mode === 'race') {
    const speed = Math.max(0, Math.min(1.4, telemetry.speedRatio))
    const finalBoost = telemetry.isFinalLap ? 11 : 0
    const turboBoost = telemetry.isBoosting ? 6 : 0
    return track.raceBpm + speed * 13 + finalBoost + turboBoost
  }
  return track.menuBpm
}

function updateMasterBusModulation() {
  if (!ctx || !musicFilter || !masterGain) return
  const now = ctx.currentTime
  const mode = currentMode.value

  const targetGain = mode === 'off' ? 0 : getTargetMasterGain()
  masterGain.gain.setTargetAtTime(targetGain, now, 0.06)

  let targetCutoff = 3800
  if (now < impactDuckUntil) {
    targetCutoff = 440
  } else if (mode === 'menu') {
    targetCutoff = 2900
  } else if (mode === 'lobby') {
    targetCutoff = 3600
  } else if (mode === 'countdown') {
    targetCutoff = 1400
  } else if (mode === 'finish') {
    targetCutoff = 5200
  } else if (mode === 'race') {
    const speed = Math.max(0, Math.min(1.4, telemetry.speedRatio))
    const boostOpen = (telemetry.isBoosting || now < boostStingUntil) ? 4800 : 0
    targetCutoff = 1750 + speed * 4200 + boostOpen
    if (telemetry.offroad) {
      targetCutoff *= 0.56
    }
  }
  musicFilter.frequency.setTargetAtTime(Math.min(14000, Math.max(320, targetCutoff)), now, 0.05)

  if (mode === 'off' || targetGain <= 0.001) {
    liveIntensity.value = 0
  } else if (mode === 'race') {
    liveIntensity.value = Math.min(1, 0.45 + telemetry.speedRatio * 0.4 + (telemetry.isBoosting ? 0.25 : 0))
  } else if (mode === 'lobby') {
    liveIntensity.value = 0.55
  } else {
    liveIntensity.value = 0.38
  }
  liveIsFinalLap.value = mode === 'race' && telemetry.isFinalLap
  updatePlayingStatus()
}

function schedulerTick() {
  if (!ctx || currentMode.value === 'off') return
  updateMasterBusModulation()
  if (ctx.state !== 'running') return

  const targetBpm = computeTargetBpm()
  currentBpm += (targetBpm - currentBpm) * 0.18

  const lookaheadSec = 0.12
  if (nextNoteTime < ctx.currentTime - 0.15) {
    nextNoteTime = ctx.currentTime + 0.02
  }

  while (nextNoteTime < ctx.currentTime + lookaheadSec) {
    scheduleStep(stepIndex, nextNoteTime)
    const secPer16th = 60 / currentBpm / 4
    nextNoteTime += secPer16th
    stepIndex = (stepIndex + 1) % 128
  }
}

function ensureSchedulerRunning() {
  if (typeof window === 'undefined') return
  if (schedulerTimer === null) {
    schedulerTimer = window.setInterval(schedulerTick, 25)
  }
}

function bindGestureUnlockOnce() {
  if (gestureHooksBound || typeof window === 'undefined') return
  gestureHooksBound = true
  const onGesture = () => {
    if (currentMode.value !== 'off' && effectiveMusicGain.value > 0.001) {
      ensureAudioContext()
      ensureSchedulerRunning()
    }
  }
  window.addEventListener('pointerdown', onGesture, { passive: true })
  window.addEventListener('keydown', onGesture, { passive: true })
}

watch(effectiveMusicGain, (gain) => {
  if (gain > 0.001 && currentMode.value !== 'off') {
    ensureAudioContext()
    ensureSchedulerRunning()
  }
  updateMasterBusModulation()
})

watch(activeTrack, () => {
  // Snap cleanly to the next phrase boundary when switching tracks live
  stepIndex = stepIndex % 16
  currentBpm = computeTargetBpm()
})

export function useGameMusic() {
  bindGestureUnlockOnce()

  const setMode = (mode: GameMusicMode) => {
    if (currentMode.value === mode) return
    const prev = currentMode.value
    currentMode.value = mode

    if (mode === 'off') {
      updateMasterBusModulation()
      return
    }

    // In Auto mode, rotate to a fresh soundtrack each time a new race launches!
    if (selectedSoundtrack.value === 'auto' && mode === 'countdown' && prev !== 'countdown') {
      autoTrackIndex.value = (autoTrackIndex.value + 1) % GAME_SOUNDTRACKS.length
    }

    if (mode === 'race' || mode === 'finish' || mode === 'countdown' || prev === 'off') {
      if (mode !== 'race') {
        telemetry.speedRatio = 0
        telemetry.isBoosting = false
        telemetry.isDrifting = false
        telemetry.driftTier = 0
        telemetry.isFinalLap = false
        telemetry.offroad = false
      }
      stepIndex = 0
      currentBpm = computeTargetBpm()
      if (ctx) {
        nextNoteTime = ctx.currentTime + 0.02
      }
    }

    if (effectiveMusicGain.value > 0.001) {
      ensureAudioContext()
      ensureSchedulerRunning()
    }
    updateMasterBusModulation()
  }

  const nextTrack = () => {
    const curIdx = GAME_SOUNDTRACKS.findIndex(t => t.id === activeTrack.value.id)
    const next = GAME_SOUNDTRACKS[(curIdx + 1) % GAME_SOUNDTRACKS.length]!
    setSelectedSoundtrack(next.id)
  }

  const prevTrack = () => {
    const curIdx = GAME_SOUNDTRACKS.findIndex(t => t.id === activeTrack.value.id)
    const prev = GAME_SOUNDTRACKS[(curIdx - 1 + GAME_SOUNDTRACKS.length) % GAME_SOUNDTRACKS.length]!
    setSelectedSoundtrack(prev.id)
  }

  const updateGameplayState = (next: GameplayMusicTelemetry) => {
    telemetry.speedRatio = next.speedRatio
    telemetry.isBoosting = next.isBoosting
    telemetry.isDrifting = next.isDrifting
    telemetry.driftTier = next.driftTier
    telemetry.isFinalLap = next.isFinalLap
    telemetry.offroad = Boolean(next.offroad)
  }

  const triggerEvent = (ev: GameMusicEvent) => {
    if (effectiveMusicGain.value <= 0.001 || currentMode.value === 'off') return
    const audio = ensureAudioContext()
    if (!audio || audio.state !== 'running') return
    const now = audio.currentTime
    const transpose = telemetry.isFinalLap ? 1 : 0

    if (ev === 'raceGo') {
      stepIndex = 0
      nextNoteTime = now + 0.015
      scheduleNoise(now, 0.6, 0.22, 4200, 'bandpass', 0.9)
      const rootNotes = activeTrack.value.raceChords[0]?.notes ?? [62, 66, 69, 74]
      rootNotes.forEach((n) => {
        scheduleTone(now, midiToHz(n + 12), midiToHz(n + 12) * 1.004, 0.55, 'sawtooth', 0.1, 4600, 0.01)
      })
    } else if (ev === 'boost') {
      boostStingUntil = now + 0.75
      scheduleNoise(now, 0.24, 0.12, 3400, 'bandpass', 1.4)
      ;[74, 78, 81].forEach((n, i) => {
        scheduleTone(now + i * 0.03, midiToHz(n, transpose), midiToHz(n + 2, transpose), 0.22, 'triangle', 0.085, 5600, 0.008)
      })
    } else if (ev === 'impact' || ev === 'bump') {
      impactDuckUntil = now + (ev === 'impact' ? 0.28 : 0.16)
      updateMasterBusModulation()
    } else if (ev === 'item') {
      ;[74, 81, 86].forEach((n, i) => {
        scheduleTone(now + i * 0.035, midiToHz(n, transpose), midiToHz(n, transpose), 0.16, 'sine', 0.075, 6000, 0.006)
      })
    } else if (ev === 'lap') {
      ;[69, 74, 78, 81].forEach((n, i) => {
        scheduleTone(now + i * 0.06, midiToHz(n, transpose), midiToHz(n, transpose), 0.24, 'sawtooth', 0.095, 4200, 0.01)
      })
    } else if (ev === 'finalLap') {
      telemetry.isFinalLap = true
      scheduleNoise(now, 0.45, 0.18, 3800, 'bandpass', 1.0)
      ;[74, 77, 81, 87].forEach((n, i) => {
        scheduleTone(now + i * 0.07, midiToHz(n), midiToHz(n) * 1.004, 0.34, 'sawtooth', 0.12, 5200, 0.008)
      })
    } else if (ev === 'finish') {
      scheduleNoise(now, 0.65, 0.2, 4600, 'bandpass', 0.9)
      ;[62, 69, 74, 78, 81, 86].forEach((n, i) => {
        scheduleTone(now + i * 0.04, midiToHz(n), midiToHz(n), 0.85, 'triangle', 0.095, 5800, 0.012)
      })
    }
  }

  const stop = () => {
    setMode('off')
  }

  return {
    soundtracks: GAME_SOUNDTRACKS,
    activeTrack,
    selectedSoundtrack,
    currentMode,
    isMusicPlaying,
    liveIntensity,
    liveIsFinalLap,
    setMode,
    selectTrack: setSelectedSoundtrack,
    nextTrack,
    prevTrack,
    updateGameplayState,
    triggerEvent,
    stop
  }
}
