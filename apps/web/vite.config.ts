import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { '/api': process.env.API_ORIGIN ?? 'http://127.0.0.1:8787' },
  },
  // Inlined assets become data: URLs, which the CSP blocks for fonts.
  build: { target: 'es2023', chunkSizeWarningLimit: 1100, assetsInlineLimit: 0 },
});
