import { chmod, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';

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

  await cp('native-host/flux-host.mjs', join(installTarget, 'flux-host.mjs'));
  await cp('native-host/install.mjs', join(installTarget, 'install.mjs'));
  await chmod(join(installTarget, 'flux-host.mjs'), 0o755);

  const postinstall = `#!/bin/sh
set -e
USER_NAME=\${SUDO_USER:-$USER}
USER_HOME=$(dscl . -read "/Users/$USER_NAME" NFSHomeDirectory 2>/dev/null | awk '{print $2}')
[ -z "$USER_HOME" ] && USER_HOME="$HOME"

NODE_BIN=""
for p in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node; do
  if [ -x "$p" ]; then
    NODE_BIN="$p"
    break
  fi
done
if [ -z "$NODE_BIN" ]; then
  echo "Node.js not found" >&2
  exit 0
fi

HOST_DIR="/usr/local/share/flux-helper"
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

for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
  if [ -x "$b" ]; then
    su - "$USER_NAME" -c "HOMEBREW_NO_INTERACTIVE=1 $b install yt-dlp ffmpeg" >/dev/null 2>&1 || true
    break
  fi
done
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
} else {
  console.log('macOS .pkg build skipped on non-macOS platform.');
}
