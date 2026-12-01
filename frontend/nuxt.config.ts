// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxt/ui", "@tresjs/nuxt"],

  devtools: {
    enabled: true,
  },

  nitro: {
    experimental: {
      websocket: true,
    },
  },

  css: ["~/assets/css/main.css"],

  devServer: { port: 3700 },

  routeRules: {
    "/": { prerender: true },
  },

  compatibilityDate: "2026-06-30",

  eslint: {
    config: {
      stylistic: {
        commaDangle: "never",
        braceStyle: "1tbs",
      },
    },
  },
});
