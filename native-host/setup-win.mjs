/**
 * Windows installer post-install script executed by bundled node.exe.
 * Registers Chrome & Firefox Native Messaging Hosts and fetches yt-dlp.exe if missing.
 */
import { access, constants, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const HOST_NAME = 'com.flux.downloader';
const dir = dirname(fileURLToPath(import.meta.url));
const nodeExe = resolve(dir, 'node.exe');
const hostScript = resolve(dir, 'flux-host.mjs');
const wrapperBat = resolve(dir, 'flux-host.bat');

await writeFile(wrapperBat, `@echo off\r\n"${nodeExe}" "${hostScript}" %*\r\n`, 'utf8');

const localAppData = process.env.LOCALAPPDATA || '';
const chromiumBrowsers = [
  {
    userData: join(localAppData, 'Google', 'Chrome', 'User Data'),
    regKey: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
  },
  {
    userData: join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
    regKey: `HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\${HOST_NAME}`,
  },
  {
    userData: join(localAppData, 'Microsoft', 'Edge', 'User Data'),
    regKey: `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST_NAME}`,
  },
];
const origins = new Set();

for (const browser of chromiumBrowsers) {
  try {
    for (const entry of await readdir(browser.userData, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const prefPath = join(browser.userData, entry.name, 'Preferences');
      try {
        const data = JSON.parse(await readFile(prefPath, 'utf8'));
        const settings = data?.extensions?.settings || {};
        for (const [id, info] of Object.entries(settings)) {
          const name = String(info?.manifest?.name || '');
          if (name.includes('Flux') && /^[a-p]{32}$/.test(id)) {
            origins.add(`chrome-extension://${id}/`);
          }
        }
      } catch {
        /* ignore unreadable profile */
      }
    }
  } catch {
    /* browser not installed */
  }
}

if (origins.size > 0) {
  const chromeManifest = join(dir, `${HOST_NAME}.chrome.json`);
  await writeFile(
    chromeManifest,
    JSON.stringify(
      {
        name: HOST_NAME,
        description: 'Flux optional companion helper',
        path: wrapperBat,
        type: 'stdio',
        allowed_origins: [...origins],
      },
      null,
      2,
    ),
    'utf8',
  );
  for (const browser of chromiumBrowsers) {
    await execFileAsync('reg', [
      'add',
      browser.regKey,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      chromeManifest,
      '/f',
    ]).catch(() => undefined);
  }
}

const firefoxManifest = join(dir, `${HOST_NAME}.firefox.json`);
await writeFile(
  firefoxManifest,
  JSON.stringify(
    {
      name: HOST_NAME,
      description: 'Flux optional companion helper',
      path: wrapperBat,
      type: 'stdio',
      allowed_extensions: ['flux@vexor.dev'],
    },
    null,
    2,
  ),
  'utf8',
);
await execFileAsync('reg', [
  'add',
  `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${HOST_NAME}`,
  '/ve',
  '/t',
  'REG_SZ',
  '/d',
  firefoxManifest,
  '/f',
]);

// Download standalone yt-dlp.exe into bin/ if not already present on system.
const binDir = join(dir, 'bin');
const ytdlpExe = join(binDir, 'yt-dlp.exe');
let hasYtdlp = false;
try {
  await access(ytdlpExe, constants.F_OK);
  hasYtdlp = true;
} catch {
  try {
    await execFileAsync('where', ['yt-dlp']);
    hasYtdlp = true;
  } catch {
    /* not found */
  }
}
if (!hasYtdlp) {
  try {
    await mkdir(binDir, { recursive: true });
    const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe');
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(ytdlpExe, buf);
    }
  } catch {
    /* best effort */
  }
}

// Download standalone ffmpeg.exe into bin/ if not already present on system.
const ffmpegExe = join(binDir, 'ffmpeg.exe');
let hasFfmpeg = false;
try {
  await access(ffmpegExe, constants.F_OK);
  hasFfmpeg = true;
} catch {
  try {
    await execFileAsync('where', ['ffmpeg']);
    hasFfmpeg = true;
  } catch {
    /* not found */
  }
}
if (!hasFfmpeg) {
  try {
    await mkdir(binDir, { recursive: true });
    const zipPath = join(binDir, 'ffmpeg.zip');
    const extractDir = join(binDir, 'ffmpeg-tmp');
    const res = await fetch(
      'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip',
    );
    if (res.ok) {
      await writeFile(zipPath, Buffer.from(await res.arrayBuffer()));
      await execFileAsync('powershell', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${zipPath}' -DestinationPath '${extractDir}' -Force; Get-ChildItem -Path '${extractDir}' -Recurse -Filter 'ffmpeg.exe' | Select-Object -First 1 | Copy-Item -Destination '${ffmpegExe}' -Force; Remove-Item -Path '${zipPath}','${extractDir}' -Recurse -Force`,
      ]);
    }
  } catch {
    /* best effort */
  }
}
