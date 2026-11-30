import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => {
  const BUILD_ID =
    command === 'serve' ? 'dev' : process.env.BUILD_ID || new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

  /** Writes build-id.json so the server can tell open browsers a new version is live. */
  const buildIdPlugin: Plugin = {
    name: 'liftoff-build-id',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-id.json', source: JSON.stringify({ buildId: BUILD_ID }) });
    },
  };

  return {
    root: 'client',
    plugins: [react(), buildIdPlugin],
    define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
    build: { outDir: '../dist/client', emptyOutDir: true, chunkSizeWarningLimit: 900 },
    server: {
      port: 5173,
      proxy: {
        '/api': 'http://localhost:3000',
        '/join': 'http://localhost:3000',
        '/socket.io': { target: 'http://localhost:3000', ws: true },
      },
    },
  };
});
