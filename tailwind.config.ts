import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ground: '#0E141A',
        surface: '#16202A',
        surface2: '#1E2935',
        line: '#2A3746',
        fg: '#E9EEF3',
        muted: '#9AA8B6',
        accent: '#5B9BFF',
        onaccent: '#08111F',
        power: '#F2A93B',
        powerbg: '#2E2414',
        done: '#45C28A',
        donebg: '#13281F',
        warn: '#FFB4A8',
        warnbg: '#33191A',
        // tonos de apoyo que usan las pantallas aprobadas además de los tokens base
        bar: '#121A22',
        line2: '#3A4858',
        soft: '#C9D3DD',
        powerline: '#4A3A1E',
        powerdash: '#6B5530',
        powersoft: '#E3CBA6',
        powermuted: '#D9B27A',
      },
      fontFamily: {
        sans: ['Barlow', 'system-ui', 'sans-serif'],
        display: ['"Barlow Condensed"', 'Barlow', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config
