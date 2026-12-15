import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/three/')) {
            return normalized.endsWith('/three.core.js')
              ? 'three-core'
              : 'three';
          }
          if (normalized.includes('/node_modules/tone/')) return 'tone';
        },
      },
    },
  },
});
