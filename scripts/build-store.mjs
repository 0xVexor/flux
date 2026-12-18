import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';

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

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
await run(npx, ['tsc', '--noEmit']);
await run(npx, ['vite', 'build']);
await run(process.execPath, ['scripts/build-background.mjs']);
await run(process.execPath, ['scripts/verify-package.mjs']);
