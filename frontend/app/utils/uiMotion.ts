/**
 * Lightweight, GPU-composited arcade UI animation helpers built on the native
 * Web Animations API (WAAPI) — crisp spring overshoots, staggered panel entrances,
 * and slam effects with zero extra runtime dependencies.
 */

export const EASE_SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)'
export const EASE_OUT_EXPO = 'cubic-bezier(0.16, 1, 0.3, 1)'
export const EASE_SLAM = 'cubic-bezier(0.22, 1.35, 0.36, 1)'

/** Elastic pop on selection (character portrait, color chip, kart card). */
export function animatePop(el: Element | null | undefined, peakScale = 1.14, duration = 300): void {
  if (!el || typeof el.animate !== 'function') return
  el.animate(
    [
      { transform: 'scale(0.9)', offset: 0 },
      { transform: `scale(${peakScale})`, offset: 0.48 },
      { transform: 'scale(0.97)', offset: 0.78 },
      { transform: 'scale(1)', offset: 1 }
    ],
    {
      duration,
      easing: EASE_OUT_EXPO
    }
  )
}

/** Arcade impact slam for driver nameplates, banners, and 3-2-1-GO countdown. */
export function animateSlam(el: Element | null | undefined, skewDeg = -8, duration = 360): void {
  if (!el || typeof el.animate !== 'function') return
  el.animate(
    [
      { opacity: 0, transform: `skewX(${skewDeg}deg) scale(1.48) translateY(-10px)`, filter: 'brightness(1.8)' },
      { opacity: 1, transform: `skewX(${skewDeg}deg) scale(0.95) translateY(2px)`, filter: 'brightness(1.15)', offset: 0.6 },
      { opacity: 1, transform: `skewX(${skewDeg}deg) scale(1) translateY(0px)`, filter: 'brightness(1)' }
    ],
    {
      duration,
      easing: EASE_OUT_EXPO,
      fill: 'both'
    }
  )
}

/** Directional slide-in for tab / panel switches (LB/RB or click). */
export function animateTabSweep(el: Element | null | undefined, direction: -1 | 1 = 1, duration = 320): void {
  if (!el || typeof el.animate !== 'function') return
  const offsetX = direction * 28
  el.animate(
    [
      { opacity: 0, transform: `translate3d(${offsetX}px, 6px, 0) scale(0.985)` },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
    ],
    {
      duration,
      easing: EASE_OUT_EXPO,
      fill: 'both'
    }
  )
}

/** Staggered arcade reveal for child cards/rows inside a container. */
export function animateStaggerIn(
  container: Element | null | undefined,
  selector = '[data-anim-item]',
  options?: { staggerMs?: number, distanceX?: number, distanceY?: number, duration?: number }
): void {
  if (!container) return
  const items = Array.from(container.querySelectorAll(selector))
  if (items.length === 0) return

  const staggerMs = options?.staggerMs ?? 38
  const dx = options?.distanceX ?? 18
  const dy = options?.distanceY ?? 10
  const duration = options?.duration ?? 340

  items.forEach((item, idx) => {
    if (typeof item.animate !== 'function') return
    item.animate(
      [
        { opacity: 0, transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.96)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
      ],
      {
        duration,
        delay: Math.min(idx * staggerMs, 360),
        easing: EASE_SPRING,
        fill: 'both'
      }
    )
  })
}

/** Brief radial flash pulse on an accent overlay element. */
export function animatePulseFlash(el: Element | null | undefined, duration = 420): void {
  if (!el || typeof el.animate !== 'function') return
  el.animate(
    [
      { opacity: 0.72, transform: 'scale(0.96)' },
      { opacity: 0, transform: 'scale(1.06)' }
    ],
    {
      duration,
      easing: EASE_OUT_EXPO,
      fill: 'both'
    }
  )
}
