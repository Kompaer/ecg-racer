<script setup lang="ts">
import { computed } from 'vue'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import { PROP_DISGUISES } from '~/minigames/types'
import type { PropDisguiseId } from '~/minigames/types'

/**
 * Full-scale realistic campus prop disguises for Hiders in "Achtung! Security".
 *
 * Uses full-room-scale furniture (`/models/office_chair.glb` at 1.42x,
 * `/models/car_shelf_COMP.glb` at 2.25x, PC Monitor, Archive Box) rather than
 * tiny karts so hidden players genuinely blend into the office rooms!
 */
const props = withDefaults(
  defineProps<{
    disguise: PropDisguiseId
    locked?: boolean
    isLocalSelf?: boolean
  }>(),
  {
    locked: false,
    isLocalSelf: false
  }
)

const def = computed(() => PROP_DISGUISES.find(d => d.id === props.disguise) ?? PROP_DISGUISES[0]!)
</script>

<template>
  <TresGroup>
    <!-- 1. Full-Scale Office Chair (matches room decoy chairs 1:1!) -->
    <TresGroup
      v-if="disguise === 'office_chair'"
      :scale="[def.worldScale, def.worldScale, def.worldScale]"
    >
      <CourseEditorGltfModel
        src="/models/office_chair.glb"
        fallback-color="#2563eb"
      />
    </TresGroup>

    <!-- 2. Full-Scale Campus Filing Shelf -->
    <TresGroup
      v-else-if="disguise === 'shelf'"
      :scale="[def.worldScale, def.worldScale, def.worldScale]"
    >
      <CourseEditorGltfModel
        src="/models/car_shelf_COMP.glb"
        fallback-color="#854d0e"
      />
    </TresGroup>

    <!-- 3. Full-Scale PC Monitor + Stand + Keyboard -->
    <TresGroup v-else-if="disguise === 'pc_monitor'">
      <!-- Base Stand -->
      <TresMesh
        :position="[0, 0.04, 0]"
        cast-shadow
        receive-shadow
      >
        <TresBoxGeometry :args="[0.42, 0.06, 0.32]" />
        <TresMeshStandardMaterial color="#1e293b" />
      </TresMesh>
      <!-- Neck -->
      <TresMesh
        :position="[0, 0.26, 0.06]"
        cast-shadow
      >
        <TresBoxGeometry :args="[0.1, 0.42, 0.08]" />
        <TresMeshStandardMaterial color="#334155" />
      </TresMesh>
      <!-- Monitor Bezel -->
      <TresMesh
        :position="[0, 0.62, 0]"
        cast-shadow
        receive-shadow
      >
        <TresBoxGeometry :args="[0.95, 0.58, 0.09]" />
        <TresMeshStandardMaterial color="#0f172a" />
      </TresMesh>
      <!-- Subtle Screen Glow -->
      <TresMesh :position="[0, 0.62, -0.048]">
        <TresPlaneGeometry :args="[0.86, 0.48]" />
        <TresMeshStandardMaterial
          color="#0284c7"
          emissive="#0369a1"
          :emissive-intensity="0.45"
        />
      </TresMesh>
      <!-- Keyboard -->
      <TresMesh
        :position="[0, 0.03, -0.34]"
        cast-shadow
      >
        <TresBoxGeometry :args="[0.52, 0.04, 0.18]" />
        <TresMeshStandardMaterial color="#1e293b" />
      </TresMesh>
    </TresGroup>

    <!-- 4. Full-Scale Campus Archive Box -->
    <TresGroup v-else>
      <TresMesh
        :position="[0, 0.45, 0]"
        cast-shadow
        receive-shadow
      >
        <TresBoxGeometry :args="[0.9, 0.9, 0.9]" />
        <TresMeshStandardMaterial
          color="#c29b61"
          :roughness="0.88"
        />
      </TresMesh>
      <!-- Packing Tape Stripe -->
      <TresMesh :position="[0, 0.905, 0]">
        <TresBoxGeometry :args="[0.92, 0.015, 0.16]" />
        <TresMeshStandardMaterial color="#eab308" />
      </TresMesh>
      <!-- UDE Archive Label -->
      <TresMesh :position="[0, 0.56, -0.455]">
        <TresPlaneGeometry :args="[0.42, 0.22]" />
        <TresMeshStandardMaterial color="#f8fafc" />
      </TresMesh>
    </TresGroup>

    <!-- Lock Indicator Ring (ONLY visible to the hider themselves so Security gets ZERO giveaways!) -->
    <TresMesh
      v-if="isLocalSelf && locked"
      :position="[0, 0.04, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[0.66, 0.82, 24]" />
      <TresMeshBasicMaterial
        color="#4ade80"
        transparent
        :opacity="0.72"
      />
    </TresMesh>
  </TresGroup>
</template>
