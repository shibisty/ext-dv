// Build of the extension: Vite → dist/.build, then dist/chrome and dist/firefox with their manifests, completeness check and zip files.
import { cpSync, existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { buildManifest, TARGETS } from './manifest.mjs';
import { listFiles, zipDir } from './zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist'), stage = join(dist, '.build');
const mode = process.argv.includes('--dev') ? 'development' : 'production';

process.env.DV_OUT_DIR = stage;
await build({ configFile: join(root, 'vite.config.ts'), mode, logLevel: 'warn' });

// fs.cpSync silently skipped files on some machines: compare the copies with the stage
const stageFiles = listFiles(stage).map((f) => relative(stage, f));
for (const t of TARGETS) {
  const out = join(dist, t);
  rmSync(out, { recursive: true, force: true });
  cpSync(stage, out, { recursive: true });
  const manifest = buildManifest(root, t);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const missing = stageFiles.filter((f) => !existsSync(join(out, f)) || statSync(join(out, f)).size !== statSync(join(stage, f)).size);
  const refs = [manifest.background?.service_worker, ...(manifest.background?.scripts ?? []), ...Object.values(manifest.icons ?? {}), 'viewer.html', manifest.action?.default_popup].filter(Boolean);
  const badRefs = refs.filter((r) => !existsSync(join(out, r)));
  if (missing.length || badRefs.length) {
    console.error(`[${t}] incomplete build:`, { missing, badRefs });
    process.exit(1);
  }
  const z = zipDir(out, join(dist, `demo-viewer-${t}-${manifest.version}.zip`));
  console.log(`[${t}] files ${stageFiles.length + 1}, zip ${(z.bytes / 1024).toFixed(0)} KB -> dist/demo-viewer-${t}-${manifest.version}.zip`);
}
