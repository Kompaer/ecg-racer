import { ref, onUnmounted } from 'vue'

/**
 * Procedural cinematic Web Audio synthesizer for the Advent Calendar Türchen 7
 * overture, Armored Vault, and Hyperspace Racing Tunnel sequence.
 */
export function useVaultAudio() {
  const isMuted = ref(false)
  const isAudioBlocked = ref(false)
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  const activeNodes = new Set<AudioScheduledSourceNode>()

  const trackSource = (node: AudioScheduledSourceNode) => {
    activeNodes.add(node)
    node.onended = () => {
      activeNodes.delete(node)
    }
  }

  const stopAllActive = () => {
    for (const node of activeNodes) {
      try {
        node.stop()
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeNodes.clear()
  }

  const ensureCtx = (): AudioContext | null => {
    if (typeof window === 'undefined' || isMuted.value) return null
    if (!ctx) {
      const AudioCtx = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      try {
        ctx = new AudioCtx()
        master = ctx.createGain()
        master.gain.value = 0.78
        master.connect(ctx.destination)

        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 3), ctx.sampleRate)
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
      isAudioBlocked.value = true
      void ctx.resume().then(() => {
        if (ctx && ctx.state === 'running') {
          isAudioBlocked.value = false
        }
      }).catch(() => {})
    } else {
      isAudioBlocked.value = false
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
    cutoff = 4200,
    attack = 0.014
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
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(attack, dur * 0.35))
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(master)

    trackSource(osc)
    osc.start(t0)
    osc.stop(t0 + dur + 0.04)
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
    filter.frequency.setValueAtTime(Math.max(40, freqStart), t0)
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur)
    }

    const gain = audio.createGain()
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.025, dur * 0.25))
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

    src.connect(filter)
    filter.connect(gain)
    gain.connect(master)

    trackSource(src)
    src.start(t0)
    src.stop(t0 + dur + 0.04)
  }

  /**
   * Wild 4.3-second blockbuster winter-arcade intro overture synced to the
   * chalet rooftop flyover -> spotlight lock-on -> Door 7 rattle -> Armored Safe reveal!
   */
  const playIntroOverture = () => {
    stopAllActive()
    const audio = ensureCtx()
    if (!audio) return

    // 0.00s - 1.35s: Swirling winter night wind + mysterious orchestral pad (Dm -> Bb)
    noiseBurst(1.5, 0.09, 0.0, 260, 920, 'bandpass', 1.4)
    // Rich warm string/brass pad chord 1 (D minor: D2, A2, D3, F3, A3)
    ;[73.42, 110.0, 146.83, 174.61, 220.0].forEach((f, i) => {
      tone(f, f * 1.002, 1.35, i < 2 ? 'sawtooth' : 'triangle', i < 2 ? 0.075 : 0.06, 0.02, 680 + i * 160, 0.35)
    })

    // Festive crystalline celesta / music-box holiday motif floating over the snowy roof!
    const celestaNotes: Array<[number, number]> = [
      [587.33, 0.14], // D5
      [880.0, 0.34], // A5
      [698.46, 0.52], // F5
      [783.99, 0.7], // G5
      [659.25, 0.88], // E5
      [880.0, 1.05], // A5
      [1174.66, 1.22] // D6 sparkle
    ]
    celestaNotes.forEach(([f, t]) => {
      tone(f, f * 1.003, 0.55, 'sine', 0.095, t, 5800, 0.008)
      tone(f * 2, f * 2, 0.22, 'triangle', 0.032, t, 6800, 0.006)
    })

    // 1.18s: Theatrical searchlights SNAP onto Türchen 7! (Whoosh + dramatic bass hit + bell shimmer)
    noiseBurst(0.45, 0.15, 1.15, 420, 2800, 'bandpass', 1.8)
    tone(110, 42, 0.42, 'sine', 0.26, 1.2, 320, 0.008)
    // Rising suspense chord 2 (Bb -> C -> A7sus4 into Door 7 dive)
    ;[58.27, 116.54, 174.61, 233.08, 293.66].forEach((f, i) => {
      tone(f, f * 1.015, 1.25, i < 2 ? 'sawtooth' : 'triangle', i < 2 ? 0.09 : 0.065, 1.22, 850 + i * 240, 0.24)
    })

    // 1.38s - 2.50s: Accelerating cinematic timpani / taiko drum roll building HYPE into Door 7!
    const drumTimes = [1.38, 1.62, 1.82, 1.99, 2.13, 2.25, 2.35, 2.43, 2.5]
    drumTimes.forEach((t, i) => {
      const intensity = 0.14 + (i / drumTimes.length) * 0.16
      tone(105 + i * 6, 44, 0.16, 'sine', intensity, t, 340, 0.005)
      noiseBurst(0.08, 0.05 + i * 0.012, t, 380 + i * 90, 180, 'lowpass', 1.2)
    })
    // Rising swoop wind + high-tension synth riser during dive toward Door 7
    tone(146.83, 440, 1.28, 'sawtooth', 0.085, 1.25, 1250, 0.28)
    noiseBurst(1.25, 0.11, 1.28, 300, 2200, 'bandpass', 1.5)

    // 2.55s - 2.86s: Door 7 frantic anticipation rattle & wooden latch straining
    ;[2.55, 2.63, 2.71, 2.78, 2.84].forEach((t, i) => {
      tone(190 + i * 18, 82, 0.055, 'triangle', 0.17, t, 1100, 0.004)
      noiseBurst(0.04, 0.09, t, 750 + i * 110, 320, 'bandpass', 2.4)
    })

    // 2.88s: DOOR 7 FLINGS WIDE OPEN! Wood crack + sparkling magic cascade + MASSIVE SAFE REVEAL BWAAAM!
    tone(145, 36, 0.58, 'sine', 0.34, 2.88, 300, 0.006)
    noiseBurst(0.38, 0.19, 2.88, 1800, 420, 'bandpass', 1.4)

    // Sparkling holiday shimmer burst as dust motes billow out
    ;[587.33, 739.99, 880, 1174.66, 1479.98, 1760].forEach((f, idx) => {
      tone(f, f * 1.003, 0.65, 'sine', 0.085, 2.94 + idx * 0.055, 6500, 0.008)
    })

    // Deep cinema brass BWAAAM as the heavy armored vault gleams inside!
    ;[55.0, 73.42, 110.0, 146.83, 220.0].forEach((f, idx) => {
      tone(f, f * 0.995, 1.28, idx < 3 ? 'sawtooth' : 'triangle', idx < 2 ? 0.12 : 0.08, 3.04 + idx * 0.015, 620 + idx * 240, 0.14)
    })

    // Vault electronic LED power-on boot sequence (3.72s & 3.88s)
    tone(660, 880, 0.09, 'triangle', 0.09, 3.72, 3200, 0.006)
    tone(880, 1174.66, 0.14, 'triangle', 0.11, 3.86, 3600, 0.006)
  }

  /** Heavy mechanical steel key detent + warm vintage analog keypad tone. */
  const playKeyPress = (digit: number) => {
    const base = 380 + (digit % 10) * 34
    tone(165, 68, 0.038, 'square', 0.11, 0, 820, 0.004)
    noiseBurst(0.025, 0.09, 0, 1400, 600, 'bandpass', 2.5)
    tone(base, base * 1.01, 0.075, 'triangle', 0.13, 0.008, 2800, 0.006)
  }

  /** Mechanical reset / clear clack. */
  const playKeyClear = () => {
    tone(260, 140, 0.065, 'triangle', 0.13, 0, 1400, 0.005)
    noiseBurst(0.03, 0.07, 0, 900, 380, 'bandpass', 2)
  }

  /** Heavy metallic vault denial buzz when PIN is wrong. */
  const playAccessDenied = () => {
    tone(128, 92, 0.22, 'sawtooth', 0.24, 0, 560)
    tone(120, 82, 0.28, 'sawtooth', 0.22, 0.16, 480)
    noiseBurst(0.18, 0.14, 0.02, 320, 140, 'lowpass', 1.2)
  }

  /**
   * Full ~10.4s OVERBOARD HYPE cinematic soundtrack:
   *  - 0.00s - 1.35s: Accepted chime, accelerating brass wheel ratchets, 4 heavy steel bolts, sub riser
   *  - 1.38s: MASSIVE vault door pneumatic boom + spark release
   *  - 1.75s - 4.70s: Driving warp-tunnel synth bass + kick + climbing arcade arpeggio + boost whooshes
   *  - 4.72s - 9.75s: HUGE 5-SECOND "SUPER MASUCH KART" ANTHEM CHORUS DROP
   *                   (brass hero lead melody, 140 BPM kick/snare/octave bass, roaring turbo revs, snare buildup)
   *  - 9.75s: Supernova portal exit blast & triumphant major fanfare resolution
   */
  const playUnlockCinematic = () => {
    stopAllActive()

    // --- BEAT 1: Vault Mechanism (0.00s - 1.35s) ---
    const acceptNotes = [587.33, 739.99, 880, 1174.66]
    acceptNotes.forEach((f, idx) => {
      tone(f, f * 1.004, 0.24, 'triangle', 0.14, idx * 0.055, 5000)
    })

    const clickTimes = [0.22, 0.34, 0.45, 0.54, 0.62, 0.69, 0.76, 0.82, 0.88, 0.94, 1.0, 1.06, 1.12]
    clickTimes.forEach((t, i) => {
      const pitch = 230 + i * 28
      tone(pitch, pitch * 0.52, 0.04, 'square', 0.09, t, 1500, 0.004)
      noiseBurst(0.032, 0.065, t, 1300 + i * 130, 800, 'bandpass', 3.2)
    })

    tone(48, 155, 1.28, 'sawtooth', 0.16, 0.12, 460, 0.15)
    noiseBurst(1.15, 0.12, 0.22, 320, 2400, 'bandpass', 1.4)

    ;[0.68, 0.84, 1.0, 1.16].forEach((t, i) => {
      tone(155 + i * 16, 48, 0.14, 'triangle', 0.28, t, 960, 0.005)
      noiseBurst(0.1, 0.18, t, 1050, 300, 'bandpass', 2.0)
    })

    // --- BEAT 2: Heavy Vault Door Blast Open (1.38s) ---
    tone(98, 28, 0.68, 'sine', 0.38, 1.38, 300, 0.008)
    tone(146.8, 55, 0.48, 'sawtooth', 0.16, 1.38, 620, 0.008)
    noiseBurst(0.65, 0.24, 1.38, 2200, 340, 'bandpass', 1.1)

    // --- BEAT 3: Warp Tunnel Launch & Buildup (1.72s - 4.70s) ---
    const buildBass = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83]
    for (let step = 0; step < 20; step++) {
      const t = 1.72 + step * 0.148
      if (t > 4.65) break
      const transpose = step >= 12 ? 1.25 : 1.0
      const freq = buildBass[step % buildBass.length]! * transpose
      const energy = 0.085 + (step / 20) * 0.09
      tone(freq * 0.5, freq * 0.5, 0.13, 'sawtooth', energy, t, 520 + step * 55, 0.008)
      if (step % 2 === 0) {
        tone(128, 36, 0.11, 'sine', 0.25 + (step / 20) * 0.08, t, 280, 0.004)
      }
      if (step % 2 === 1) {
        noiseBurst(0.04, 0.065, t, 6500, 4200, 'highpass', 1.2)
      }
    }

    const arpScale = [220, 277.18, 329.63, 440, 554.37, 659.25, 880, 1108.73, 1318.51, 1760]
    for (let i = 0; i < 26; i++) {
      const t = 1.82 + i * 0.11
      if (t > 4.65) break
      const idx = Math.min(arpScale.length - 1, (i % 5) + Math.floor(i / 6))
      const f = arpScale[idx]!
      tone(f, f * 1.005, 0.12, 'triangle', 0.065 + (i / 26) * 0.055, t, 3200 + i * 95, 0.006)
    }

    // Launch boost-pad whooshes + rising pre-drop turbine
    ;[2.22, 2.85, 3.45, 4.05].forEach((t, i) => {
      tone(320 + i * 115, 1020 + i * 260, 0.28, 'sawtooth', 0.095, t, 2800 + i * 380, 0.02)
      noiseBurst(0.32, 0.14, t, 650 + i * 240, 4000 + i * 420, 'bandpass', 1.8)
    })
    tone(82, 390, 2.9, 'sawtooth', 0.11, 1.8, 1200, 0.3)

    // --- BEAT 4: 5-SECOND "SUPER MASUCH KART" HERO ANTHEM CHORUS (4.72s - 9.72s) ---
    // Giant impact sub drop + crash cymbal + roaring kart turbo rev!
    tone(120, 28, 0.72, 'sine', 0.42, 4.72, 280, 0.005)
    noiseBurst(0.85, 0.24, 4.72, 4200, 620, 'bandpass', 0.9)
    tone(95, 360, 1.25, 'sawtooth', 0.14, 4.78, 1500, 0.08)

    // Heroic 4-bar chord progression (D major -> A major -> B minor -> G -> A -> D!)
    const chorusChords: Array<{ t: number, dur: number, root: number, notes: number[] }> = [
      { t: 4.74, dur: 1.22, root: 73.42, notes: [146.83, 220, 293.66, 369.99, 440] }, // D major
      { t: 5.96, dur: 1.22, root: 55.0, notes: [110, 164.81, 220, 277.18, 329.63] }, // A major
      { t: 7.18, dur: 1.22, root: 61.74, notes: [123.47, 185, 246.94, 293.66, 369.99] }, // B minor
      { t: 8.4, dur: 0.66, root: 49.0, notes: [98, 146.83, 196, 246.94, 293.66] }, // G major
      { t: 9.06, dur: 0.66, root: 55.0, notes: [110, 164.81, 220, 277.18, 440] } // A major lift
    ]
    for (const ch of chorusChords) {
      ch.notes.forEach((f, idx) => {
        tone(f, f * 1.003, ch.dur, idx < 2 ? 'sawtooth' : 'triangle', idx < 2 ? 0.095 : 0.075, ch.t, 2800 + idx * 350, 0.025)
      })
    }

    // Driving 140 BPM arcade rhythm (32 eighth-note steps across the 5-second title anthem!)
    const stepDur = 0.152
    for (let s = 0; s < 33; s++) {
      const t = 4.74 + s * stepDur
      if (t > 9.72) break
      const activeChord = chorusChords.findLast(c => t >= c.t) ?? chorusChords[0]!
      const octaveMult = s % 2 === 0 ? 1 : 2
      tone(activeChord.root * octaveMult, activeChord.root * octaveMult, 0.13, 'sawtooth', 0.135, t, 680, 0.006)

      // Four-on-the-floor punchy kick drum
      if (s % 2 === 0) {
        tone(138, 36, 0.12, 'sine', 0.3, t, 280, 0.004)
      }
      // Crisp arcade snare on beats 2 & 4 (s = 2, 6, 10, 14...)
      if (s % 4 === 2) {
        noiseBurst(0.11, 0.15, t, 2400, 900, 'bandpass', 1.1)
        tone(220, 110, 0.08, 'triangle', 0.14, t, 1200, 0.004)
      }
      // Shimmering off-beat hi-hat
      if (s % 2 === 1) {
        noiseBurst(0.038, 0.07, t, 7500, 4800, 'highpass', 1.2)
      }
    }

    // Soaring arcade-racing brass/synth hero melody over SUPER MASUCH KART!
    const heroMelody: Array<[number, number, number]> = [
      [587.33, 4.76, 0.34], // D5!
      [880.0, 5.12, 0.38], // A5!
      [783.99, 5.52, 0.22], // G5
      [739.99, 5.76, 0.22], // F#5
      [659.25, 6.0, 0.42], // E5!
      [739.99, 6.46, 0.24], // F#5
      [880.0, 6.72, 0.42], // A5!
      [987.77, 7.2, 0.44], // B5!
      [880.0, 7.66, 0.24], // A5
      [739.99, 7.92, 0.42], // F#5
      [783.99, 8.42, 0.32], // G5!
      [880.0, 8.76, 0.3], // A5!
      [1108.73, 9.08, 0.3], // C#6!
      [1174.66, 9.4, 0.38] // D6!!
    ]
    heroMelody.forEach(([f, t, dur]) => {
      tone(f, f * 1.003, dur, 'sawtooth', 0.105, t, 3600, 0.014)
      tone(f * 2, f * 2, dur * 0.85, 'triangle', 0.045, t, 5600, 0.012)
    })

    // Mid-title shimmer swoosh + extra turbo boost passes (6.4s, 7.7s, 8.85s)
    ;[6.4, 7.72, 8.85].forEach((t, i) => {
      tone(420 + i * 150, 1400 + i * 320, 0.3, 'sawtooth', 0.085, t, 3400, 0.02)
      noiseBurst(0.32, 0.13, t, 900 + i * 300, 4800, 'bandpass', 1.6)
    })

    // Accelerating snare roll & hyper-warp turbine surge into the supernova exit (8.65s - 9.72s)
    ;[8.65, 8.83, 8.99, 9.13, 9.25, 9.35, 9.44, 9.52, 9.59, 9.66].forEach((t, i) => {
      noiseBurst(0.07, 0.09 + i * 0.014, t, 2600 + i * 160, 1100, 'bandpass', 1.2)
      tone(240 + i * 18, 120, 0.06, 'triangle', 0.1 + i * 0.01, t, 1500, 0.004)
    })
    tone(140, 680, 1.35, 'sawtooth', 0.13, 8.4, 1800, 0.25)

    // --- BEAT 5: Supernova Portal Exit Resolution (9.74s) ---
    tone(138, 34, 0.72, 'sine', 0.38, 9.74, 280, 0.005)
    noiseBurst(0.85, 0.24, 9.72, 5000, 720, 'bandpass', 1.0)
    const finalChord = [293.66, 440, 587.33, 739.99, 880, 1174.66, 1760]
    finalChord.forEach((f, idx) => {
      tone(f, f, 1.35, 'triangle', 0.095, 9.76 + idx * 0.022, 6200, 0.015)
    })
  }

  const toggleMute = () => {
    isMuted.value = !isMuted.value
    if (master && ctx) {
      master.gain.setTargetAtTime(isMuted.value ? 0 : 0.78, ctx.currentTime, 0.03)
    }
  }

  const unlockAudioContext = () => {
    ensureCtx()
  }

  onUnmounted(() => {
    stopAllActive()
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
    isAudioBlocked,
    toggleMute,
    unlockAudioContext,
    stopAllActive,
    playIntroOverture,
    playKeyPress,
    playKeyClear,
    playAccessDenied,
    playUnlockCinematic
  }
}
