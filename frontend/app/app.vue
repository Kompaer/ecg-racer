<script setup lang="ts">
import { computed, ref } from "vue";
import { useAsyncData, useRoute } from "#imports";
import { useVaultAuth } from "~/composables/useVaultAuth";
import AdventVaultLanding from "~/components/Landing/AdventVaultLanding.client.vue";

const route = useRoute();
const { unlocked, pinLength, fetchAuthStatus, markUnlocked } = useVaultAuth();

await useAsyncData("ecg-vault-auth", () => fetchAuthStatus());

const showRevealBloom = ref(false);
const revealBloomFading = ref(false);

function handleVaultUnlocked() {
  showRevealBloom.value = true;
  revealBloomFading.value = false;
  markUnlocked();

  if (import.meta.client) {
    window.setTimeout(() => {
      revealBloomFading.value = true;
    }, 140);
    window.setTimeout(() => {
      showRevealBloom.value = false;
      revealBloomFading.value = false;
    }, 950);
  }
}

const isGameRoute = computed(
  () => route.path === "/" || route.path === "/test",
);

useHead({
  meta: [
    {
      name: "viewport",
      content:
        "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover",
    },
  ],
  link: [
    { rel: "icon", href: "/favicon.ico" },
    { rel: "preconnect", href: "https://fonts.googleapis.com" },
    { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" },
    {
      rel: "stylesheet",
      href: "https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,600;0,700;0,800;1,700;1,800&family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap",
    },
  ],
  htmlAttrs: {
    lang: "en",
    class: "dark",
  },
});

const title = "Super Marius Kart";
const description = "Multiplayer arcade kart racing.";

useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
});
</script>

<template>
  <UApp>
    <template v-if="!unlocked">
      <ClientOnly>
        <AdventVaultLanding
          :pin-length="pinLength"
          @unlocked="handleVaultUnlocked"
        />
        <template #fallback>
          <div
            class="flex h-dvh w-screen flex-col items-center justify-center gap-3 bg-[#070b15] text-amber-200"
          >
            <div
              class="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-[#121622]/85 px-4 py-1.5"
            >
              <span
                class="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-400 shadow-[0_0_10px_#f5b700]"
              />
              <span
                class="font-mono text-xs font-bold tracking-[0.22em] uppercase"
              >
                ECG Adventskalender • Türchen 7
              </span>
            </div>
            <p class="font-display text-xl font-bold tracking-widest uppercase">
              Tresor wird geladen...
            </p>
          </div>
        </template>
      </ClientOnly>
    </template>

    <template v-else>
      <div v-if="isGameRoute" class="min-h-screen bg-[#0e1015] text-stone-100">
        <NuxtPage />
      </div>

      <div v-else class="min-h-screen bg-[#0e1015] text-stone-100">
        <header
          class="sticky top-0 z-50 flex h-12 items-center justify-between border-b border-white/10 bg-[#12151c]/95 px-4 backdrop-blur"
        >
          <NuxtLink
            to="/"
            class="flex items-center gap-2.5 text-sm font-bold tracking-wide text-stone-100 hover:text-[#f5b700]"
          >
            <span class="checkered-accent inline-block h-4 w-4 rounded-xs" />
            <span
              class="font-display text-xl font-extrabold tracking-wider uppercase italic"
            >
              SUPER MARIUS <span class="text-[#f5b700]">KART</span>
            </span>
          </NuxtLink>

          <nav class="flex items-center gap-1.5">
            <NuxtLink
              to="/"
              class="rounded px-3 py-1 text-xs font-semibold tracking-wide text-stone-300 uppercase transition hover:bg-white/10 hover:text-white"
            >
              Back to Race
            </NuxtLink>
            <NuxtLink
              to="/editor"
              class="rounded px-3 py-1 text-xs font-semibold tracking-wide uppercase transition"
              :class="
                route.path === '/editor'
                  ? 'bg-[#f5b700] text-zinc-950'
                  : 'text-stone-300 hover:bg-white/10 hover:text-white'
              "
            >
              Track Editor
            </NuxtLink>
            <NuxtLink
              to="/car-editor"
              class="rounded px-3 py-1 text-xs font-semibold tracking-wide uppercase transition"
              :class="
                route.path === '/car-editor'
                  ? 'bg-[#f5b700] text-zinc-950'
                  : 'text-stone-300 hover:bg-white/10 hover:text-white'
              "
            >
              Kart Editor
            </NuxtLink>
          </nav>
        </header>

        <main>
          <NuxtPage />
        </main>
      </div>
    </template>

    <!-- Post-unlock golden-white reveal glow that smoothly dissolves into the game -->
    <div
      v-if="showRevealBloom"
      class="pointer-events-none fixed inset-0 z-[100] transition-opacity duration-700 ease-out"
      :style="{
        opacity: revealBloomFading ? 0 : 1,
        background:
          'radial-gradient(circle at center, #ffffff 0%, #fff4c2 45%, #f5b700 100%)',
      }"
    />
  </UApp>
</template>
