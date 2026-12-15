import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) {
            return id.endsWith('/three.core.js') ? 'three-core' : 'three';
          }
          if (id.includes('/node_modules/tone/')) return 'tone';
        },
      },
    },
  },
});
