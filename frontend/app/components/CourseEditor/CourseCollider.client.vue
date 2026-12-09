<script setup lang="ts">
import { watch, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useRapierContext } from '@tresjs/rapier'
import { loadGltf } from '~/utils/gltfCache'
import CourseEditorGltfModel from './GltfModel.client.vue'
import type { CourseColliderEntry } from '~/types/course'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'

const props = defineProps<{
  collider: CourseColliderEntry
  showWireframe?: boolean
}>()

const emit = defineEmits<{
  rapierReady: [ctx: RapierCameraQueryContext]
  colliderReady: [colliderId: string]
}>()

const { rapier, world } = useRapierContext()

watch(
  [rapier, world],
  ([r, w]) => {
    if (r && w) {
      emit('rapierReady', {
        rapier: r as RapierCameraQueryContext['rapier'],
        world: w as RapierCameraQueryContext['world']
      })
    }
  },
  { immediate: true }
)

let createdBody: { handle: number } | null = null
let buildToken = 0

function removeCurrentBody() {
  if (createdBody && world.value) {
    try {
      const rb = world.value.getRigidBody(createdBody.handle)
      if (rb) {
        world.value.removeRigidBody(rb)
      }
    } catch {
      // World already disposed
    }
  }
  createdBody = null
}

async function buildCollider() {
  removeCurrentBody()
  const RAPIER = rapier.value
  const w = world.value
  if (!RAPIER || !w) return

  const col = props.collider
  const [px, py, pz] = col.transform.pos
  const [qx, qy, qz, qw] = col.transform.rot
  const sx = Math.max(0.05, Math.abs(col.transform.scale[0]))
  const sy = Math.max(0.05, Math.abs(col.transform.scale[1]))
  const sz = Math.max(0.05, Math.abs(col.transform.scale[2]))

  const token = ++buildToken
  const bodyDesc = RAPIER.RigidBodyDesc.fixed()
    .setTranslation(px, py, pz)
    .setRotation({ x: qx, y: qy, z: qz, w: qw })

  if (col.type === 'mesh' && col.file && col.file.trim()) {
    try {
      const gltf = await loadGltf(col.file.trim())
      if (token !== buildToken || !world.value) return

      const rb = world.value.createRigidBody(bodyDesc)
      createdBody = { handle: rb.handle }

      gltf.scene.updateMatrixWorld(true)
      const rootInverse = new THREE.Matrix4().copy(gltf.scene.matrixWorld).invert()
      const scaleMatrix = new THREE.Matrix4().makeScale(sx, sy, sz)
      const vertex = new THREE.Vector3()

      gltf.scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || !child.geometry) return
        const geom = child.geometry as THREE.BufferGeometry
        const posAttr = geom.attributes.position
        if (!posAttr) return

        const localMat = new THREE.Matrix4()
          .copy(scaleMatrix)
          .multiply(rootInverse)
          .multiply(child.matrixWorld)

        const vertices = new Float32Array(posAttr.count * 3)
        for (let i = 0; i < posAttr.count; i++) {
          vertex.fromBufferAttribute(posAttr, i).applyMatrix4(localMat)
          vertices[i * 3] = vertex.x
          vertices[i * 3 + 1] = vertex.y
          vertices[i * 3 + 2] = vertex.z
        }

        let indices: Uint32Array
        if (geom.index) {
          indices = new Uint32Array(geom.index.array)
        } else {
          indices = new Uint32Array(posAttr.count)
          for (let i = 0; i < posAttr.count; i++) indices[i] = i
        }

        if (localMat.determinant() < 0) {
          for (let i = 0; i + 2 < indices.length; i += 3) {
            const tmp = indices[i + 1]!
            indices[i + 1] = indices[i + 2]!
            indices[i + 2] = tmp
          }
        }

        const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
          .setFriction(0)
          .setRestitution(col.physics.restitution || 0)
        world.value.createCollider(desc, rb)
      })
      emit('colliderReady', col.id)
      return
    } catch (err) {
      console.warn('Fallback to cuboid for mesh collider:', err)
    }
  }

  if (token !== buildToken || !world.value) return
  const rb = world.value.createRigidBody(bodyDesc)
  createdBody = { handle: rb.handle }

  let desc
  if (col.type === 'sphere') {
    desc = RAPIER.ColliderDesc.ball(sx * 0.5)
  } else if (col.type === 'cylinder') {
    desc = RAPIER.ColliderDesc.cylinder(sy * 0.5, sx * 0.5)
  } else if (col.type === 'capsule') {
    desc = RAPIER.ColliderDesc.capsule(sy * 0.25, sx * 0.35)
  } else {
    desc = RAPIER.ColliderDesc.cuboid(sx * 0.5, sy * 0.5, sz * 0.5)
  }

  desc.setFriction(0).setRestitution(col.physics.restitution || 0)
  world.value.createCollider(desc, rb)
  emit('colliderReady', col.id)
}

watch(
  () => [
    props.collider.type,
    props.collider.file,
    ...props.collider.transform.pos,
    ...props.collider.transform.rot,
    ...props.collider.transform.scale,
    props.collider.physics.restitution
  ],
  () => {
    void buildCollider()
  },
  { immediate: true }
)

onUnmounted(() => {
  buildToken++
  removeCurrentBody()
})
</script>

<template>
  <TresGroup
    v-if="showWireframe"
    :position="collider.transform.pos"
    :quaternion="collider.transform.rot"
    :scale="collider.transform.scale"
  >
    <CourseEditorGltfModel
      v-if="collider.type === 'mesh' && collider.file"
      :src="collider.file"
      fallback-color="#22c55e"
      wireframe
    />
    <TresMesh v-else>
      <TresSphereGeometry
        v-if="collider.type === 'sphere'"
        :args="[0.5, 16, 16]"
      />
      <TresCylinderGeometry
        v-else-if="collider.type === 'cylinder'"
        :args="[0.5, 0.5, 1, 16]"
      />
      <TresCapsuleGeometry
        v-else-if="collider.type === 'capsule'"
        :args="[0.35, 0.5, 8, 16]"
      />
      <TresBoxGeometry
        v-else
        :args="[1, 1, 1]"
      />
      <TresMeshBasicMaterial
        color="#22c55e"
        wireframe
        transparent
        :opacity="0.3"
      />
    </TresMesh>
  </TresGroup>
</template>
