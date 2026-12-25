import { defineConfig } from 'vite';

// Cesium's static runtime is copied to public/cesium by scripts/copy-cesium.mjs.
export default defineConfig({
  define: { CESIUM_BASE_URL: JSON.stringify('/cesium/') },
  build: { chunkSizeWarningLimit: 6000, target: 'es2022' },
  optimizeDeps: { include: ['cesium'] },
});
