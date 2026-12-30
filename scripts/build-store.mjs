import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';

const outDir = 'dist-store';
await rm(outDir, { recursive: true, force: true });

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      env: {
        ...process.env,
        FLUX_STORE_BUILD: '1',
        FLUX_OUT_DIR: outDir,
      },
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

await run(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']);
await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build']);
// Chrome Web Store assigns/manages its own key; strip the fixed self-hosted key.
const manifestPath = `${outDir}/manifest.json`;
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
delete manifest.key;
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
await run(process.execPath, ['scripts/build-background.mjs']);
await run(process.execPath, ['scripts/verify-package.mjs']);
