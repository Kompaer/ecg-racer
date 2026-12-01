<template>
  <div>
    <!-- The ClientOnly boundary completely stops Nuxt from trying to hydrate the 3D scene -->
    <ClientOnly fallback-tag="div" fallback="Loading Engine...">
      <TresCanvas shadows window-size>
        <Suspense>
          <CarGameNetworkCar />
        </Suspense>
      </TresCanvas>
    </ClientOnly>
  </div>
</template>

<script lang="ts" setup></script>
