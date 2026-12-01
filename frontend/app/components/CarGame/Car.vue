<template>
  <RigidBody collider="ball" :restitution="0.5" ref="rigidCubeRef">
    <TresMesh :position="[0, 8, 0]" @click="jumpCube">
      <TresBoxGeometry />
      <TresMeshNormalMaterial />
    </TresMesh>
  </RigidBody>
</template>

<script lang="ts" setup>
import { useMagicKeys } from "@vueuse/core";
import { useLoop } from "@tresjs/core";
import * as THREE from "three";
const { onBeforeRender, onRender } = useLoop();

const rigidCubeRef = shallowRef(null);
const { w, a, s, d, space } = useMagicKeys();

const jumpCube = () => {
  if (rigidCubeRef.value) {
    rigidCubeRef.value.instance.applyImpulse({ x: 0, y: 15, z: 0 }, true);
  }
};

const maxSpeed = 15;
const turnSpeed = 2.5;

onBeforeRender(() => {
  // The underlying Rapier body is exposed on the `.instance` property
  const body = rigidCubeRef.value?.instance;
  if (!body) return;

  // Calculate desired movement vector
  let x = 0;
  let z = 0;

  const currentRot = body.rotation();
  const quaternion = new THREE.Quaternion(
    currentRot.x,
    currentRot.y,
    currentRot.z,
    currentRot.w,
  );
  const forwardVector = new THREE.Vector3(0, 0, -1);
  forwardVector.applyQuaternion(quaternion);
  let currentSpeed = 0;
  if (w?.value) currentSpeed = maxSpeed;
  if (s?.value) currentSpeed = -maxSpeed;

  const targetVelocity = forwardVector.multiplyScalar(currentSpeed);
  const currentVel = body.linvel();

  body.setLinvel(
    {
      x: targetVelocity.x,
      y: currentVel.y,
      z: targetVelocity.z,
    },
    true,
  );

  let currentTurnSpeed = 0;
  if (a?.value) currentTurnSpeed = turnSpeed; // Turn Left
  if (d?.value) currentTurnSpeed = -turnSpeed;

  if (currentSpeed === 0) {
    currentTurnSpeed = 0;
  }

  // Apply the new velocity. The 'true' parameter wakes the body up if it was sleeping.
  body.setAngvel({ x: 0, y: currentTurnSpeed, z: 0 }, true);
});
</script>
