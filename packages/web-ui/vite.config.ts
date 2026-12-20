import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src/prototype'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, '../server/static'),
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    // Split the bundle into cacheable chunks so the initial load only pays
    // for the vendor + current route. Hashed filenames enable immutable caching.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('/node_modules/react-router/')
          ) {
            return 'vendor';
          }
          if (id.includes('/node_modules/react-markdown/') || id.includes('/node_modules/remark-gfm/')) {
            return 'markdown';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.METABOT_WEB_PROXY_TARGET ?? 'http://127.0.0.1:19200',
      '/admin': process.env.METABOT_WEB_PROXY_TARGET ?? 'http://127.0.0.1:19200',
      '/health': process.env.METABOT_WEB_PROXY_TARGET ?? 'http://127.0.0.1:19200',
    },
  },
});
