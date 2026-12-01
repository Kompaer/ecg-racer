// https://nuxt.com/docs/api/configuration/nuxt-config
const SERVER_DATA_RE = /[\\/]server[\\/]data([\\/]|$)/

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@tresjs/nuxt'],

  devtools: {
    enabled: true
  },

  ignore: [
    'server/data',
    'server/data/**'
  ],

  watchers: {
    chokidar: {
      ignored: [SERVER_DATA_RE]
    }
  },

  vite: {
    server: {
      watch: {
        ignored: [SERVER_DATA_RE, '**/server/data/**']
      }
    }
  },

  nitro: {
    experimental: {
      websocket: true
    },
    ignore: ['data/**'],
    watchOptions: {
      ignored: [SERVER_DATA_RE]
    }
  },

  css: ['~/assets/css/main.css'],

  devServer: {
    host: '0.0.0.0',
    port: 3700
  },

  routeRules: {
    '/': { prerender: true }
  },

  compatibilityDate: '2026-06-30',

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
