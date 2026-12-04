import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    strictPort: true,
    port: 5173,
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), fileURLToPath(new URL('../project-links.ts', import.meta.url)), fileURLToPath(new URL('../src-tauri/tauri.conf.json', import.meta.url))] },
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      input: ['index.html', 'tray.html', 'widget-studio.html'],
    },
  },
});
