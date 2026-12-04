import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/ws': { target: 'ws://localhost:3000', ws: true }, '/health': 'http://localhost:3000' } },
  build: { outDir: 'dist', emptyOutDir: true },
});
