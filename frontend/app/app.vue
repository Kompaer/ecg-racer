<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useAsyncData, useRequestURL, useRoute } from "#imports";
import { useVaultAuth } from "~/composables/useVaultAuth";
import { useUserSettings } from "~/composables/useUserSettings";
import { useAchievements } from "~/composables/useAchievements";
import AdventVaultLanding from "~/components/Landing/AdventVaultLanding.client.vue";
import AchievementToastStack from "~/components/Achievements/AchievementToastStack.client.vue";
import AchievementsModal from "~/components/Achievements/AchievementsModal.client.vue";

const route = useRoute();
const requestUrl = useRequestURL();
const { unlocked, pinLength, fetchAuthStatus, markUnlocked } = useVaultAuth();
useUserSettings();
const { ensureLoaded: ensureAchievementsLoaded } = useAchievements();

await useAsyncData("ecg-vault-auth", () => fetchAuthStatus());

if (import.meta.client) {
  watch(
    unlocked,
    (isUnlocked) => {
      if (isUnlocked) {
        void ensureAchievementsLoaded();
      }
    },
    { immediate: true },
  );
}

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
    {
      name: "robots",
      content: "noindex, nofollow, noarchive, nosnippet",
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
    lang: "de",
    class: "dark",
  },
});

const title = "Super Marius Kart";
const description = "Arcade Multiplayer Kart Racing – Universität Duisburg-Essen, Campus Duisburg";
const ogImageUrl = computed(() => `${requestUrl.origin}/og.png`);
const canonicalUrl = computed(() => `${requestUrl.origin}${route.fullPath}`);

useSeoMeta({
  title,
  description,
  robots: "noindex, nofollow, noarchive, nosnippet",
  ogSiteName: "Super Marius Kart",
  ogType: "website",
  ogLocale: "de_DE",
  ogTitle: title,
  ogDescription: description,
  ogImage: ogImageUrl,
  ogImageAlt: "Super Marius Kart – Campus Duisburg",
  ogUrl: canonicalUrl,
  twitterCard: "summary_large_image",
  twitterTitle: title,
  twitterDescription: description,
  twitterImage: ogImageUrl,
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
            class="flex h-dvh w-screen flex-col items-center justify-center gap-2 bg-[#090b1a] text-white"
          >
            <div
              class="bg-[#ffd60a] px-4 py-1 font-display -skew-x-10 text-5xl font-black tracking-tight text-[#090b1a] italic shadow-[6px_6px_0_#00539b]"
            >
              <span class="inline-block skew-x-10">LE</span>
            </div>
            <p
              class="mt-2 font-mono text-xs font-extrabold tracking-[0.3em] text-[#00e5ff] uppercase"
            >
              Campus Duisburg • UDE
            </p>
          </div>
        </template>
      </ClientOnly>
    </template>

    <template v-else>
      <div v-if="isGameRoute" class="min-h-screen bg-[#0b0e1f] text-white">
        <NuxtPage />
      </div>

      <div v-else class="min-h-screen bg-[#0b0e1f] text-white">
        <header
          class="sticky top-0 z-50 border-b-2 border-[#2b3663] bg-[#0e1228]"
        >
          <div class="party-rainbow-bar h-1 w-full" />
          <div class="flex h-12 items-center justify-between px-4">
            <NuxtLink
              to="/"
              class="flex items-center gap-2.5 text-sm font-bold tracking-wide text-white hover:text-[#ffd60a]"
            >
              <span class="checkered-accent inline-block h-4 w-4 border border-[#04060f]" />
              <span
                class="font-display text-xl font-black tracking-wider uppercase italic"
              >
                SUPER <span class="text-[#ffd60a]">MARIUS</span>
                <span class="ml-1 bg-[#ff2e63] px-1.5 py-0.5 text-base text-white">KART</span>
              </span>
            </NuxtLink>

            <nav class="flex items-center gap-1.5">
              <NuxtLink
                to="/"
                class="border-2 border-transparent px-3 py-1 text-xs font-extrabold tracking-wide text-slate-200 uppercase transition hover:border-[#00e5ff] hover:bg-[#172042] hover:text-white"
              >
                Back to Race
              </NuxtLink>
              <NuxtLink
                to="/editor"
                class="border-2 px-3 py-1 text-xs font-extrabold tracking-wide uppercase transition"
                :class="
                  route.path === '/editor'
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                    : 'border-transparent text-slate-200 hover:border-[#ffd60a] hover:bg-[#172042] hover:text-white'
                "
              >
                Track Editor
              </NuxtLink>
              <NuxtLink
                to="/car-editor"
                class="border-2 px-3 py-1 text-xs font-extrabold tracking-wide uppercase transition"
                :class="
                  route.path === '/car-editor'
                    ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[3px_3px_0_#04060f]'
                    : 'border-transparent text-slate-200 hover:border-[#ff2e63] hover:bg-[#172042] hover:text-white'
                "
              >
                Kart Editor
              </NuxtLink>
            </nav>
          </div>
        </header>

        <main>
          <NuxtPage />
        </main>
      </div>

      <ClientOnly>
        <AchievementToastStack />
        <AchievementsModal />
      </ClientOnly>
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
