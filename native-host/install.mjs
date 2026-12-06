#!/usr/bin/env node
/**
 * Registers the Flux Native Messaging Host (com.flux.downloader) for Chrome.
 * Usage: node native-host/install.mjs --extension-id <chrome-extension-id>
 */
import { access, chmod, constants, mkdir, writeFile } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const HOST_NAME = 'com.flux.downloader';
const dir = dirname(fileURLToPath(import.meta.url));
const hostScript = resolve(dir, 'flux-host.mjs');

async function exists(target) {
  try {
    await access(target, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function hasBinary(name) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const local = join(dir, 'bin', `${name}${ext}`);
  if (await exists(local)) return true;
  if (process.platform !== 'win32') {
    for (const p of [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`]) {
      if (await exists(p)) return true;
    }
  }
  try {
    await execFileAsync(process.platform === 'win32' ? 'where' : 'which', [name]);
    return true;
  } catch {
    return false;
  }
}

function runCommand(cmd, args) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      env: { ...process.env, HOMEBREW_NO_INTERACTIVE: '1' },
    });
    child.on('error', rejectPromise);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${cmd} exited with code ${code}`));
    });
  });
}

async function ensureMediaTools() {
  const needYtdlp = !(await hasBinary('yt-dlp'));
  const needFfmpeg = !(await hasBinary('ffmpeg'));
  if (!needYtdlp && !needFfmpeg) return;

  console.log('Installing video helper dependencies (yt-dlp, ffmpeg)...');
  if (process.platform === 'darwin') {
    const brew = (await exists('/opt/homebrew/bin/brew'))
      ? '/opt/homebrew/bin/brew'
      : (await exists('/usr/local/bin/brew'))
        ? '/usr/local/bin/brew'
        : (await hasBinary('brew'))
          ? 'brew'
          : null;
    if (brew) {
      const pkgs = [needYtdlp ? 'yt-dlp' : '', needFfmpeg ? 'ffmpeg' : ''].filter(Boolean);
      await runCommand(brew, ['install', ...pkgs]);
      return;
    }
  } else if (process.platform === 'win32' && (await hasBinary('winget'))) {
    if (needYtdlp) await runCommand('winget', ['install', '-e', '--id', 'yt-dlp.yt-dlp']);
    if (needFfmpeg) await runCommand('winget', ['install', '-e', '--id', 'Gyan.FFmpeg']);
    return;
  }
  console.warn('Could not auto-install yt-dlp/ffmpeg (package manager not found).');
}

const idx = process.argv.indexOf('--extension-id');
const extensionId = idx >= 0 ? process.argv[idx + 1]?.trim() : '';
if (!extensionId || !/^[a-p]{32}$/.test(extensionId)) {
  console.error('Usage: node native-host/install.mjs --extension-id <32-char-extension-id>');
  process.exit(1);
}

const manifest = {
  name: HOST_NAME,
  description: 'Flux optional companion helper for custom folder access',
  path: hostScript,
  type: 'stdio',
  allowed_origins: [`chrome-extension://${extensionId}/`],
};

if (process.platform === 'win32') {
  const wrapper = join(dir, 'flux-host.bat');
  await writeFile(wrapper, `@echo off\r\n"${process.execPath}" "${hostScript}" %*\r\n`, 'utf8');
  manifest.path = wrapper;
  const manifestPath = join(dir, `${HOST_NAME}.json`);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  await execFileAsync('reg', [
    'add',
    `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
    '/ve',
    '/t',
    'REG_SZ',
    '/d',
    manifestPath,
    '/f',
  ]);
  console.log(`Installed ${HOST_NAME} for Windows Chrome (${manifestPath}).`);
} else {
  await chmod(hostScript, 0o755);
  const wrapper = join(dir, 'flux-host.sh');
  await writeFile(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${hostScript}" "$@"\n`, 'utf8');
  await chmod(wrapper, 0o755);
  manifest.path = wrapper;
  const targetDir =
    process.platform === 'darwin'
      ? join(
          homedir(),
          'Library',
          'Application Support',
          'Google',
          'Chrome',
          'NativeMessagingHosts',
        )
      : join(homedir(), '.config', 'google-chrome', 'NativeMessagingHosts');
  await mkdir(targetDir, { recursive: true });
  const manifestPath = join(targetDir, `${HOST_NAME}.json`);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`Installed ${HOST_NAME} at ${manifestPath}`);

  // Also register for Firefox so the same companion helper works on Firefox.
  const firefoxDir =
    process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support', 'Mozilla', 'NativeMessagingHosts')
      : join(homedir(), '.mozilla', 'native-messaging-hosts');
  await mkdir(firefoxDir, { recursive: true });
  const firefoxManifest = {
    name: HOST_NAME,
    description: manifest.description,
    path: manifest.path,
    type: 'stdio',
    allowed_extensions: ['flux@vexor.dev'],
  };
  const firefoxManifestPath = join(firefoxDir, `${HOST_NAME}.json`);
  await writeFile(firefoxManifestPath, JSON.stringify(firefoxManifest, null, 2), 'utf8');
  console.log(`Installed Firefox host at ${firefoxManifestPath}`);
}

await ensureMediaTools().catch((error) => {
  console.warn(
    'Warning while installing media tools:',
    error instanceof Error ? error.message : error,
  );
});
