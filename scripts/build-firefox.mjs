import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const outDir = 'dist-firefox';
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await cp('dist', outDir, { recursive: true });

const manifest = JSON.parse(await readFile(`${outDir}/manifest.json`, 'utf8'));
delete manifest.key;
manifest.permissions = (manifest.permissions ?? []).filter(
  (p) => p !== 'offscreen' && p !== 'unlimitedStorage',
);
manifest.background = {
  scripts: ['background.js'],
  type: 'module',
};
manifest.browser_specific_settings = {
  gecko: {
    id: 'flux@vexor.dev',
    strict_min_version: '128.0',
  },
};
await writeFile(`${outDir}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('Firefox MV3 package created at dist-firefox/');
