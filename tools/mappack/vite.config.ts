import { defineConfig } from 'vite';
// gmv sources are linked from ../../../gmv: keep the links (dependencies resolve from here) and use the TypeScript entry points
export default defineConfig({ resolve: { preserveSymlinks: true, conditions: ['gmv-source'] }, ssr: { resolve: { conditions: ['gmv-source'] } } });
