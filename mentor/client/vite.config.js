import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const backendTarget = 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/health': backendTarget,
      '/knowledge': backendTarget,
      '/auth': backendTarget,
      '/profile': backendTarget,
      '/chat': backendTarget,
    },
  },
});
