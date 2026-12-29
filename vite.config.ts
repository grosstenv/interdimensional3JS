import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { agentBridgePlugin } from './scripts/vite-agent-bridge';

const htmlEntry = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

/** In `vite dev`, send the root URL to the studio while keeping `/index.html` as the landing page. */
function studioDevEntryPlugin(): Plugin {
  return {
    name: 'interdimensional-dev-studio-entry',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.method === 'GET' || req.method === 'HEAD') && req.url) {
          const url = new URL(req.url, 'http://127.0.0.1');
          if (url.pathname === '/') {
            res.statusCode = 302;
            res.setHeader('Location', `/studio.html${url.search}`);
            res.end();
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [studioDevEntryPlugin(), agentBridgePlugin()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        landing: htmlEntry('./index.html'),
        studio: htmlEntry('./studio.html'),
      },
    },
  },
});
