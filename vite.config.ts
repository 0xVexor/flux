import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    __FLUX_STORE_BUILD__: JSON.stringify(process.env.FLUX_STORE_BUILD === '1'),
  },
  build: {
    outDir: process.env.FLUX_OUT_DIR || 'dist',
    rollupOptions: {
      input: { manager: 'manager.html', popup: 'popup.html', offscreen: 'offscreen.html' },
    },
  },
  worker: { format: 'es' },
});
