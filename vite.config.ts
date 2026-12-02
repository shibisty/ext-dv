// Shared Vite settings (vitest). @gdrjs/* come from the neighbouring gdr repository (file: links):
// with the "gdr-source" condition the TypeScript sources are used directly, no need to build gdr first.
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite';

export const GDR_CONDITIONS = process.env.GDR_FROM === 'dist' ? [] : ['gdr-source'];

export default defineConfig({
  resolve: { conditions: [...GDR_CONDITIONS, ...defaultClientConditions], preserveSymlinks: true },
  ssr: { resolve: { conditions: [...GDR_CONDITIONS, ...defaultServerConditions], externalConditions: GDR_CONDITIONS } },
});
