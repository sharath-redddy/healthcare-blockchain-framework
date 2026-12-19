import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { app: path.resolve(__dirname, "index.html"), reviewer: path.resolve(__dirname, "reviewer.html") },
    },
  },
  root: __dirname,
  resolve: {
    preserveSymlinks: true,
  },
})
