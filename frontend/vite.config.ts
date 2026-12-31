import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const backend = process.env.VITE_BACKEND_URL ?? 'http://localhost:8080';

// The production bundle is written straight into Spring Boot's static
// resources, so `mvnw package` ships the React app inside the single JAR.
export default defineConfig({
  plugins: [react()],
  define: {
    // sockjs-client still references the Node-style `global` object.
    global: 'globalThis',
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/ws': { target: backend, changeOrigin: true, ws: true },
    },
  },
  build: {
    outDir: path.resolve(rootDir, '../src/main/resources/static'),
    emptyOutDir: true,
  },
});
