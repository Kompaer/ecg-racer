// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  ssr: false,
  devServer: {
    port: 3456
  },
  modules: ['@tresjs/nuxt'],
  tres: {
    devtools: false,
    glsl: true,
  },
  app: {
    head: {
      title: 'SUPER TRES KART 3D — Arcade Racing',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no' },
        { name: 'description', content: '3D Arcade Kart Racing Game built with Nuxt 4, TresJS, and Rapier Physics' }
      ],
      link: [
        {
          rel: 'preconnect',
          href: 'https://fonts.googleapis.com'
        },
        {
          rel: 'preconnect',
          href: 'https://fonts.gstatic.com',
          crossorigin: ''
        },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Orbitron:wght@600;800;900&family=Inter:wght@400;600;700;800&display=swap'
        }
      ]
    }
  }
})
