/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B1120',
        slatecard: '#161E2E',
        slateinput: '#1E293B',
        slateborder: '#263147',
        coral: '#FF5A36',
        coralhover: '#E04826',
        electric: '#22D3EE',
        drafting: '#6366F1',
        voting: '#F59E0B',
        locked: '#10B981',
        conflict: '#EF4444'
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace']
      }
    }
  },
  plugins: []
};
