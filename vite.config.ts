import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths let the build be hosted from any folder.
  base: './',
  worker: { format: 'es' },
});
