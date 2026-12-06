import { ref, onUnmounted } from 'vue'

/**
 * Procedural cinematic Web Audio synthesizer for the Advent Calendar Türchen 7
 * & Armored Vault sequence. Zero external audio assets required.
 */
export function useVaultAudio() {
  const isMuted = ref(false)
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null

  const ensureCtx = (): AudioContext | null => {
    if (typeof window === 'undefined' || isMuted.value) return null
    if (!ctx) {
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      try {
        ctx = new AudioCtx()
        master = ctx.createGain()
        master.gain.value = 0.72
        master.connect(ctx.destination)

        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate)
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
      void ctx.resume().catch(() => {})
    }
    return ctx
  }

  const tone = (
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
    cutoff = 4000
  ) => {
    const audio = ensureCtx()
    if (!audio || !master) return
    const t0 = audio.currentTime + delay

    const osc = audio.createOscillator()
    const filter = audio.createBiquadFilter()
    const gain = audio.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(Math.max(20, f0), t0)
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur)
    }

    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, t0)

    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.014, dur * 0.2))
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(master)

    osc.start(t0)
    osc.stop(t0 + dur + 0.03)
  }

  const noiseBurst = (
    dur: number,
    vol: number,
    delay: number,
    freqStart: number,
    freqEnd: number,
    filterType: BiquadFilterType = 'bandpass',
    q = 1.6
  ) => {
    const audio = ensureCtx()
    if (!audio || !master || !noiseBuf) return
    const t0 = audio.currentTime + delay

    const src = audio.createBufferSource()
    src.buffer = noiseBuf
    const filter = audio.createBiquadFilter()
    filter.type = filterType
    filter.Q.value = q
    filter.frequency.setValueAtTime(freqStart, t0)
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur)
    }

    const gain = audio.createGain()
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.25))
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

    src.connect(filter)
    filter.connect(gain)
    gain.connect(master)

    src.start(t0)
    src.stop(t0 + dur + 0.03)
  }

  /** Warm holiday bell shimmer + subtle latch click when Türchen 7 swings open. */
  const playDoorOpen = () => {
    // Wooden latch click
    tone(180, 95, 0.08, 'triangle', 0.18, 0)
    noiseBurst(0.18, 0.08, 0.04, 420, 900, 'bandpass', 2.2)

    // Festive crystalline celesta / bell arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
    notes.forEach((f, idx) => {
      tone(f, f * 1.004, 0.55, 'sine', 0.11, 0.14 + idx * 0.075, 5500)
      tone(f * 2, f * 2, 0.25, 'triangle', 0.04, 0.14 + idx * 0.075, 6000)
    })

    // Subtle heavy metal reveal swell as the safe comes into view
    tone(65, 98, 0.75, 'sawtooth', 0.09, 0.35, 340)
  }

  /** Crisp metallic safe keypad beep + tumbler click per digit. */
  const playKeyPress = (digit: number) => {
    const base = 440 + (digit % 10) * 38
    tone(base, base * 1.02, 0.075, 'triangle', 0.14, 0, 3200)
    // Mechanical wheel notch tick
    tone(190, 90, 0.04, 'square', 0.07, 0.012, 950)
  }

  /** Reset / backspace mechanical click. */
  const playKeyClear = () => {
    tone(310, 180, 0.07, 'triangle', 0.12, 0, 1800)
  }

  /** Heavy metallic vault error buzz when PIN is wrong. */
  const playAccessDenied = () => {
    tone(135, 98, 0.22, 'sawtooth', 0.22, 0, 620)
    tone(128, 86, 0.26, 'sawtooth', 0.2, 0.16, 540)
    noiseBurst(0.14, 0.12, 0.02, 320, 160, 'lowpass', 1.2)
  }

  /**
   * Full ~2.7s hype cinematic unlock sequence:
   *  - Emerald code accepted chime
   *  - Accelerating brass wheel ratchets + rising sub-bass tension swell
   *  - 4 staggered heavy steel locking bolts retracting
   *  - Pneumatic vault door swing boom
   *  - Triumphant hero fanfare + racing engine rev burst
   */
  const playUnlockCinematic = () => {
    // 1. Accepted chime (0.00s - 0.35s)
    const acceptNotes = [587.33, 739.99, 880, 1174.66]
    acceptNotes.forEach((f, idx) => {
      tone(f, f * 1.005, 0.24, 'triangle', 0.14, idx * 0.06, 4800)
    })

    // 2. Accelerating brass wheel ratchets (0.25s - 1.15s)
    const clickTimes = [0.26, 0.4, 0.52, 0.62, 0.71, 0.79, 0.86, 0.92, 0.98, 1.04, 1.1]
    clickTimes.forEach((t, i) => {
      const pitch = 240 + i * 26
      tone(pitch, pitch * 0.55, 0.045, 'square', 0.085, t, 1400)
      noiseBurst(0.035, 0.06, t, 1200 + i * 120, 800, 'bandpass', 3)
    })

    // 3. Cinematic sub-bass tension riser (0.20s - 1.55s)
    tone(52, 165, 1.38, 'sawtooth', 0.16, 0.2, 480)
    tone(104, 330, 1.35, 'triangle', 0.1, 0.25, 950)
    noiseBurst(1.25, 0.11, 0.3, 350, 2600, 'bandpass', 1.5)

    // 4. Four heavy steel locking bolts retracting (0.82s - 1.32s)
    ;[0.82, 0.98, 1.14, 1.3].forEach((t, i) => {
      tone(150 + i * 14, 52, 0.13, 'triangle', 0.26, t, 900)
      noiseBurst(0.09, 0.16, t, 950, 320, 'bandpass', 2.0)
    })

    // 5. Vault door pneumatic release + heavy swing boom (1.46s)
    tone(92, 34, 0.55, 'sine', 0.34, 1.46, 320)
    noiseBurst(0.55, 0.18, 1.46, 1800, 420, 'bandpass', 1.2)

    // 6. Triumphant golden reveal fanfare + kart rev swoosh (1.68s)
    const fanfareChord = [261.63, 392.0, 523.25, 659.25, 783.99, 1046.5]
    fanfareChord.forEach((f, idx) => {
      tone(f, f * 1.003, 1.15, idx < 2 ? 'sawtooth' : 'triangle', idx < 2 ? 0.1 : 0.11, 1.66 + idx * 0.025, 3200)
    })
    // Sparkle cascade
    ;[1046.5, 1318.5, 1567.98, 2093.0].forEach((f, idx) => {
      tone(f, f, 0.45, 'sine', 0.09, 1.78 + idx * 0.06, 6500)
    })
    // Quick kart engine rev-up into the menu!
    tone(88, 245, 0.65, 'sawtooth', 0.11, 1.85, 920)
  }

  const toggleMute = () => {
    isMuted.value = !isMuted.value
    if (master && ctx) {
      master.gain.setTargetAtTime(isMuted.value ? 0 : 0.72, ctx.currentTime, 0.03)
    }
  }

  const unlockAudioContext = () => {
    ensureCtx()
  }

  onUnmounted(() => {
    try {
      void ctx?.close()
    } catch {
      // Ignore
    }
    ctx = null
    master = null
    noiseBuf = null
  })

  return {
    isMuted,
    toggleMute,
    unlockAudioContext,
    playDoorOpen,
    playKeyPress,
    playKeyClear,
    playAccessDenied,
    playUnlockCinematic
  }
}
