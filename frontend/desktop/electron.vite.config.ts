import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'electron-vite';

// 워크스페이스 패키지는 TypeScript 원본이라 함께 묶고, exiftool 은 실행 파일이 있어 node_modules 에서 읽는다.
const bundled = ['foundation', 'api', 'library', 'store', 'engine', 'host', 'ui'].map((n) => `@photo-organizer/${n}`);

export default defineConfig({
  main: { build: { externalizeDeps: { exclude: bundled }, rolldownOptions: { input: 'src/main/index.ts' } } },
  preload: {
    build: { externalizeDeps: { exclude: bundled }, rolldownOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: { root: 'src/renderer', build: { rolldownOptions: { input: 'src/renderer/index.html' } }, plugins: [svelte(), tailwindcss()] },
});
