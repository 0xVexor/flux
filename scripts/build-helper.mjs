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
  await cp('native-host/install.mjs', join(installTarget, 'install.mjs'));
  await chmod(join(installTarget, 'node'), 0o755);
  await chmod(join(installTarget, 'flux-host.mjs'), 0o755);

  const postinstall = `#!/bin/sh
set -e
USER_NAME=\${SUDO_USER:-$USER}
USER_HOME=$(dscl . -read "/Users/$USER_NAME" NFSHomeDirectory 2>/dev/null | awk '{print $2}')
[ -z "$USER_HOME" ] && USER_HOME="$HOME"

HOST_DIR="/usr/local/share/flux-helper"
NODE_BIN="$HOST_DIR/node"
chmod 755 "$NODE_BIN" "$HOST_DIR/flux-host.mjs"

cat > "$HOST_DIR/flux-host.sh" <<EOF
#!/bin/sh
exec "$NODE_BIN" "$HOST_DIR/flux-host.mjs" "\\$@"
EOF
chmod 755 "$HOST_DIR/flux-host.sh"

# Auto-detect installed Flux extension IDs in Chrome profiles
EXT_IDS=$(su - "$USER_NAME" -c "$NODE_BIN -e '
  const fs = require(\"fs\"), path = require(\"path\");
  const base = path.join(\"$USER_HOME\", \"Library/Application Support/Google/Chrome\");
  const ids = new Set();
  if (fs.existsSync(base)) {
    for (const dir of fs.readdirSync(base)) {
      const pref = path.join(base, dir, \"Preferences\");
      if (!fs.existsSync(pref)) continue;
      try {
        const data = JSON.parse(fs.readFileSync(pref, \"utf8\"));
        const settings = data?.extensions?.settings || {};
        for (const [id, info] of Object.entries(settings)) {
          const name = info?.manifest?.name || \"\";
          if (name.includes(\"Flux\") && /^[a-p]{32}$/.test(id)) ids.add(id);
        }
      } catch {}
    }
  }
  console.log([...ids].map(id => \"chrome-extension://\" + id + \"/\").join(\",\"));
'")

CHROME_DIR="$USER_HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
FIREFOX_DIR="$USER_HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
mkdir -p "$CHROME_DIR" "$FIREFOX_DIR"

if [ -n "$EXT_IDS" ]; then
  ORIGINS_JSON=$(echo "$EXT_IDS" | awk -F',' '{printf "["; for(i=1;i<=NF;i++) printf "%s\"%s\"", (i>1?",":""), $i; printf "]"}')
  cat > "$CHROME_DIR/com.flux.downloader.json" <<EOF
{
  "name": "com.flux.downloader",
  "description": "Flux optional companion helper",
  "path": "$HOST_DIR/flux-host.sh",
  "type": "stdio",
  "allowed_origins": $ORIGINS_JSON
}
EOF
  chown "$USER_NAME" "$CHROME_DIR/com.flux.downloader.json"
fi

cat > "$FIREFOX_DIR/com.flux.downloader.json" <<EOF
{
  "name": "com.flux.downloader",
  "description": "Flux optional companion helper",
  "path": "$HOST_DIR/flux-host.sh",
  "type": "stdio",
  "allowed_extensions": ["flux@vexor.dev"]
}
EOF
chown "$USER_NAME" "$FIREFOX_DIR/com.flux.downloader.json"

HAS_BREW=""
for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
  if [ -x "$b" ]; then
    HAS_BREW="$b"
    su - "$USER_NAME" -c "HOMEBREW_NO_INTERACTIVE=1 $b install yt-dlp ffmpeg" >/dev/null 2>&1 || true
    break
  fi
done

if [ -z "$HAS_BREW" ] && [ ! -x "$HOST_DIR/bin/yt-dlp" ]; then
  mkdir -p "$HOST_DIR/bin"
  curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos" -o "$HOST_DIR/bin/yt-dlp" || true
  [ -f "$HOST_DIR/bin/yt-dlp" ] && chmod 755 "$HOST_DIR/bin/yt-dlp"
fi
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
  await cp('native-host/setup-win.mjs', join(stage, 'setup-win.mjs'));

  const issPath = resolve(outDir, 'flux-helper.iss');
  const iss = `[Setup]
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
