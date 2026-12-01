// Synthesized Web Audio API Arcade Sound Engine (Zero external audio file dependencies)

class ArcadeSoundManager {
  private ctx: AudioContext | null = null
  public muted = false
  private engineOsc: OscillatorNode | null = null
  private engineGain: GainNode | null = null

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (AudioCtx) {
        this.ctx = new AudioCtx()
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  public toggleMute(): boolean {
    this.muted = !this.muted
    if (this.muted && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05)
    }
    return this.muted
  }

  public playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.14,
    slideToFreq?: number
  ) {
    const ctx = this.ensureContext()
    if (!ctx) return

    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideToFreq), now + duration)
    }

    gain.gain.setValueAtTime(volume, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)

    osc.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + duration)
  }

  public playUiClick() {
    this.playTone(520, 0.08, 'sine', 0.12, 780)
  }

  public playUiSelect() {
    this.playTone(440, 0.07, 'triangle', 0.14)
    setTimeout(() => this.playTone(660, 0.11, 'triangle', 0.14), 55)
  }

  public playCountdown(stage: 3 | 2 | 1 | 0) {
    if (stage > 0) {
      this.playTone(440, 0.22, 'square', 0.12)
    } else {
      this.playTone(880, 0.45, 'square', 0.18, 920)
    }
  }

  public playHop() {
    this.playTone(220, 0.12, 'sine', 0.12, 420)
  }

  public playDriftCharge(level: 1 | 2 | 3) {
    const base = level === 1 ? 520 : level === 2 ? 680 : 880
    this.playTone(base, 0.14, 'triangle', 0.12, base * 1.25)
  }

  public playBoost() {
    this.playTone(180, 0.38, 'sawtooth', 0.16, 640)
    setTimeout(() => this.playTone(320, 0.28, 'triangle', 0.14, 820), 60)
  }

  public playItemBox() {
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.09, 'square', 0.1), idx * 55)
    })
  }

  public playCoin() {
    this.playTone(987.77, 0.07, 'sine', 0.12)
    setTimeout(() => this.playTone(1318.51, 0.22, 'sine', 0.12), 65)
  }

  public playShootShell() {
    this.playTone(480, 0.16, 'sawtooth', 0.15, 160)
  }

  public playDropBanana() {
    this.playTone(340, 0.12, 'sine', 0.12, 190)
  }

  public playSpinOut() {
    const notes = [620, 540, 460, 380, 300]
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.09, 'sawtooth', 0.14, n * 0.85), idx * 65)
    })
  }

  public playLightning() {
    this.playTone(920, 0.45, 'sawtooth', 0.2, 90)
  }

  public playLapFanfare(finalLap = false) {
    const notes = finalLap
      ? [587.33, 587.33, 587.33, 783.99, 987.77]
      : [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.16, 'triangle', 0.15), idx * 110)
    })
  }

  public playVictoryFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5]
    const delays = [0, 120, 240, 360, 520, 660]
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, idx === 5 ? 0.45 : 0.15, 'square', 0.15), delays[idx])
    })
  }

  public updateEngineSound(speedRatio: number, isBoosting: boolean, active: boolean) {
    if (this.muted || !active) {
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08)
      }
      return
    }
    const ctx = this.ensureContext()
    if (!ctx) return

    if (!this.engineOsc || !this.engineGain) {
      this.engineOsc = ctx.createOscillator()
      this.engineGain = ctx.createGain()
      this.engineOsc.type = 'sawtooth'
      this.engineOsc.frequency.value = 55
      this.engineGain.gain.value = 0.0
      this.engineOsc.connect(this.engineGain)
      this.engineGain.connect(ctx.destination)
      this.engineOsc.start()
    }

    const clamped = Math.max(0, Math.min(1.4, speedRatio))
    const targetFreq = 48 + clamped * 95 + (isBoosting ? 35 : 0)
    const targetGain = 0.025 + Math.min(0.04, clamped * 0.03)
    this.engineOsc.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.05)
    this.engineGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08)
  }
}

export const soundFX = new ArcadeSoundManager()
