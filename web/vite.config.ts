import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // the running compose stack: the api itself is only reachable through nginx
  server: { proxy: { '/api': 'http://localhost:8080' } },
  // the demo site lives under /drum-tabs/ and brings its songs along
  ...(mode === 'demo' && { base: './', publicDir: 'demo' }),
}));
