import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3050,
    proxy: {
      "/api": {
        target: "http://localhost:8050",
        changeOrigin: true,
      },
    },
  },
})
