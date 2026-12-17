import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // `npm run build:preview` : aperçu autonome (API simulée, chemins relatifs)
  // `npm run build:standalone` : version gratuite pour GitHub Pages (chemins relatifs)
  base: mode === 'preview' || mode === 'standalone' ? './' : '/',
  build:
    mode === 'preview' ? { outDir: 'dist-preview', emptyOutDir: true } : mode === 'standalone' ? { outDir: 'dist-standalone', emptyOutDir: true } : undefined,
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': 'http://localhost:8787' },
  },
}));
