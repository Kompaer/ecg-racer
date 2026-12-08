<script setup lang="ts">
import { inject, watch, onUnmounted } from 'vue'
import { useRapierContext, bodyContextInjectionKey } from '@tresjs/rapier'

/**
 * Reliable parent-relative sphere collider for karts, remote players, and AI bots.
 *
 * Works around an upstream `@tresjs/rapier` `<BallCollider>` bug where any prop update
 * (including inline `:position="[0, r, 0]"` array re-creation on parent re-renders)
 * calls world-space `collider.setTranslation(...)` instead of `setTranslationWrtParent(...)`,
 * detaching the sphere collider to world origin `(0, r, 0)` and allowing karts to drive
 * through walls or explode into the ceiling.
 */
const props = withDefaults(
  defineProps<{
    radius: number
    friction?: number
    restitution?: number
  }>(),
  {
    friction: 0,
    restitution: 0
  }
)

const { rapier, world } = useRapierContext()
const bodyContext = inject(bodyContextInjectionKey, undefined)

interface RapierColliderLike {
  isValid: () => boolean
  setShape: (shape: unknown) => void
  setTranslationWrtParent: (pos: { x: number, y: number, z: number }) => void
  setFriction: (v: number) => void
  setRestitution: (v: number) => void
}

let activeCollider: RapierColliderLike | null = null

function removeCollider() {
  if (activeCollider && world.value) {
    try {
      if (activeCollider.isValid()) {
        world.value.removeCollider(activeCollider as never, false)
      }
    } catch {
      // Rapier world may already be disposed during unmount
    }
  }
  activeCollider = null
}

function ensureCollider() {
  const RAPIER = rapier.value
  const w = world.value
  const rb = bodyContext?.value?.rigidBody
  if (!RAPIER || !w || !rb) return

  const r = Math.max(0.25, Number(props.radius) || 0.58)

  if (!activeCollider || !activeCollider.isValid()) {
    const desc = RAPIER.ColliderDesc.ball(r)
      .setTranslation(0, r, 0)
      .setFriction(props.friction)
      .setRestitution(props.restitution)
    activeCollider = w.createCollider(desc, rb) as unknown as RapierColliderLike
    return
  }

  // Update existing collider safely using parent-relative translation!
  const shapeDesc = RAPIER.ColliderDesc.ball(r)
  activeCollider.setShape(shapeDesc.shape)
  activeCollider.setTranslationWrtParent({ x: 0, y: r, z: 0 })
  activeCollider.setFriction(props.friction)
  activeCollider.setRestitution(props.restitution)
}

watch(
  [
    rapier,
    world,
    () => bodyContext?.value?.rigidBody ?? null,
    () => props.radius,
    () => props.friction,
    () => props.restitution
  ],
  () => {
    ensureCollider()
  },
  { immediate: true }
)

onUnmounted(() => {
  removeCollider()
})
</script>

<template>
  <slot />
</template>
