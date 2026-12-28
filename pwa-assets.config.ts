import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

const background = '#0E141A'

// Los íconos que no admiten transparencia (Apple y maskable) llevan el fondo de la app, no blanco.
// El de Apple va sin margen: el dibujo ya trae el suyo y iOS solo redondea las puntas.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { ...minimal2023Preset.maskable.resizeOptions, background } },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { ...minimal2023Preset.apple.resizeOptions, background } },
  },
  images: ['public/icono.svg'],
})
