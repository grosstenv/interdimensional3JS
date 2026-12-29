import { defineConfig } from 'vite';
import { agentBridgePlugin } from './scripts/vite-agent-bridge';

export default defineConfig({
  base: './',
  plugins: [agentBridgePlugin()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
