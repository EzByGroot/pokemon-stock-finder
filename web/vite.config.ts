import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // `npm run build:preview` : aperçu autonome (API simulée, chemins relatifs)
  base: mode === 'preview' ? './' : '/',
  build: mode === 'preview' ? { outDir: 'dist-preview', emptyOutDir: true } : undefined,
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': 'http://localhost:8787' },
  },
}));
