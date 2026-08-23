// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';

import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  adapter: cloudflare(),

  vite: {
    plugins: [tailwindcss()],

    // `heic-to` is three megabytes of libheif compiled to wasm, and it builds
    // its own worker from a source string at runtime. Vite's dev-time dep
    // optimiser cannot rewrite that and quietly emits nothing, so the dynamic
    // import 404s and HEIC uploads fail in dev while working perfectly in a
    // build. Leaving it out of the optimiser serves the file as it ships.
    optimizeDeps: {
      exclude: ['heic-to'],
    },
  },
});