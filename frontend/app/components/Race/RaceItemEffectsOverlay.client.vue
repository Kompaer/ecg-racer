<script setup lang="ts">
import { computed } from 'vue'
import { getKlausurenQuotes } from '~/types/items'
import type { ActiveItemEffectsState, KlausurQuote } from '~/types/items'
import { useUserSettings } from '~/composables/useUserSettings'

/**
 * Per-viewport screen effects for Campus Chaos items:
 * 1. Overhead-Projektor: Floating classic classroom projector + blinding 400W halogen flash
 * 2. Klausuren-Stapel: Flying stamped German exam papers with editable quotes from raceText.json
 * 3. Drehstuhl-Rammbock: Active shield electric magenta border aura
 * 4. VR-Teleport: Cyan VR grid/warp screen flash
 */
const props = withDefaults(
  defineProps<{
    effects?: ActiveItemEffectsState | null
    compact?: boolean
  }>(),
  {
    effects: null,
    compact: false
  }
)

const projectorProgress = computed(() => {
  const e = props.effects
  if (!e || e.projectorBlindRemaining <= 0) return null
  const total = Math.max(0.5, e.projectorBlindDuration || 3.4)
  return Math.max(0, Math.min(1, 1 - e.projectorBlindRemaining / total))
})

const { reducedFlash } = useUserSettings()

/** Blinding whiteout brightness curve (0..0.95): ramps sharply when bulb flips ON, then fades. */
const projectorWhiteoutOpacity = computed(() => {
  const p = projectorProgress.value
  if (p === null) return 0
  const cap = reducedFlash.value ? 0.38 : 1
  if (p < 0.12) return (p / 0.12) * 0.25 * cap
  if (p < 0.22) return (0.25 + ((p - 0.12) / 0.1) * 0.72) * cap
  if (p < 0.68) return (0.94 + Math.sin(p * 42) * 0.03) * cap
  return Math.max(0, 0.94 * (1 - (p - 0.68) / 0.32) * cap)
})

/** Projector floats up smoothly from below, hovers while blasting light, then drops back down. */
const projectorTranslateY = computed(() => {
  const p = projectorProgress.value
  if (p === null) return 120
  if (p < 0.14) {
    const t = p / 0.14
    return (1 - t * t * (3 - 2 * t)) * 115
  }
  if (p > 0.78) {
    const t = (p - 0.78) / 0.22
    return t * t * 125
  }
  return Math.sin(p * 18) * 3.5
})

const projectorBulbOn = computed(() => {
  const p = projectorProgress.value
  return p !== null && p >= 0.13 && p <= 0.88
})

interface ExamSheetPlacement {
  quote: KlausurQuote
  left: string
  top: string
  rotate: string
  scale: number
  delayMs: number
}

const activeExamSheets = computed<ExamSheetPlacement[]>(() => {
  const e = props.effects
  if (!e || e.klausurenRemaining <= 0) return []
  const pool = getKlausurenQuotes()
  if (pool.length === 0) return []

  const seed = Math.abs(Math.floor(e.klausurenSeed || 1))
  const slots: Array<{ left: string, top: string, rotate: string, scale: number }> = props.compact
    ? [
        { left: '3%', top: '8%', rotate: '-10deg', scale: 0.78 },
        { left: '34%', top: '5%', rotate: '6deg', scale: 0.8 },
        { left: '62%', top: '12%', rotate: '-7deg', scale: 0.76 },
        { left: '12%', top: '42%', rotate: '9deg', scale: 0.82 },
        { left: '44%', top: '38%', rotate: '-5deg', scale: 0.84 },
        { left: '60%', top: '54%', rotate: '11deg', scale: 0.78 }
      ]
    : [
        { left: '4%', top: '8%', rotate: '-11deg', scale: 0.96 },
        { left: '28%', top: '5%', rotate: '6deg', scale: 0.98 },
        { left: '55%', top: '7%', rotate: '-8deg', scale: 0.95 },
        { left: '74%', top: '14%', rotate: '12deg', scale: 0.94 },
        { left: '10%', top: '36%', rotate: '8deg', scale: 1.02 },
        { left: '36%', top: '31%', rotate: '-6deg', scale: 1.04 },
        { left: '62%', top: '35%', rotate: '9deg', scale: 1.0 },
        { left: '18%', top: '62%', rotate: '-9deg', scale: 0.98 },
        { left: '45%', top: '59%', rotate: '7deg', scale: 1.02 },
        { left: '69%', top: '60%', rotate: '-12deg', scale: 0.95 }
      ]

  const result: ExamSheetPlacement[] = []
  for (let i = 0; i < slots.length; i++) {
    const q = pool[(seed + i * 3) % pool.length]!
    const s = slots[i]!
    result.push({
      quote: q,
      left: s.left,
      top: s.top,
      rotate: s.rotate,
      scale: s.scale,
      delayMs: i * 52
    })
  }
  return result
})

const klausurenOpacity = computed(() => {
  const rem = props.effects?.klausurenRemaining ?? 0
  if (rem <= 0) return 0
  return Math.min(1, rem / 0.65)
})
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-30 overflow-hidden">
    <!-- 1. DREHSTUHL-RAMMBOCK ACTIVE SHIELD EDGE AURA -->
    <div
      v-if="(effects?.rammbockRemaining ?? 0) > 0"
      class="absolute inset-0 transition-opacity duration-150"
      :style="{
        boxShadow: 'inset 0 0 42px 8px rgba(168, 85, 247, 0.75), inset 0 0 18px 2px rgba(0, 229, 255, 0.85)'
      }"
    >
      <div
        class="absolute left-1/2 -translate-x-1/2 border-2 border-[#04060f] bg-[#a855f7] px-3 py-0.5 font-mono font-black tracking-widest text-white uppercase shadow-[3px_3px_0_#04060f]"
        :class="compact ? 'bottom-12 text-[9px]' : 'bottom-20 text-xs'"
      >
        RAMMBOCK AKTIV &bull; {{ (effects?.rammbockRemaining ?? 0).toFixed(1) }}s
      </div>
    </div>

    <!-- 2. VR TELEPORTATION CYAN GRID WARP FLASH -->
    <div
      v-if="(effects?.vrTeleportFlash ?? 0) > 0.02"
      class="absolute inset-0"
      :style="{
        opacity: Math.min(0.92, effects?.vrTeleportFlash ?? 0),
        backgroundImage:
          'radial-gradient(circle at 50% 50%, rgba(45, 212, 191, 0.35), rgba(0, 229, 255, 0.72)), repeating-linear-gradient(0deg, rgba(45, 212, 191, 0.35) 0 2px, transparent 2px 26px), repeating-linear-gradient(90deg, rgba(45, 212, 191, 0.35) 0 2px, transparent 2px 26px)'
      }"
    />

    <!-- 3. KLAUSUREN-STAPEL: FLYING GERMAN EXAM PAPERS WITH EDITABLE QUOTES -->
    <div
      v-if="activeExamSheets.length > 0"
      class="absolute inset-0 transition-opacity duration-150"
      :style="{ opacity: klausurenOpacity }"
    >
      <div
        v-for="(sheet, idx) in activeExamSheets"
        :key="`klausur-${idx}-${effects?.klausurenSeed}`"
        class="klausur-paper absolute border-2 border-[#0f172a] bg-[#fffef5] text-[#0f172a] shadow-[6px_6px_0_rgba(4,6,15,0.85)]"
        :class="compact ? 'w-44 p-2.5' : 'w-64 p-4 sm:w-72'"
        :style="{
          left: sheet.left,
          top: sheet.top,
          transform: `rotate(${sheet.rotate}) scale(${sheet.scale})`,
          animationDelay: `${sheet.delayMs}ms`
        }"
      >
        <!-- Ruled paper header -->
        <div class="flex items-start justify-between gap-2 border-b-2 border-[#1e293b] pb-1.5">
          <div>
            <div class="font-mono text-[8px] font-black tracking-widest text-slate-500 uppercase">
              {{ sheet.quote.title }}
            </div>
            <div
              class="font-display leading-none font-black tracking-wide uppercase"
              :class="compact ? 'text-sm' : 'text-lg'"
            >
              KLAUSUR
            </div>
          </div>
          <div
            class="flex shrink-0 items-center justify-center rounded-full border-2 border-[#dc2626] font-mono font-black text-[#dc2626]"
            :class="compact ? 'size-8 text-xs' : 'size-11 text-base'"
          >
            {{ sheet.quote.grade }}
          </div>
        </div>

        <!-- Funny Editable Quote -->
        <p
          class="mt-2 leading-snug font-bold text-slate-800"
          :class="compact ? 'text-[10px]' : 'text-xs sm:text-sm'"
        >
          „{{ sheet.quote.quote }}“
        </p>

        <!-- Red Exam Failure Stamp -->
        <div
          class="mt-2 inline-block -rotate-6 border-2 border-[#dc2626] px-2 py-0.5 font-mono font-black tracking-widest text-[#dc2626] uppercase"
          :class="compact ? 'text-[8px]' : 'text-[10px]'"
        >
          {{ sheet.quote.stamp }}
        </div>
      </div>

      <div
        v-if="effects?.klausurenAttacker"
        class="absolute top-3 left-1/2 -translate-x-1/2 border-2 border-[#04060f] bg-[#f59e0b] px-3 py-0.5 font-mono font-black text-[#090b1a] uppercase shadow-[3px_3px_0_#04060f]"
        :class="compact ? 'text-[9px]' : 'text-xs'"
      >
        KLAUSUREN-STAPEL VON {{ effects.klausurenAttacker }}!
      </div>
    </div>

    <!-- 4. OVERHEAD-PROJEKTOR: FLOATING CLASSROOM PROJECTOR + BLINDING HALOGEN LIGHT -->
    <div
      v-if="projectorProgress !== null"
      class="absolute inset-0"
    >
      <!-- Blinding Full-Screen Halogen Whiteout -->
      <div
        class="absolute inset-0"
        :style="{
          opacity: projectorWhiteoutOpacity,
          background:
            'radial-gradient(circle at 50% 42%, #ffffff 0%, #fffef0 42%, #fef08a 78%, #ffffff 100%)'
        }"
      />

      <!-- Lens Glare Rays -->
      <div
        v-if="projectorBulbOn"
        class="projector-rays absolute inset-0"
        :style="{ opacity: projectorWhiteoutOpacity * 0.65 }"
      />

      <!-- Funny Floating Classic Gray Classroom Overhead Projector SVG -->
      <div
        class="absolute bottom-0 left-1/2 flex -translate-x-1/2 flex-col items-center"
        :style="{
          transform: `translate(-50%, ${projectorTranslateY}%)`,
          width: compact ? '155px' : '270px'
        }"
      >
        <!-- Blinding Light Cone Shooting From Top Mirror Head -->
        <div
          v-if="projectorBulbOn"
          class="projector-beam -mb-10"
          :class="compact ? 'h-24 w-52' : 'h-40 w-96'"
          :style="{ opacity: Math.min(1, projectorWhiteoutOpacity * 1.1) }"
        />

        <!-- Classic German Liesegang-style Overhead Projector Illustration -->
        <svg
          viewBox="0 0 260 320"
          class="w-full drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]"
          aria-hidden="true"
        >
          <!-- Vertical Metal Column -->
          <rect
            x="166"
            y="64"
            width="16"
            height="145"
            rx="3"
            fill="#8b9198"
            stroke="#1e293b"
            stroke-width="3"
          />
          <rect
            x="171"
            y="72"
            width="4"
            height="120"
            fill="#334155"
          />

          <!-- Focus Adjustment Bracket + Knob -->
          <path
            d="M158 76 L198 76 Q208 76 208 92 L208 118 Q208 128 196 128 L164 128 Z"
            fill="#9ca3af"
            stroke="#1e293b"
            stroke-width="3"
          />
          <ellipse
            cx="210"
            cy="102"
            rx="7"
            ry="13"
            fill="#1f2937"
            stroke="#0f172a"
            stroke-width="2"
          />

          <!-- Top Arm + Lens Housing -->
          <rect
            x="78"
            y="60"
            width="98"
            height="22"
            rx="4"
            fill="#a1a7b0"
            stroke="#1e293b"
            stroke-width="3"
          />
          <ellipse
            cx="126"
            cy="64"
            rx="28"
            ry="8"
            fill="#1e293b"
          />

          <!-- Angled Mirror Head (blasts light forward!) -->
          <polygon
            points="96,60 130,10 198,10 160,60"
            :fill="projectorBulbOn ? '#fffef0' : '#cbd5e1'"
            stroke="#1e293b"
            stroke-width="3.5"
          />
          <ellipse
            cx="134"
            cy="40"
            rx="19"
            ry="22"
            :fill="projectorBulbOn ? '#ffffff' : '#475569'"
            stroke="#1e293b"
            stroke-width="4"
          />
          <circle
            v-if="projectorBulbOn"
            cx="134"
            cy="40"
            r="34"
            fill="rgba(255, 250, 200, 0.88)"
          />

          <!-- Projector Boxy Body (3D isometric front + top + side) -->
          <!-- Left Side Face + Vent Grille -->
          <polygon
            points="22,202 88,242 88,308 22,262"
            fill="#7d838b"
            stroke="#1e293b"
            stroke-width="3"
          />
          <polygon
            points="32,226 68,248 68,284 32,260"
            fill="#1f2937"
          />
          <!-- Front Face -->
          <polygon
            points="88,242 238,216 238,282 88,308"
            fill="#989ea6"
            stroke="#1e293b"
            stroke-width="3"
          />
          <!-- Top Surface -->
          <polygon
            points="22,202 172,178 238,216 88,242"
            fill="#aeb4bc"
            stroke="#1e293b"
            stroke-width="3"
          />

          <!-- Recessed Fresnel Glass Projection Plate (glows blindingly bright!) -->
          <polygon
            points="44,202 164,183 216,213 96,232"
            :fill="projectorBulbOn ? '#ffffff' : '#d1d5db'"
            stroke="#334155"
            stroke-width="2.5"
          />
          <ellipse
            v-if="projectorBulbOn"
            cx="130"
            cy="208"
            rx="62"
            ry="18"
            fill="rgba(254, 240, 138, 0.92)"
          />

          <!-- Red Badge + Power Rocker Switch + Brightness Knob -->
          <rect
            x="98"
            y="252"
            width="28"
            height="7"
            rx="1.5"
            fill="#dc2626"
            transform="skewY(-10)"
          />
          <rect
            x="208"
            y="236"
            width="16"
            height="10"
            rx="1.5"
            fill="#0f172a"
            transform="skewY(-10)"
          />
          <circle
            v-if="projectorBulbOn"
            cx="213"
            cy="240"
            r="2.5"
            fill="#ef4444"
          />
          <circle
            cx="166"
            cy="272"
            r="12"
            fill="#1f2937"
            stroke="#0f172a"
            stroke-width="2.5"
          />
          <circle
            cx="166"
            cy="272"
            r="5"
            fill="#475569"
          />
        </svg>

        <!-- Funny Caption Banner -->
        <div
          v-if="effects?.projectorCaption"
          class="mb-2 border-2 border-[#04060f] bg-[#0e1228] px-3 py-1 text-center font-display font-black tracking-wider text-[#ffd60a] uppercase italic shadow-[4px_4px_0_#04060f]"
          :class="compact ? 'text-xs' : 'text-lg sm:text-xl'"
        >
          {{ effects.projectorCaption }}
        </div>
      </div>
    </div>

    <!-- 5. EDUROAM-LAG: University Wi-Fi Rubber-Banding Glitch Overlay -->
    <div
      v-if="(effects?.eduroamLagRemaining ?? 0) > 0"
      class="eduroam-glitch absolute inset-0 z-30 flex items-start justify-center pt-16 sm:pt-20"
    >
      <div
        class="border-2 border-[#04060f] bg-[#0b132b]/95 px-4 py-2.5 text-center shadow-[5px_5px_0_#38bdf8]"
        :class="compact ? 'max-w-[85%] px-2.5 py-1.5' : 'max-w-md'"
      >
        <div class="flex items-center justify-center gap-2">
          <UIcon
            name="i-lucide-wifi-off"
            class="animate-spin text-[#38bdf8]"
            :class="compact ? 'size-4' : 'size-5'"
          />
          <span
            class="font-display font-black tracking-wider text-[#38bdf8] uppercase italic"
            :class="compact ? 'text-sm' : 'text-xl'"
          >
            eduroam (UDE) &mdash; 999 ms
          </span>
        </div>
        <div
          class="mt-0.5 font-mono font-bold text-slate-200"
          :class="compact ? 'text-[9px]' : 'text-[11px]'"
        >
          Verbindung wird wiederhergestellt&hellip; ({{ (effects?.eduroamLagRemaining ?? 0).toFixed(1) }}s)
        </div>
      </div>
    </div>

    <!-- 6. KAFFEE-FLATRATE: Golden Espresso Unlimited Boost Aura & Bar -->
    <div
      v-if="(effects?.kaffeeFlatrateRemaining ?? 0) > 0"
      class="absolute inset-0 z-20"
    >
      <div
        class="absolute inset-0 animate-pulse"
        style="box-shadow: inset 0 0 60px 14px rgba(255, 214, 10, 0.72), inset 0 0 22px 4px rgba(249, 115, 22, 0.85)"
      />
      <div
        class="absolute left-1/2 -translate-x-1/2 border-2 border-[#04060f] bg-[#ffd60a] px-3 py-1 text-center text-[#090b1a] shadow-[4px_4px_0_#04060f]"
        :class="compact ? 'top-12' : 'top-16'"
      >
        <div class="flex items-center justify-center gap-1.5 font-mono text-[10px] font-black tracking-widest uppercase">
          <UIcon
            name="i-lucide-coffee"
            class="size-3.5"
          />
          <span>KAFFEE-FLATRATE &bull; ITEM SPAMMEN! ({{ (effects?.kaffeeFlatrateRemaining ?? 0).toFixed(1) }}s)</span>
        </div>
        <div class="mt-1 h-1.5 w-full overflow-hidden border border-[#04060f] bg-[#090b1a]/25">
          <div
            class="h-full bg-[#ff2e63] transition-all duration-75"
            :style="{ width: `${Math.min(100, Math.round(((effects?.kaffeeFlatrateRemaining ?? 0) / 4.5) * 100))}%` }"
          />
        </div>
      </div>
    </div>

    <!-- 7. KLAUSURAUFSICHT: TÄUSCHUNGSVERSUCH Freeze Penalty Stamp -->
    <div
      v-if="(effects?.taeuschungRemaining ?? 0) > 0"
      class="absolute inset-0 z-40 flex items-center justify-center bg-[#ff2e63]/22"
    >
      <div
        class="-rotate-6 border-4 border-[#04060f] bg-[#fffef7] px-6 py-4 text-center text-[#b91c1c] shadow-[8px_8px_0_#04060f]"
        :class="compact ? 'px-3 py-2' : 'px-7 py-5'"
      >
        <div class="font-mono text-[10px] font-black tracking-widest text-slate-700 uppercase">
          KLAUSURAUFSICHT GEBÄUDE LE
        </div>
        <div
          class="font-display mt-0.5 font-black tracking-wider uppercase italic"
          :class="compact ? 'text-2xl' : 'text-4xl sm:text-5xl'"
        >
          TÄUSCHUNGSVERSUCH!
        </div>
        <div class="mt-1 inline-block border-2 border-[#b91c1c] bg-[#b91c1c] px-3 py-0.5 font-mono text-xs font-black text-white uppercase">
          ZWANGSPAUSE: {{ (effects?.taeuschungRemaining ?? 0).toFixed(1) }}s
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.klausur-paper {
  animation: klausurSlap 0.24s cubic-bezier(0.22, 1.35, 0.36, 1) both;
}

@keyframes klausurSlap {
  0% {
    opacity: 0;
    transform: translateY(-40px) scale(1.45) rotate(18deg);
  }
  100% {
    opacity: 1;
  }
}

.projector-beam {
  background: radial-gradient(
    ellipse at 50% 100%,
    rgba(255, 255, 255, 0.98) 0%,
    rgba(254, 249, 195, 0.85) 45%,
    rgba(255, 255, 255, 0) 78%
  );
  filter: blur(8px);
}

.projector-rays {
  background: repeating-conic-gradient(
    from 0deg at 50% 44%,
    rgba(255, 255, 255, 0.42) 0deg 8deg,
    rgba(254, 240, 138, 0.08) 8deg 20deg
  );
  animation: projectorSpin 8s linear infinite;
}

@keyframes projectorSpin {
  from {
    transform: scale(1.4) rotate(0deg);
  }
  to {
    transform: scale(1.4) rotate(360deg);
  }
}

.eduroam-glitch {
  background-image: repeating-linear-gradient(
    0deg,
    rgba(56, 189, 248, 0.14) 0px,
    rgba(56, 189, 248, 0.14) 2px,
    transparent 2px,
    transparent 6px
  );
  animation: eduroamFlicker 0.22s steps(2) infinite;
}

@keyframes eduroamFlicker {
  0% { opacity: 0.92; transform: translateX(-2px); }
  50% { opacity: 1; transform: translateX(2px); }
  100% { opacity: 0.88; transform: translateX(0px); }
}
</style>
