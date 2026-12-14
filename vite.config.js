import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    // If 5180 is busy, Vite moves to 5181, 5182... and prints the URL.
    strictPort: false,
    proxy: {
      '/api': `http://127.0.0.1:${process.env.API_PORT || 8787}`,
    },
  },
})
