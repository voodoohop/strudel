import { defineConfig } from 'vite'
import { resolve } from 'path'
import bundleAudioWorkletPlugin from 'vite-plugin-bundle-audioworklet'

export default defineConfig({
  plugins: [bundleAudioWorkletPlugin()],
  resolve: {
    alias: {
      '@strudel/codemirror': resolve(__dirname, '../../packages/codemirror/dist/index.mjs'),
      '@strudel/draw': resolve(__dirname, '../../packages/draw/dist/index.mjs'),
      '@strudel/soundfonts': resolve(__dirname, '../../packages/soundfonts/dist/index.mjs'),
      '@strudel/core': resolve(__dirname, '../../packages/core'),
      '@strudel/mini': resolve(__dirname, '../../packages/mini'),
      '@strudel/tonal': resolve(__dirname, '../../packages/tonal'),
      '@strudel/transpiler': resolve(__dirname, '../../packages/transpiler'),
      '@strudel/hydra': resolve(__dirname, '../../packages/hydra/hydra.mjs'),
      '@strudel/webaudio': resolve(__dirname, '../../packages/webaudio'),
    }
  },
  optimizeDeps: {
    include: ['nanostores']
  }
})
