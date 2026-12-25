import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // the running compose stack: the api itself is only reachable through nginx
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
