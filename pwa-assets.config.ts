import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

const background = '#0E141A'

// The icons that do not allow transparency (Apple and maskable) get the app's background, not white.
// The Apple one has no padding: the drawing already has its own and iOS only rounds the corners.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { ...minimal2023Preset.maskable.resizeOptions, background } },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { ...minimal2023Preset.apple.resizeOptions, background } },
  },
  images: ['public/icono.svg'],
})
