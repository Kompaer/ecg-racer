<script setup lang="ts">
import { ref } from 'vue'
import { useLoop } from '#imports'
import type { AnyMinigameState, Vec3 } from '~/minigames/types'

/**
 * Renders all mode-specific 3D world props & beacons inside the minigame scene:
 *  - Workday Begins: Glowing PC Workplaces + occupancy claim rings
 *  - Achtung! Security: Expanding cyan sonar squeak rings from hidden props
 *  - HiWi des Monats: Sleek rotating 3D Apple Vision Pro + tall Prof-Büro beacon
 *  - ECTS-Jagd: Spinning silver (1) & gold (3) ECTS coins + 2× Bafög Hotspot beam
 *  - Prüfungsamt: Floating golden Bachelorarbeit-USB-Stick + Open/Mittagspause pillar
 *  - LE-Foyer Sumo: Shrinking neon Brandschutz-Sperrzone cylinder wall
 */
export interface MinigameKoBurst {
  id: string
  pos: Vec3
  createdAtMs: number
}

const props = withDefaults(
  defineProps<{
    state: AnyMinigameState
    /** Optional world position of active carrier (Apple Vision Pro) to float item above them. */
    carrierWorldPos?: Vec3 | null
    /** Active 3D Ring-Out / K.O. neon explosion bursts (LE-Foyer Sumo). */
    koBursts?: MinigameKoBurst[]
  }>(),
  {
    carrierWorldPos: null,
    koBursts: () => []
  }
)

const spinAngle = ref(0)
const pulse = ref(0)
const nowPerf = ref(0)

const { onBeforeRender } = useLoop()
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  spinAngle.value += dt * 2.4
  pulse.value = (pulse.value + dt * 3.2) % (Math.PI * 2)
  nowPerf.value = performance.now()
})

function burstProgress(b: MinigameKoBurst): number {
  return Math.min(1, Math.max(0, (nowPerf.value - b.createdAtMs) / 1400))
}
</script>

<template>
  <!-- 1. WORKDAY BEGINS: Glowing PC Workplaces -->
  <TresGroup v-if="state.kind === 'workday_begins'">
    <TresGroup
      v-for="desk in state.desks"
      :key="desk.id"
      :position="desk.pos"
    >
      <!-- Neon Floor Claim Ring -->
      <TresMesh
        :position="[0, 0.05, 0]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresRingGeometry :args="[desk.radius - 0.35, desk.radius, 32]" />
        <TresMeshBasicMaterial
          :color="desk.occupantId ? '#4ade80' : '#00e5ff'"
          transparent
          :opacity="0.88"
        />
      </TresMesh>
      <!-- Soft Beacon Column -->
      <TresMesh :position="[0, 2.6, 0]">
        <TresCylinderGeometry :args="[desk.radius * 0.72, desk.radius * 0.85, 5.2, 24, 1, true]" />
        <TresMeshBasicMaterial
          :color="desk.occupantId ? '#4ade80' : '#00e5ff'"
          transparent
          :opacity="0.16 + Math.sin(pulse) * 0.05"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
      <!-- 3D PC Workplace Desk + Glowing Monitor -->
      <TresMesh
        :position="[0, 0.45, 0]"
        cast-shadow
      >
        <TresBoxGeometry :args="[1.5, 0.85, 0.85]" />
        <TresMeshStandardMaterial color="#1e293b" />
      </TresMesh>
      <TresMesh :position="[0, 1.18, 0]">
        <TresBoxGeometry :args="[1.1, 0.62, 0.1]" />
        <TresMeshStandardMaterial
          :color="desk.occupantId ? '#4ade80' : '#00e5ff'"
          :emissive="desk.occupantId ? '#22c55e' : '#00e5ff'"
          :emissive-intensity="0.95"
        />
      </TresMesh>
    </TresGroup>
  </TresGroup>

  <!-- 2. ACHTUNG! SECURITY: Expanding Sonar Squeak Pings -->
  <TresGroup v-else-if="state.kind === 'achtung_security'">
    <TresGroup
      v-for="ping in state.sonarPings"
      :key="ping.id"
      :position="[ping.pos[0], ping.pos[1] + 0.2, ping.pos[2]]"
    >
      <TresMesh :rotation="[-Math.PI / 2, 0, 0]">
        <TresRingGeometry :args="[1.1 + Math.sin(pulse) * 0.45, 1.55 + Math.sin(pulse) * 0.45, 28]" />
        <TresMeshBasicMaterial
          color="#00e5ff"
          transparent
          :opacity="0.75"
          :side="2"
        />
      </TresMesh>
      <TresMesh :position="[0, 1.8, 0]">
        <TresCylinderGeometry :args="[0.18, 0.55, 3.6, 16, 1, true]" />
        <TresMeshBasicMaterial
          color="#00e5ff"
          transparent
          :opacity="0.28"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
    </TresGroup>
  </TresGroup>

  <!-- 3. HIWI DES MONATS: Apple Vision Pro Headset + Prof-Büro Delivery Beacon -->
  <TresGroup v-else-if="state.kind === 'hiwi_delivery'">
    <!-- Floating 3D Apple Vision Pro (either on pickup pedestal OR above carrier!) -->
    <TresGroup
      :position="
        state.carrierId && carrierWorldPos
          ? [carrierWorldPos[0], carrierWorldPos[1] + 2.35 + Math.sin(pulse) * 0.14, carrierWorldPos[2]]
          : [state.pickupPos[0], state.pickupPos[1] + 1.25 + Math.sin(pulse) * 0.22, state.pickupPos[2]]
      "
      :rotation="[0, spinAngle, 0]"
    >
      <!-- Curved Glossy Glass Visor -->
      <TresMesh cast-shadow>
        <TresBoxGeometry :args="[1.05, 0.46, 0.36]" />
        <TresMeshStandardMaterial
          color="#0f172a"
          :metalness="0.88"
          :roughness="0.12"
          emissive="#38bdf8"
          :emissive-intensity="0.45"
        />
      </TresMesh>
      <!-- Brushed Aluminum Rim -->
      <TresMesh :position="[0, 0, 0.04]">
        <TresBoxGeometry :args="[1.12, 0.52, 0.24]" />
        <TresMeshStandardMaterial
          color="#e2e8f0"
          :metalness="0.9"
          :roughness="0.22"
        />
      </TresMesh>
      <!-- Knitted Solo Knit Band Strap -->
      <TresMesh
        :position="[0, 0, 0.34]"
        :rotation="[Math.PI / 2, 0, 0]"
      >
        <TresTorusGeometry :args="[0.42, 0.08, 10, 24, Math.PI]" />
        <TresMeshStandardMaterial color="#cbd5e1" />
      </TresMesh>
      <TresPointLight
        color="#38bdf8"
        :intensity="2.5"
        :distance="6"
      />
    </TresGroup>

    <!-- Pickup Pedestal Ring (when uncarried) -->
    <TresGroup
      v-if="!state.carrierId"
      :position="state.pickupPos"
    >
      <TresMesh
        :position="[0, 0.06, 0]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresRingGeometry :args="[1.6, 2.2, 32]" />
        <TresMeshBasicMaterial
          color="#38bdf8"
          transparent
          :opacity="0.85"
        />
      </TresMesh>
      <TresMesh :position="[0, 3.0, 0]">
        <TresCylinderGeometry :args="[0.85, 1.4, 6.0, 20, 1, true]" />
        <TresMeshBasicMaterial
          color="#38bdf8"
          transparent
          :opacity="0.2"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
    </TresGroup>

    <!-- Prof-Büro Sprechstunde Beacon (Green when OPEN, Red during Im Meeting!) -->
    <TresGroup :position="state.officePos">
      <TresMesh
        :position="[0, 0.06, 0]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresRingGeometry :args="[state.officeRadius - 0.45, state.officeRadius, 32]" />
        <TresMeshBasicMaterial
          :color="state.officeOpen ? '#4ade80' : '#ff2e63'"
          transparent
          :opacity="0.92"
        />
      </TresMesh>
      <TresMesh :position="[0, 4.0, 0]">
        <TresCylinderGeometry :args="[1.5, state.officeRadius * 0.85, 8.0, 24, 1, true]" />
        <TresMeshBasicMaterial
          :color="state.officeOpen ? '#4ade80' : '#ff2e63'"
          transparent
          :opacity="state.officeOpen ? (0.26 + Math.sin(pulse) * 0.06) : 0.12"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
    </TresGroup>
  </TresGroup>

  <!-- 4. ECTS-JAGD: Spinning Silver (1) & Gold (3) Credits + 2× Bafög Hotspot -->
  <TresGroup v-else-if="state.kind === 'ects_jagd'">
    <!-- 2× Bafög-Nachweis Hotspot Zone -->
    <TresGroup
      v-if="state.hotspotCenter"
      :position="state.hotspotCenter"
    >
      <TresMesh
        :position="[0, 0.05, 0]"
        :rotation="[-Math.PI / 2, 0, 0]"
      >
        <TresRingGeometry :args="[state.hotspotRadius - 0.4, state.hotspotRadius, 36]" />
        <TresMeshBasicMaterial
          color="#a855f7"
          transparent
          :opacity="0.82"
        />
      </TresMesh>
      <TresMesh :position="[0, 3.4, 0]">
        <TresCylinderGeometry :args="[state.hotspotRadius * 0.78, state.hotspotRadius * 0.92, 6.8, 28, 1, true]" />
        <TresMeshBasicMaterial
          color="#a855f7"
          transparent
          :opacity="0.14 + Math.sin(pulse) * 0.04"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
    </TresGroup>

    <!-- Spinning ECTS Coins -->
    <TresGroup
      v-for="tok in state.tokens"
      :key="tok.id"
      :position="[tok.pos[0], tok.pos[1] + Math.sin(pulse + tok.pos[0]) * 0.16, tok.pos[2]]"
      :rotation="[0, spinAngle * (tok.value === 3 ? 1.45 : 1), 0]"
    >
      <TresMesh
        :rotation="[Math.PI / 2, 0, 0]"
        cast-shadow
      >
        <TresCylinderGeometry
          :args="[tok.value === 3 ? 0.62 : 0.44, tok.value === 3 ? 0.62 : 0.44, 0.14, 18]"
        />
        <TresMeshStandardMaterial
          :color="tok.value === 3 ? '#ffd60a' : '#e2e8f0'"
          :emissive="tok.value === 3 ? '#f59e0b' : '#38bdf8'"
          :emissive-intensity="tok.value === 3 ? 0.7 : 0.35"
          :metalness="0.82"
          :roughness="0.2"
        />
      </TresMesh>
    </TresGroup>
  </TresGroup>

  <!-- 5. LE-FOYER SUMO: Shrinking Neon Brandschutz-Sperrzone Ring -->
  <TresGroup
    v-else-if="state.kind === 'le_sumo'"
    :position="state.ringCenter"
  >
    <!-- Crisp Neon Floor Ring -->
    <TresMesh
      :position="[0, 0.06, 0]"
      :rotation="[-Math.PI / 2, 0, 0]"
    >
      <TresRingGeometry :args="[Math.max(0.5, state.ringRadius - 0.35), state.ringRadius, 48]" />
      <TresMeshBasicMaterial
        color="#ff2e63"
        transparent
        :opacity="0.95"
      />
    </TresMesh>
    <!-- Translucent Holographic Energy Curtain Wall -->
    <TresMesh :position="[0, 1.4, 0]">
      <TresCylinderGeometry :args="[state.ringRadius, state.ringRadius, 2.8, 48, 1, true]" />
      <TresMeshBasicMaterial
        color="#ff2e63"
        transparent
        :opacity="0.22 + Math.sin(pulse) * 0.05"
        :side="2"
        :depth-write="false"
      />
    </TresMesh>
  </TresGroup>

  <!-- 6. DRAMATIC 3D RING-OUT / K.O. NEON EXPLOSION BURSTS -->
  <TresGroup v-if="koBursts && koBursts.length > 0">
    <TresGroup
      v-for="b in koBursts"
      :key="b.id"
      :position="b.pos"
    >
      <!-- Expanding Shockwave Ring -->
      <TresMesh
        :rotation="[-Math.PI / 2, 0, 0]"
        :scale="[1 + burstProgress(b) * 8.5, 1 + burstProgress(b) * 8.5, 1]"
      >
        <TresRingGeometry :args="[0.55, 1.0, 32]" />
        <TresMeshBasicMaterial
          color="#ffd60a"
          transparent
          :opacity="Math.max(0, (1 - burstProgress(b)) * 0.95)"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
      <!-- Skyward Smash-Style KO Beam -->
      <TresMesh
        :position="[0, 10, 0]"
        :scale="[Math.max(0.15, 1.4 - burstProgress(b) * 1.15), 1, Math.max(0.15, 1.4 - burstProgress(b) * 1.15)]"
      >
        <TresCylinderGeometry :args="[1.1, 2.4, 24, 20, 1, true]" />
        <TresMeshBasicMaterial
          color="#ff2e63"
          transparent
          :opacity="Math.max(0, (1 - burstProgress(b)) * 0.72)"
          :side="2"
          :depth-write="false"
        />
      </TresMesh>
      <!-- Spinning Impact Core Flash -->
      <TresMesh
        :rotation="[spinAngle * 2.5, spinAngle * 3.1, 0]"
        :scale="[0.8 + burstProgress(b) * 3.2, 0.8 + burstProgress(b) * 3.2, 0.8 + burstProgress(b) * 3.2]"
      >
        <TresOctahedronGeometry :args="[0.9, 0]" />
        <TresMeshBasicMaterial
          color="#ffffff"
          wireframe
          transparent
          :opacity="Math.max(0, (1 - burstProgress(b)) * 0.9)"
        />
      </TresMesh>
      <TresPointLight
        color="#ff2e63"
        :intensity="Math.max(0, (1 - burstProgress(b)) * 8)"
        :distance="18"
      />
    </TresGroup>
  </TresGroup>
</template>
