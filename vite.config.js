import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The whole app becomes one HTML file in docs/, so it works from disk and from GitHub Pages.
export default defineConfig({
  root: 'src',
  plugins: [react(), viteSingleFile()],
  build: { outDir: '../docs', emptyOutDir: true },
});
