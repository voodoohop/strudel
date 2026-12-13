import { defineConfig, loadEnv } from 'vite'
import { resolve } from 'path'
import bundleAudioWorkletPlugin from 'vite-plugin-bundle-audioworklet'

export default defineConfig(({ mode }) => ({
  plugins: [
    bundleAudioWorkletPlugin(),
    // Without an App Key, <polli-connect> still works; the consent screen then shows the hostname.
    !loadEnv(mode, __dirname).VITE_POLLI_APP_KEY && {
      name: 'drop-missing-app-key',
      transformIndexHtml: (html) => html.replace(/\s*app-key="%VITE_POLLI_APP_KEY%"/, ''),
    },
  ],
  resolve: {
    alias: {
      '@strudel/codemirror': resolve(__dirname, '../../packages/codemirror/dist/index.mjs'),
      '@strudel/draw': resolve(__dirname, '../../packages/draw/dist/index.mjs'),
      '@strudel/soundfonts': resolve(__dirname, '../../packages/soundfonts/dist/index.mjs'),
      '@strudel/core': resolve(__dirname, '../../packages/core'),
      '@strudel/mini': resolve(__dirname, '../../packages/mini'),
      '@strudel/tonal': resolve(__dirname, '../../packages/tonal'),
      '@strudel/transpiler': resolve(__dirname, '../../packages/transpiler'),
      '@strudel/webaudio': resolve(__dirname, '../../packages/webaudio'),
    }
  },
  optimizeDeps: {
    include: ['nanostores']
  }
}))
