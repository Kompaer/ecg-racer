<template>
  <RigidBody collider="ball" :restitution="0.5" ref="rigidCubeRef">
    <TresMesh :position="[0, 8, 0]" @click="jumpCube">
      <TresSphereGeometry />
      <TresMeshNormalMaterial />
    </TresMesh>
  </RigidBody>
</template>

<script lang="ts" setup>
import { useMagicKeys } from "@vueuse/core";
import { useLoop } from "@tresjs/core";
const { onBeforeRender, onRender } = useLoop();

const rigidCubeRef = shallowRef(null);
const { w, a, s, d, space } = useMagicKeys();

const jumpCube = () => {
  if (rigidCubeRef.value) {
    rigidCubeRef.value.instance.applyImpulse({ x: 0, y: 15, z: 0 }, true);
  }
};

const speed = 5;
const jumpForce = 5;

onBeforeRender(() => {
  // The underlying Rapier body is exposed on the `.instance` property
  const body = rigidCubeRef.value?.instance;
  if (!body) return;

  // Calculate desired movement vector
  let x = 0;
  let z = 0;

  if (w?.value) z -= speed;
  if (s?.value) z += speed;
  if (a?.value) x -= speed;
  if (d?.value) x += speed;

  // Get current velocity so we don't overwrite the Y-axis (gravity/falling)
  const currentVel = body.linvel();

  // Apply the new velocity. The 'true' parameter wakes the body up if it was sleeping.
  body.setLinvel({ x, y: currentVel.y, z }, true);

  // Optional: Simple jump (only allow if falling velocity is near zero)
  if (space?.value && Math.abs(currentVel.y) < 0.1) {
    body.applyImpulse({ x: 0, y: jumpForce, z: 0 }, true);
  }
});
</script>
