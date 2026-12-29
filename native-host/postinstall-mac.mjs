/**
 * macOS .pkg postinstall helper executed by the bundled node binary.
 * Never throws on optional steps so the installer completes cleanly.
 */
import { chmod, chown, mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { discoverChromiumOrigins, mergeAllowedOrigins } from './discover-origins.mjs';

const execFileAsync = promisify(execFile);
const HOST_DIR = '/usr/local/share/flux-helper';
const HOST_NAME = 'com.flux.downloader';
const userName = process.argv[2] || process.env.SUDO_USER || process.env.USER || '';
const userHome = process.argv[3] || process.env.HOME || '';

let uid = 0;
let gid = 0;
if (userName) {
  try {
    const { stdout: u } = await execFileAsync('id', ['-u', userName]);
    const { stdout: g } = await execFileAsync('id', ['-g', userName]);
    uid = Number(u.trim()) || 0;
    gid = Number(g.trim()) || 0;
  } catch {
    /* keep 0 */
  }
}

const own = async (target) => {
  if (uid > 0) {
    try {
      await chown(target, uid, gid);
    } catch {
      /* ignore */
    }
  }
};

const wrapperPath = join(HOST_DIR, 'flux-host.sh');
await writeFile(
  wrapperPath,
  `#!/bin/sh\nexec "${HOST_DIR}/node" "${HOST_DIR}/flux-host.mjs" "$@"\n`,
  'utf8',
);
await chmod(wrapperPath, 0o755);

if (userHome) {
  const appSupport = join(userHome, 'Library', 'Application Support');
  const chromiumBases = [
    join(appSupport, 'Google', 'Chrome'),
    join(appSupport, 'BraveSoftware', 'Brave-Browser'),
    join(appSupport, 'Microsoft Edge'),
    join(appSupport, 'Chromium'),
  ];
  const origins = await discoverChromiumOrigins(chromiumBases);

  for (const base of chromiumBases) {
    const hostDir = join(base, 'NativeMessagingHosts');
    await mkdir(hostDir, { recursive: true }).catch(() => undefined);
    await own(hostDir);
    const manifestPath = join(hostDir, `${HOST_NAME}.json`);
    const mergedOrigins = await mergeAllowedOrigins(manifestPath, origins);
    if (mergedOrigins.size > 0) {
      await writeFile(
        manifestPath,
        JSON.stringify(
          {
            name: HOST_NAME,
            description: 'Flux optional companion helper',
            path: wrapperPath,
            type: 'stdio',
            allowed_origins: [...mergedOrigins],
          },
          null,
          2,
        ),
        'utf8',
      );
      await own(manifestPath);
    }
  }

  const firefoxHosts = join(appSupport, 'Mozilla', 'NativeMessagingHosts');
  await mkdir(firefoxHosts, { recursive: true }).catch(() => undefined);
  await own(firefoxHosts);

  const firefoxManifest = join(firefoxHosts, `${HOST_NAME}.json`);
  await writeFile(
    firefoxManifest,
    JSON.stringify(
      {
        name: HOST_NAME,
        description: 'Flux optional companion helper',
        path: wrapperPath,
        type: 'stdio',
        allowed_extensions: ['flux@vexor.dev'],
      },
      null,
      2,
    ),
    'utf8',
  );
  await own(firefoxManifest);
}

// Ensure yt-dlp is available (prefer system/Homebrew if already installed, else download standalone binary).
let hasYtdlp = false;
for (const p of ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', `${HOST_DIR}/bin/yt-dlp`]) {
  try {
    await execFileAsync('test', ['-x', p]);
    hasYtdlp = true;
    break;
  } catch {
    /* try next */
  }
}
if (!hasYtdlp) {
  try {
    const binDir = join(HOST_DIR, 'bin');
    await mkdir(binDir, { recursive: true });
    const ytdlpPath = join(binDir, 'yt-dlp');
    await execFileAsync('curl', [
      '-fsSL',
      'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
      '-o',
      ytdlpPath,
    ]);
    await chmod(ytdlpPath, 0o755);
  } catch {
    /* best effort */
  }
}
