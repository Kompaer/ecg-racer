import { computed, watch, onUnmounted } from 'vue'
import { useAudioSettings } from '~/composables/useAudioSettings'

export function useRaceAudio() {
  const { effectiveSfxGain, toggleSfx } = useAudioSettings()
  const isMuted = computed(() => effectiveSfxGain.value <= 0.001)

  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let engineOsc1: OscillatorNode | null = null
  let engineOsc2: OscillatorNode | null = null
  let engineFilter: BiquadFilterNode | null = null
  let engineGain: GainNode | null = null
  let driftNoiseSource: AudioBufferSourceNode | null = null
  let driftFilter: BiquadFilterNode | null = null
  let driftGain: GainNode | null = null
  let noiseBuffer: AudioBuffer | null = null
  let lastImpactAtMs = 0
  let lastBumpAtMs = 0

  const ensureContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null
    if (!ctx) {
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      try {
        ctx = new AudioCtx()
        masterGain = ctx.createGain()
        masterGain.gain.value = effectiveSfxGain.value * 0.9
        masterGain.connect(ctx.destination)

        // Pre-build 1.5s white noise buffer for tire drift hiss & impact crunch
        const sampleRate = ctx.sampleRate
        const buf = ctx.createBuffer(1, Math.floor(sampleRate * 1.5), sampleRate)
        const data = buf.getChannelData(0)
        for (let i = 0; i < data.length; i++) {
          data[i] = Math.random() * 2 - 1
        }
        noiseBuffer = buf

        // Continuous kart engine synth (warm filtered triangle + detuned sawtooth)
        engineOsc1 = ctx.createOscillator()
        engineOsc2 = ctx.createOscillator()
        engineFilter = ctx.createBiquadFilter()
        engineGain = ctx.createGain()

        engineOsc1.type = 'sawtooth'
        engineOsc2.type = 'triangle'
        engineOsc1.frequency.value = 56
        engineOsc2.frequency.value = 112

        engineFilter.type = 'lowpass'
        engineFilter.frequency.value = 220
        engineFilter.Q.value = 1.6

        engineGain.gain.value = 0

        engineOsc1.connect(engineFilter)
        engineOsc2.connect(engineFilter)
        engineFilter.connect(engineGain)
        engineGain.connect(masterGain)

        engineOsc1.start()
        engineOsc2.start()

        // Continuous drift tire hiss (muted unless drifting)
        driftNoiseSource = ctx.createBufferSource()
        driftNoiseSource.buffer = noiseBuffer
        driftNoiseSource.loop = true

        driftFilter = ctx.createBiquadFilter()
        driftFilter.type = 'bandpass'
        driftFilter.frequency.value = 1150
        driftFilter.Q.value = 2.4

        driftGain = ctx.createGain()
        driftGain.gain.value = 0

        driftNoiseSource.connect(driftFilter)
        driftFilter.connect(driftGain)
        driftGain.connect(masterGain)
        driftNoiseSource.start()
      } catch {
        return null
      }
    }

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    return ctx
  }

  const toggleMute = () => {
    toggleSfx()
  }

  watch(effectiveSfxGain, (gain) => {
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(gain * 0.9, ctx.currentTime, 0.03)
    }
  })

  /** Updates continuous engine hum and drift tire screech smoothly every frame. */
  const updateContinuous = (
    speedRatio: number,
    isBoosting: boolean,
    isDrifting: boolean,
    driftTier: number,
    active: boolean
  ) => {
    if (isMuted.value || !active) {
      if (ctx && engineGain && driftGain) {
        engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08)
        driftGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05)
      }
      return
    }

    // Only spin up Web Audio once the kart actually moves or boosts (post user gesture)
    if (!ctx && speedRatio < 0.04 && !isBoosting) return
    const audio = ensureContext()
    if (!audio || !engineOsc1 || !engineOsc2 || !engineFilter || !engineGain || !driftGain || !driftFilter) return

    const now = audio.currentTime
    const clampedSpeed = Math.max(0, Math.min(1.6, speedRatio))
    const baseFreq = 54 + clampedSpeed * 112 + (isBoosting ? 42 : 0)
    engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.045)
    engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.045)
    engineFilter.frequency.setTargetAtTime(
      240 + clampedSpeed * 680 + (isBoosting ? 520 : 0),
      now,
      0.05
    )
    const targetEngineVol = 0.035 + Math.min(1, clampedSpeed) * 0.065 + (isBoosting ? 0.03 : 0)
    engineGain.gain.setTargetAtTime(targetEngineVol, now, 0.06)

    const targetDriftVol = isDrifting && clampedSpeed > 0.25 ? 0.065 + driftTier * 0.015 : 0
    driftGain.gain.setTargetAtTime(targetDriftVol, now, 0.04)
    if (isDrifting) {
      driftFilter.frequency.setTargetAtTime(1050 + driftTier * 220 + clampedSpeed * 240, now, 0.05)
    }
  }

  const playTone = (
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0
  ) => {
    if (isMuted.value) return
    const audio = ensureContext()
    if (!audio || !masterGain) return

    const t0 = audio.currentTime + delaySec
    const osc = audio.createOscillator()
    const gain = audio.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freqStart, t0)
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + durationSec)
    }

    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.linearRampToValueAtTime(volume, t0 + Math.min(0.015, durationSec * 0.2))
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec)

    osc.connect(gain)
    gain.connect(masterGain)

    osc.start(t0)
    osc.stop(t0 + durationSec + 0.02)
  }

  const playHop = () => {
    playTone(180, 360, 0.085, 'triangle', 0.14)
  }

  const playDriftTierUp = (tier: 1 | 2 | 3) => {
    const freqs = tier === 1 ? [523, 659] : tier === 2 ? [659, 880] : [784, 1046, 1318]
    freqs.forEach((f, i) => {
      playTone(f, f * 1.03, 0.11, 'triangle', 0.13, i * 0.045)
    })
  }

  const playBoost = (strength = 1) => {
    if (isMuted.value) return
    const audio = ensureContext()
    if (!audio || !masterGain) return

    const s = Math.max(0.6, Math.min(1.5, strength))
    // Punchy low whoosh + rising turbo synth
    playTone(130, 320 * s, 0.28, 'sawtooth', 0.14 * s)
    playTone(260, 620 * s, 0.24, 'triangle', 0.12 * s, 0.03)

    if (noiseBuffer) {
      const now = audio.currentTime
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const filter = audio.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(600, now)
      filter.frequency.exponentialRampToValueAtTime(2400, now + 0.28)
      filter.Q.value = 1.4
      const gain = audio.createGain()
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.linearRampToValueAtTime(0.14 * s, now + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34)
      src.connect(filter)
      filter.connect(gain)
      gain.connect(masterGain)
      src.start(now)
      src.stop(now + 0.36)
    }
  }

  const playImpact = (intensity = 0.6) => {
    if (isMuted.value) return
    const nowMs = performance.now()
    if (nowMs - lastImpactAtMs < 340) return
    lastImpactAtMs = nowMs

    const audio = ensureContext()
    if (!audio || !masterGain) return

    const k = Math.max(0.25, Math.min(1, intensity))
    playTone(135, 42, 0.16, 'triangle', 0.26 * k)

    if (noiseBuffer) {
      const now = audio.currentTime
      const src = audio.createBufferSource()
      src.buffer = noiseBuffer
      const filter = audio.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 750
      const gain = audio.createGain()
      gain.gain.setValueAtTime(0.18 * k, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
      src.connect(filter)
      filter.connect(gain)
      gain.connect(masterGain)
      src.start(now)
      src.stop(now + 0.15)
    }
  }

  const playPlayerBump = (intensity = 0.65) => {
    if (isMuted.value) return
    const nowMs = performance.now()
    if (nowMs - lastBumpAtMs < 260) return
    lastBumpAtMs = nowMs

    const k = Math.max(0.3, Math.min(1, intensity))
    // Bouncy kart-on-kart bump tone
    playTone(190, 95, 0.12, 'triangle', 0.24 * k, 0)
    playTone(320, 150, 0.09, 'sine', 0.14 * k, 0.015)
  }

  const playItemPickup = () => {
    playTone(587, 587, 0.08, 'sine', 0.14, 0)
    playTone(880, 920, 0.14, 'triangle', 0.15, 0.065)
  }

  const playCountdown = (isGo: boolean) => {
    if (isGo) {
      playTone(880, 900, 0.32, 'triangle', 0.2, 0)
      playTone(1108, 1120, 0.32, 'sine', 0.15, 0.01)
    } else {
      playTone(440, 440, 0.14, 'triangle', 0.16, 0)
    }
  }

  const playLap = (isFinal: boolean) => {
    const notes = isFinal ? [523, 659, 784, 1046] : [523, 659, 784]
    notes.forEach((n, idx) => {
      playTone(n, n, 0.14, 'triangle', 0.14, idx * 0.075)
    })
  }

  const playFinish = () => {
    const notes = [523, 659, 784, 1046, 1318]
    notes.forEach((n, idx) => {
      playTone(n, n, 0.22, 'triangle', 0.16, idx * 0.08)
    })
  }

  // Tactile arcade menu SFX (console cursor tick, confirm pop, tab swoosh, back)
  const playUiMove = () => {
    playTone(520, 620, 0.042, 'triangle', 0.065)
  }

  const playUiSelect = () => {
    playTone(460, 740, 0.075, 'triangle', 0.11, 0)
    playTone(740, 980, 0.09, 'sine', 0.09, 0.035)
  }

  const playUiTab = () => {
    playTone(340, 560, 0.08, 'triangle', 0.085)
  }

  const playUiBack = () => {
    playTone(420, 260, 0.075, 'triangle', 0.085)
  }

  /** Ceremonial podium reveal slam & brass fanfare (3rd -> 2nd -> 1st Champion!). */
  const playPodiumStep = (rank: 1 | 2 | 3) => {
    if (isMuted.value) return
    if (rank === 3) {
      playTone(130, 58, 0.16, 'sine', 0.24, 0)
      ;[392, 493.88, 587.33].forEach((f, i) => {
        playTone(f, f * 1.005, 0.22, 'triangle', 0.12, 0.04 + i * 0.05)
      })
      return
    }
    if (rank === 2) {
      playTone(145, 55, 0.2, 'sine', 0.28, 0)
      ;[440, 554.37, 659.25, 880].forEach((f, i) => {
        playTone(f, f * 1.005, 0.26, 'triangle', 0.13, 0.04 + i * 0.045)
      })
      return
    }
    // 1ST PLACE CHAMPION DETONATION!
    playTone(135, 36, 0.45, 'sine', 0.36, 0)
    playTone(293.66, 293.66, 0.85, 'sawtooth', 0.11, 0.02)
    ;[587.33, 739.99, 880, 1174.66, 1479.98, 1760].forEach((f, i) => {
      playTone(f, f * 1.004, 0.72, i < 3 ? 'sawtooth' : 'triangle', i < 3 ? 0.11 : 0.12, 0.04 + i * 0.045)
    })
  }

  /** Crisp celebratory firework / confetti cannon pop. */
  const playFireworkPop = () => {
    if (isMuted.value) return
    const audio = ensureContext()
    if (!audio || !masterGain || !noiseBuffer) return
    const now = audio.currentTime
    playTone(220, 75, 0.09, 'sine', 0.14, 0)
    const src = audio.createBufferSource()
    src.buffer = noiseBuffer
    const filter = audio.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(1900 + Math.random() * 1400, now)
    filter.Q.value = 1.4
    const gain = audio.createGain()
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(masterGain)
    src.start(now)
    src.stop(now + 0.26)
  }

  /** Paper slap & buzzer SFX for Klausuren-Stapel hit. */
  const playKlausurSlap = () => {
    if (isMuted.value) return
    const audio = ensureContext()
    if (!audio || !masterGain) return
    playTone(210, 118, 0.24, 'sawtooth', 0.14, 0)
    playTone(155, 92, 0.28, 'sawtooth', 0.12, 0.12)
    if (noiseBuffer) {
      for (let i = 0; i < 3; i++) {
        const t = audio.currentTime + i * 0.085
        const src = audio.createBufferSource()
        src.buffer = noiseBuffer
        const filter = audio.createBiquadFilter()
        filter.type = 'bandpass'
        filter.frequency.value = 1400 + i * 320
        filter.Q.value = 1.6
        const gain = audio.createGain()
        gain.gain.setValueAtTime(0.001, t)
        gain.gain.linearRampToValueAtTime(0.18, t + 0.008)
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085)
        src.connect(filter)
        filter.connect(gain)
        gain.connect(masterGain)
        src.start(t)
        src.stop(t + 0.1)
      }
    }
  }

  /** Mechanical projector switch click + bright halogen warm-up flash hum. */
  const playProjectorFlash = () => {
    if (isMuted.value) return
    // Loud rocker switch click
    playTone(920, 260, 0.04, 'square', 0.18, 0)
    // Bright blinding shimmer chord + 50Hz halogen transformer hum
    playTone(100, 102, 0.9, 'sawtooth', 0.07, 0.03)
    playTone(880, 1760, 0.42, 'sine', 0.15, 0.04)
    playTone(1318, 2093, 0.52, 'triangle', 0.12, 0.06)
  }

  /** Spinning Drehstuhl-Rammbock shield activation & massive bash SFX. */
  const playRammbockActivate = () => {
    if (isMuted.value) return
    playTone(220, 440, 0.16, 'sawtooth', 0.13, 0)
    playTone(330, 660, 0.2, 'triangle', 0.14, 0.07)
    playTone(440, 880, 0.24, 'sine', 0.12, 0.14)
  }

  const playRammbockSmash = () => {
    if (isMuted.value) return
    playTone(165, 38, 0.28, 'sawtooth', 0.28, 0)
    playTone(540, 140, 0.18, 'square', 0.15, 0.02)
  }

  /** Sci-fi VR Teleportation beam charge + spatial swap whoosh. */
  const playVrTeleport = () => {
    if (isMuted.value) return
    const audio = ensureContext()
    if (!audio || !masterGain) return
    playTone(320, 1480, 0.26, 'sine', 0.16, 0)
    playTone(640, 2100, 0.24, 'triangle', 0.12, 0.04)
    playTone(1600, 420, 0.28, 'sine', 0.16, 0.24)
    playTone(110, 520, 0.2, 'triangle', 0.14, 0.24)
  }

  /** Fizzy bottle clink when dropping a Fanta-Flasche on the track. */
  const playFantaDrop = () => {
    if (isMuted.value) return
    playTone(540, 340, 0.09, 'triangle', 0.14, 0)
    playTone(760, 520, 0.08, 'sine', 0.1, 0.05)
  }

  /** Classic kart cartoon slip + fizzy spin-out when hitting a Fanta-Flasche. */
  const playFantaSlip = () => {
    if (isMuted.value) return
    playTone(920, 280, 0.18, 'sine', 0.17, 0)
    playTone(680, 190, 0.22, 'triangle', 0.15, 0.11)
    playTone(480, 150, 0.24, 'sine', 0.14, 0.24)
  }

  /** Stadium DJ airhorn blast for live spectator cheering! */
  const playAirhorn = () => {
    if (isMuted.value) return
    const freqs = [466.16, 587.33, 698.46, 932.33]
    for (const f of freqs) {
      playTone(f * 0.96, f, 0.14, 'sawtooth', 0.08, 0)
      playTone(f * 0.97, f, 0.14, 'sawtooth', 0.08, 0.16)
      playTone(f * 0.98, f * 1.01, 0.42, 'sawtooth', 0.09, 0.32)
    }
  }

  const dispose = () => {
    try {
      engineOsc1?.stop()
      engineOsc2?.stop()
      driftNoiseSource?.stop()
      void ctx?.close()
    } catch {
      // Already closed
    }
    ctx = null
    masterGain = null
    engineOsc1 = null
    engineOsc2 = null
    engineFilter = null
    engineGain = null
    driftNoiseSource = null
    driftFilter = null
    driftGain = null
  }

  onUnmounted(() => {
    dispose()
  })

  return {
    isMuted,
    toggleMute,
    updateContinuous,
    playHop,
    playDriftTierUp,
    playBoost,
    playImpact,
    playPlayerBump,
    playItemPickup,
    playCountdown,
    playLap,
    playFinish,
    playUiMove,
    playUiSelect,
    playUiTab,
    playUiBack,
    playPodiumStep,
    playFireworkPop,
    playKlausurSlap,
    playProjectorFlash,
    playRammbockActivate,
    playRammbockSmash,
    playVrTeleport,
    playFantaDrop,
    playFantaSlip,
    playAirhorn
  }
}
