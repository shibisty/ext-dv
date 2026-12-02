// Development: rebuild on changes (node scripts/dev.mjs [chrome|firefox]); load dist/<target> as an unpacked extension.
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let busy = false, again = false;
const run = () => {
  if (busy) { again = true; return; }
  busy = true;
  const p = spawn(process.execPath, [join(root, 'scripts/build.mjs'), '--dev'], { stdio: 'inherit' });
  p.on('exit', () => { busy = false; if (again) { again = false; run(); } });
};
run();
for (const d of ['src', 'public', 'manifests']) watch(join(root, d), { recursive: true }, () => run());
watch(root, (_, f) => { if (f && f.endsWith('.html')) run(); });
console.log('watching src/, public/, manifests/ — load dist/chrome or dist/firefox as an unpacked extension');
