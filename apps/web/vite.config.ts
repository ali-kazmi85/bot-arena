import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { portFromEnv } from '../../scripts/port.ts';

const server = {
  host: '127.0.0.1',
  port: portFromEnv('WEB_PORT', 5173),
  strictPort: true,
  proxy: {
    '/api': {
      target: `http://127.0.0.1:${portFromEnv('API_PORT', 8787)}`,
      // Keeps the address that the player used, which signing in has to lead back to.
      changeOrigin: false,
    },
  },
};

export default defineConfig({
  plugins: [react()],
  // Vite's cache and its one-process-per-project lock. One folder per port lets servers and
  // end-to-end runs on different ports share a checkout.
  cacheDir: `node_modules/.vite/${server.port}`,
  // The block editor's file, which is mostly Blockly, is loaded only where it's used.
  build: { chunkSizeWarningLimit: 900 },
  server,
  preview: server,
});
