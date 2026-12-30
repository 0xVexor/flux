import { chmod, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';

const execFileAsync = promisify(execFile);
const outDir = 'dist-helper';
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

if (process.platform === 'darwin') {
  const stage = join(outDir, 'pkg-root');
  const scripts = join(outDir, 'pkg-scripts');
  const installTarget = join(stage, 'usr/local/share/flux-helper');
  await mkdir(installTarget, { recursive: true });
  await mkdir(scripts, { recursive: true });

  await cp(process.execPath, join(installTarget, 'node'));
  await cp('native-host/flux-host.mjs', join(installTarget, 'flux-host.mjs'));
  await cp('native-host/discover-origins.mjs', join(installTarget, 'discover-origins.mjs'));
  await cp('native-host/install.mjs', join(installTarget, 'install.mjs'));
  await cp('native-host/postinstall-mac.mjs', join(installTarget, 'postinstall-mac.mjs'));
  await chmod(join(installTarget, 'node'), 0o755);
  await chmod(join(installTarget, 'flux-host.mjs'), 0o755);

  const postinstall = `#!/bin/sh
USER_NAME=\${SUDO_USER:-$USER}
USER_HOME=$(dscl . -read "/Users/$USER_NAME" NFSHomeDirectory 2>/dev/null | awk '{print $2}')
[ -z "$USER_HOME" ] && USER_HOME="$HOME"
HOST_DIR="/usr/local/share/flux-helper"
chmod 755 "$HOST_DIR/node" "$HOST_DIR/flux-host.mjs" 2>/dev/null || true
"$HOST_DIR/node" "$HOST_DIR/postinstall-mac.mjs" "$USER_NAME" "$USER_HOME" || true
exit 0
`;
  await writeFile(join(scripts, 'postinstall'), postinstall, 'utf8');
  await chmod(join(scripts, 'postinstall'), 0o755);

  const pkgPath = join(outDir, 'Flux-Helper-macOS.pkg');
  await execFileAsync('pkgbuild', [
    '--root',
    stage,
    '--scripts',
    scripts,
    '--identifier',
    'dev.vexor.flux.helper',
    '--version',
    '1.1.0',
    pkgPath,
  ]);
  await rm(stage, { recursive: true, force: true });
  await rm(scripts, { recursive: true, force: true });
  console.log(`Built ${pkgPath}`);
} else if (process.platform === 'win32') {
  const stage = resolve(outDir, 'win-stage');
  await mkdir(stage, { recursive: true });
  await cp(process.execPath, join(stage, 'node.exe'));
  await cp('native-host/flux-host.mjs', join(stage, 'flux-host.mjs'));
  await cp('native-host/discover-origins.mjs', join(stage, 'discover-origins.mjs'));
  await cp('native-host/setup-win.mjs', join(stage, 'setup-win.mjs'));

  const issPath = resolve(outDir, 'flux-helper.iss');
  const iss = `[Setup]
AppId={{8F5E3B2A-7C91-4E2A-9B0D-5A7F2C1E84D0}}
AppName=Flux Companion Helper
AppVersion=1.1.0
DefaultDirName={localappdata}\\FluxHelper
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=${resolve(outDir)}
OutputBaseFilename=Flux-Helper-Windows
Compression=lzma2
SolidCompression=yes

[Files]
Source: "${stage}\\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Run]
Filename: "{app}\\node.exe"; Parameters: """{app}\\setup-win.mjs"""; Flags: runhidden waituntilterminated

[UninstallRun]
Filename: "reg"; Parameters: "delete ""HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.flux.downloader"" /f"; Flags: runhidden; RunOnceId: "DelChromeHost"
Filename: "reg"; Parameters: "delete ""HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\com.flux.downloader"" /f"; Flags: runhidden; RunOnceId: "DelBraveHost"
Filename: "reg"; Parameters: "delete ""HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.flux.downloader"" /f"; Flags: runhidden; RunOnceId: "DelEdgeHost"
Filename: "reg"; Parameters: "delete ""HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.flux.downloader"" /f"; Flags: runhidden; RunOnceId: "DelChromiumHost"
Filename: "reg"; Parameters: "delete ""HKCU\\Software\\Mozilla\\NativeMessagingHosts\\com.flux.downloader"" /f"; Flags: runhidden; RunOnceId: "DelFirefoxHost"

[UninstallDelete]
Type: files; Name: "{app}\\flux-host.bat"
Type: files; Name: "{app}\\com.flux.downloader.chrome.json"
Type: files; Name: "{app}\\com.flux.downloader.firefox.json"
`;
  await writeFile(issPath, iss, 'utf8');
  const isccCandidates = [
    'iscc',
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
    'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
  ];
  let built = false;
  for (const iscc of isccCandidates) {
    try {
      await execFileAsync(iscc, [issPath]);
      built = true;
      break;
    } catch {
      /* try next */
    }
  }
  if (!built) throw new Error('Inno Setup (ISCC.exe) not found to build Flux-Helper-Windows.exe.');
  console.log(`Built ${join(outDir, 'Flux-Helper-Windows.exe')}`);
} else {
  console.log('Helper installer packaging is currently configured for macOS and Windows.');
}
