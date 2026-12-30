#!/usr/bin/env node
/**
 * Flux optional Native Messaging Host.
 * Speaks Chrome's 4-byte length-prefixed JSON protocol over stdin/stdout.
 */
import {
  access,
  chmod,
  constants,
  link,
  mkdir,
  open,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const hostDir = dirname(fileURLToPath(import.meta.url));
const VERSION = '1.2.0';
const MAX_MESSAGE_BYTES = 1024 * 1024;
const MAX_SAVE_CHUNK_BYTES = 512 * 1024;
const activeYt = new Map();
const pausedYt = new Set();
const canceledYt = new Set();
const activeSaves = new Map();

function hostEnv() {
  const extraPath =
    process.platform === 'win32' ? '' : '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin';
  return {
    ...process.env,
    PATH: extraPath ? `${extraPath}:${process.env.PATH ?? ''}` : process.env.PATH,
  };
}

function writeMessage(payload) {
  const json = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

async function exists(target) {
  try {
    await access(target, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function findBinary(name) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const candidates =
    process.platform === 'win32'
      ? [join(hostDir, 'bin', `${name}${ext}`), name]
      : [
          join(hostDir, 'bin', name),
          `/opt/homebrew/bin/${name}`,
          `/usr/local/bin/${name}`,
          `/usr/bin/${name}`,
          name,
        ];
  for (const bin of candidates) {
    if (bin === name) {
      try {
        const cmd = process.platform === 'win32' ? 'where' : 'which';
        const { stdout } = await execFileAsync(cmd, [name], { env: hostEnv() });
        const found = stdout.split(/\r?\n/)[0]?.trim();
        if (found) return found;
      } catch {
        /* not in PATH */
      }
    } else if (await exists(bin)) {
      return bin;
    }
  }
  return null;
}

async function readYtDlpVersion(ytdlp) {
  if (!ytdlp) return undefined;
  try {
    const { stdout } = await execFileAsync(ytdlp, ['--version'], {
      env: hostEnv(),
      timeout: 4000,
    });
    return stdout.trim().split(/\r?\n/)[0] || undefined;
  } catch {
    return undefined;
  }
}

async function updateYtDlp() {
  const env = {
    ...hostEnv(),
    HOMEBREW_NO_INTERACTIVE: '1',
    HOMEBREW_NO_AUTO_UPDATE: '1',
  };
  let ytdlp = await findBinary('yt-dlp');

  if (
    process.platform === 'darwin' &&
    ytdlp &&
    (ytdlp.startsWith('/opt/homebrew/') || ytdlp.startsWith('/usr/local/'))
  ) {
    const brew = await findBinary('brew');
    if (brew) {
      try {
        await execFileAsync(brew, ['upgrade', 'yt-dlp'], { env, timeout: 120000 });
        const version = await readYtDlpVersion(ytdlp);
        return { ok: true, version, message: version ? `yt-dlp ${version}` : 'Up to date' };
      } catch {
        /* fall through to self-update or standalone binary */
      }
    }
  }

  if (ytdlp) {
    try {
      await execFileAsync(ytdlp, ['-U'], { env, timeout: 60000 });
      const version = await readYtDlpVersion(ytdlp);
      return { ok: true, version, message: version ? `yt-dlp ${version}` : 'Up to date' };
    } catch {
      /* fall through to standalone download */
    }
  }

  const binDir = join(hostDir, 'bin');
  await mkdir(binDir, { recursive: true });
  const filename = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const target = join(binDir, filename);
  const asset =
    process.platform === 'win32'
      ? 'yt-dlp.exe'
      : process.platform === 'darwin'
        ? 'yt-dlp_macos'
        : 'yt-dlp';
  const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`);
  if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}.`);
  await writeFile(target, Buffer.from(await res.arrayBuffer()));
  if (process.platform !== 'win32') await chmod(target, 0o755);
  ytdlp = target;
  const version = await readYtDlpVersion(ytdlp);
  return { ok: true, version, message: version ? `yt-dlp ${version}` : 'Updated' };
}

function safeSegment(value) {
  if (typeof value !== 'string') return '';
  return value
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .join(sep);
}

async function resolveKnownFolder(folderName, subfolder) {
  const home = homedir();
  const baseName = safeSegment(folderName);
  const sub = safeSegment(subfolder);
  const roots = [join(home, 'Downloads'), join(home, 'Desktop'), join(home, 'Documents'), home];
  if (baseName) {
    for (const root of roots) {
      const candidate = join(root, baseName);
      if (await exists(candidate)) {
        const finalDir = sub ? join(candidate, sub) : candidate;
        await mkdir(finalDir, { recursive: true });
        return finalDir;
      }
    }
  }
  const fallback = sub ? join(home, 'Downloads', 'Flux', sub) : join(home, 'Downloads', 'Flux');
  await mkdir(fallback, { recursive: true });
  return fallback;
}

async function findSavedFile(pathArg, folderName, subfolder, filename) {
  if (typeof pathArg === 'string' && pathArg && (await exists(pathArg))) return pathArg;
  const file = basename(typeof filename === 'string' ? filename : '');
  if (!file) return null;
  const home = homedir();
  const baseName = safeSegment(folderName);
  const sub = safeSegment(subfolder);
  const roots = [join(home, 'Downloads'), join(home, 'Desktop'), join(home, 'Documents'), home];
  const candidates = [];
  if (baseName) {
    for (const root of roots) {
      if (sub) candidates.push(join(root, baseName, sub, file));
      candidates.push(join(root, baseName, file));
    }
  }
  for (const root of roots) {
    if (sub) candidates.push(join(root, sub, file));
    candidates.push(join(root, file));
  }
  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }
  return null;
}

async function pickFolder() {
  if (process.platform === 'darwin') {
    const { stdout } = await execFileAsync('osascript', [
      '-e',
      'POSIX path of (choose folder with prompt "Choose Flux download folder")',
    ]);
    return stdout.trim();
  }
  if (process.platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$d.Description = "Choose Flux download folder"',
      'if ($d.ShowDialog() -eq "OK") { $d.SelectedPath }',
    ].join('; ');
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', script]);
    return stdout.trim();
  }
  const { stdout } = await execFileAsync('zenity', [
    '--file-selection',
    '--directory',
    '--title=Choose Flux download folder',
  ]);
  return stdout.trim();
}

async function openFolder(target) {
  if (typeof target !== 'string' || !target) throw new Error('Missing folder path.');
  const info = await stat(target);
  if (!info.isDirectory()) throw new Error('Path is not a directory.');
  if (process.platform === 'darwin') await execFileAsync('open', [target]);
  else if (process.platform === 'win32') await execFileAsync('explorer', [target]);
  else await execFileAsync('xdg-open', [target]);
}

async function revealFile(filePath) {
  if (process.platform === 'darwin') await execFileAsync('open', ['-R', filePath]);
  else if (process.platform === 'win32')
    await execFileAsync('explorer', [`/select,${resolve(filePath)}`]);
  else await execFileAsync('xdg-open', [dirname(filePath)]);
}

function ytFormatFor(quality) {
  switch (quality) {
    case 'audio':
      return {
        format: 'ba[protocol!*=m3u8][ext=m4a]/ba[protocol!*=m3u8]/ba/b',
        sort: null,
        merge: false,
      };
    case '2160':
    case '1440':
    case '1080':
    case '720':
    case '480':
    case '360':
    case '240':
    case '144':
      return {
        format: 'bv*[protocol!*=m3u8]+ba[protocol!*=m3u8]/bv*+ba/b',
        sort: `res:${quality},ext:mp4:m4a`,
        merge: true,
      };
    default:
      return {
        format: 'bv*[protocol!*=m3u8]+ba[protocol!*=m3u8]/bv*+ba/b',
        sort: 'ext:mp4:m4a',
        merge: true,
      };
  }
}

function urlHasPlaylist(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (/\/playlist\b/i.test(parsed.pathname)) return 'pure';
    if (parsed.searchParams.has('list')) return 'mixed';
  } catch {
    /* ignore */
  }
  return false;
}

async function inspectPlaylistWithYtdlp(targetUrl, refArgs, env, ytdlp) {
  const { stdout } = await execFileAsync(
    ytdlp,
    ['--flat-playlist', '-J', '--no-warnings', '--playlist-end', '100', ...refArgs, targetUrl],
    { env, maxBuffer: 16 * 1024 * 1024 },
  );
  const info = JSON.parse(stdout);
  const rawEntries = Array.isArray(info?.entries) ? info.entries : [];
  const origin = (() => {
    try {
      return new URL(targetUrl).origin;
    } catch {
      return 'https://www.youtube.com';
    }
  })();
  const entries = rawEntries
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const rawUrl =
        typeof entry.webpage_url === 'string'
          ? entry.webpage_url
          : typeof entry.url === 'string'
            ? entry.url
            : '';
      let entryUrl = rawUrl;
      if (!/^https?:\/\//i.test(entryUrl) && typeof entry.id === 'string' && entry.id) {
        entryUrl = `${origin}/watch?v=${encodeURIComponent(entry.id)}`;
      }
      if (!/^https?:\/\//i.test(entryUrl)) return null;
      return {
        id: String(entry.id || idx + 1),
        url: entryUrl,
        title: typeof entry.title === 'string' && entry.title ? entry.title : `Video ${idx + 1}`,
        duration: typeof entry.duration === 'number' ? entry.duration : undefined,
      };
    })
    .filter(Boolean);
  return {
    ok: true,
    isPlaylist: true,
    hasPlaylist: true,
    resolvedUrl: targetUrl,
    title: typeof info?.title === 'string' ? info.title : 'Playlist',
    entries,
    options: [
      { value: '1080', label: '1080p (Full HD)', size: null },
      { value: '720', label: '720p (HD)', size: null },
      { value: '480', label: '480p (SD)', size: null },
      { value: '360', label: '360p', size: null },
    ],
  };
}

async function inspectWithYtdlp(targetUrl, refArgs, env, ytdlp) {
  const { stdout } = await execFileAsync(
    ytdlp,
    ['-J', '--no-playlist', '--no-warnings', ...refArgs, targetUrl],
    {
      env,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  const info = JSON.parse(stdout);
  if (info?._type === 'playlist' && Array.isArray(info.entries)) {
    return await inspectPlaylistWithYtdlp(targetUrl, refArgs, env, ytdlp);
  }
  const formats = Array.isArray(info?.formats) ? info.formats : [];
  const heights = new Map();
  let bestAudioSize = 0;
  for (const f of formats) {
    if (f.vcodec === 'none' && f.acodec && f.acodec !== 'none') {
      const sz = Number(f.filesize || f.filesize_approx || 0);
      if (sz > bestAudioSize) bestAudioSize = sz;
      continue;
    }
    if (!f.vcodec || f.vcodec === 'none') continue;
    const w = Number(f.width || 0);
    const h = Number(f.height || 0);
    const res = w > 0 && h > 0 ? Math.min(w, h) : h || w;
    if (!res || res < 144) continue;
    const standard =
      [2160, 1440, 1080, 720, 480, 360, 240, 144].find((s) => Math.abs(s - res) <= 20) ?? res;
    const sz = Number(f.filesize || f.filesize_approx || 0);
    const prev = heights.get(standard) ?? 0;
    if (sz > prev) heights.set(standard, sz);
  }
  const options = [...heights.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([height, videoSize]) => ({
      value: String(height),
      label:
        height >= 2160
          ? `${height}p (4K)`
          : height === 1440
            ? '1440p (QHD)'
            : height === 1080
              ? '1080p (Full HD)'
              : height === 720
                ? '720p (HD)'
                : `${height}p`,
      size: videoSize ? videoSize + bestAudioSize : null,
    }));
  return {
    ok: true,
    isPlaylist: false,
    hasPlaylist: Boolean(urlHasPlaylist(targetUrl)),
    resolvedUrl: targetUrl,
    title: typeof info?.title === 'string' ? info.title : undefined,
    duration: typeof info?.duration === 'number' ? info.duration : undefined,
    options,
    audioSize: bestAudioSize || null,
  };
}

async function ytInspect(url, referer, playlistMode) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url))
    throw new Error('Only http(s) URLs are supported.');
  const ytdlp = await findBinary('yt-dlp');
  if (!ytdlp) throw new Error('yt-dlp is not installed.');
  const env = hostEnv();
  const hasReferer =
    typeof referer === 'string' && /^https?:\/\//i.test(referer) && referer !== url;
  const refArgs = hasReferer ? ['--referer', referer] : [];

  const plKind = urlHasPlaylist(url);
  if (playlistMode || plKind === 'pure') {
    return await inspectPlaylistWithYtdlp(url, refArgs, env, ytdlp);
  }

  // Prefer the page URL when yt-dlp has a native extractor for it (avoids 2s preview/chunk URLs).
  if (hasReferer && !/\.(m3u8|mpd)(?:$|[?#])/i.test(url)) {
    try {
      const pagePlKind = urlHasPlaylist(referer);
      if (playlistMode || pagePlKind === 'pure') {
        return await inspectPlaylistWithYtdlp(referer, [], env, ytdlp);
      }
      const pageResult = await inspectWithYtdlp(referer, [], env, ytdlp);
      if (pageResult.options.length > 0 || (pageResult.duration ?? 0) > 15) {
        return pageResult;
      }
    } catch {
      /* no native extractor for referer; fall back to direct media URL */
    }
  }
  return await inspectWithYtdlp(url, refArgs, env, ytdlp);
}

async function ytDownload(id, url, folderName, subfolder, quality, referer, resumeTemplate) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url))
    throw new Error('Only http(s) URLs are supported.');
  const ytdlp = await findBinary('yt-dlp');
  if (!ytdlp)
    throw new Error(
      process.platform === 'darwin'
        ? 'yt-dlp is not installed. Run: brew install yt-dlp ffmpeg'
        : 'yt-dlp is not installed on this system.',
    );
  const ffmpeg = await findBinary('ffmpeg');
  const outDir = await resolveKnownFolder(folderName, subfolder);
  const { format, sort, merge } = ytFormatFor(quality);
  const refArgs =
    typeof referer === 'string' && /^https?:\/\//i.test(referer) ? ['--referer', referer] : [];
  const env = hostEnv();

  let outTemplate = join(outDir, '%(title).120B.%(ext)s');
  if (typeof resumeTemplate === 'string' && resumeTemplate && !resumeTemplate.includes('..')) {
    outTemplate = join(outDir, basename(resumeTemplate));
  } else {
    try {
      const { stdout: nameOut } = await execFileAsync(
        ytdlp,
        [
          '--no-playlist',
          '--no-warnings',
          '--get-filename',
          '-f',
          format,
          ...(sort ? ['-S', sort] : []),
          ...(merge ? ['--merge-output-format', 'mp4'] : []),
          ...refArgs,
          '-o',
          outTemplate,
          url,
        ],
        { env },
      );
      const predicted = nameOut.trim().split(/\r?\n/)[0]?.trim();
      if (predicted && (await exists(predicted))) {
        const dot = predicted.lastIndexOf('.');
        const ext = merge ? '.mp4' : dot >= 0 ? predicted.slice(dot) : '';
        const base = dot >= 0 ? predicted.slice(0, dot) : predicted;
        let n = 1;
        while (await exists(`${base} (${n})${ext}`)) n++;
        outTemplate = join(outDir, `%(title).120B (${n}).%(ext)s`);
      }
    } catch {
      /* fallback to default template */
    }
  }

  const args = [
    '--no-playlist',
    '--continue',
    '--newline',
    '--progress',
    '--retries',
    '10',
    '--fragment-retries',
    '10',
    '--concurrent-fragments',
    '2',
    '--progress-template',
    'download:FLUX_PROG:%(progress.downloaded_bytes)s:%(progress.total_bytes)s:%(progress.total_bytes_estimate)s:%(progress.speed)s',
    '-f',
    format,
    ...(sort ? ['-S', sort] : []),
    ...(merge ? ['--merge-output-format', 'mp4'] : []),
    ...refArgs,
    '-o',
    outTemplate,
    '--print',
    'after_move:FLUX_DONE:%(filepath)s',
  ];
  if (ffmpeg) args.push('--ffmpeg-location', dirname(ffmpeg));
  args.push(url);

  if (typeof id === 'string' && id) {
    pausedYt.delete(id);
    canceledYt.delete(id);
  }
  const child = spawn(ytdlp, args, { env });
  if (typeof id === 'string' && id) activeYt.set(id, child);
  writeMessage({ type: 'yt-started', id, outTemplate: basename(outTemplate) });

  let outBuf = '';
  let errBuf = '';
  let finished = false;
  let lastProgressAt = 0;

  const cleanup = () => {
    if (typeof id === 'string' && id) activeYt.delete(id);
  };

  child.stdout.on('data', (chunk) => {
    outBuf += chunk.toString('utf8');
    const lines = outBuf.split(/\r?\n/);
    outBuf = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('FLUX_PROG:')) {
        const now = Date.now();
        if (now - lastProgressAt < 400) continue;
        lastProgressAt = now;
        const [, dlRaw, totRaw, estRaw, spdRaw] = line.split(':');
        const downloaded = Number(dlRaw) || 0;
        const total = Number(totRaw) || Number(estRaw) || null;
        const speed = Math.round(Number(spdRaw) || 0);
        writeMessage({ type: 'yt-progress', id, downloaded, total, speed });
      } else if (line.startsWith('FLUX_DONE:')) {
        const filepath = line.slice('FLUX_DONE:'.length).trim();
        if (filepath && !filepath.endsWith('.part')) {
          finished = true;
          cleanup();
          writeMessage({
            type: 'yt-done',
            id,
            filepath,
            filename: basename(filepath),
            folder: outDir,
          });
        }
      }
    }
  });

  child.stderr.on('data', (chunk) => {
    errBuf = (errBuf + chunk.toString('utf8')).slice(-2000);
  });

  child.on('error', (error) => {
    cleanup();
    if (!finished) {
      finished = true;
      writeMessage({ type: 'yt-error', id, error: error.message });
    }
  });

  child.on('close', (code) => {
    cleanup();
    if (typeof id === 'string' && pausedYt.has(id)) {
      pausedYt.delete(id);
      finished = true;
      writeMessage({ type: 'yt-paused', id });
      return;
    }
    if (typeof id === 'string' && canceledYt.has(id)) {
      canceledYt.delete(id);
      finished = true;
      return;
    }
    if (!finished) {
      finished = true;
      const tail = errBuf
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-2)
        .join(' ');
      writeMessage({
        type: 'yt-error',
        id,
        error: tail || `yt-dlp exited with code ${code ?? 1}.`,
      });
    }
  });

  return { ok: true, started: true, id, outTemplate: basename(outTemplate) };
}

function sanitizeSaveFilename(input) {
  const raw = typeof input === 'string' ? input : 'download';
  let name = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!name) name = 'download';
  if (Buffer.byteLength(name, 'utf8') > 200) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && Buffer.byteLength(name.slice(dot), 'utf8') <= 24 ? name.slice(dot) : '';
    const room = 200 - Buffer.byteLength(ext, 'utf8');
    let stem = '';
    for (const ch of name.slice(0, ext ? dot : name.length)) {
      if (Buffer.byteLength(stem + ch, 'utf8') > room) break;
      stem += ch;
    }
    name = (stem.replace(/[. ]+$/g, '') || 'download') + ext;
  }
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name)) name = `_${name}`;
  return name;
}

function numberedSaveFilename(filename, n) {
  const clean = sanitizeSaveFilename(filename);
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 && Buffer.byteLength(clean.slice(dot), 'utf8') <= 24 ? clean.slice(dot) : '';
  const suffix = ` (${n})`;
  const room = 200 - Buffer.byteLength(suffix, 'utf8') - Buffer.byteLength(ext, 'utf8');
  let stem = '';
  for (const ch of clean.slice(0, ext ? dot : clean.length)) {
    if (Buffer.byteLength(stem + ch, 'utf8') > room) break;
    stem += ch;
  }
  return (stem.replace(/[. ]+$/g, '') || 'download') + suffix + ext;
}

async function saveBegin(id, folderName, subfolders, filename) {
  if (typeof id !== 'string' || !id || id.length > 128) throw new Error('Invalid save id.');
  if (activeSaves.has(id)) throw new Error('Save session already exists.');
  const sub = Array.isArray(subfolders) ? subfolders.join('/') : subfolders;
  const dir = await resolveKnownFolder(folderName, sub);
  const cleanName = sanitizeSaveFilename(filename);
  const tempName = `.flux-${randomBytes(8).toString('hex')}.part`;
  const tempPath = join(dir, tempName);
  const handle = await open(tempPath, 'wx');
  activeSaves.set(id, { handle, tempPath, dir, filename: cleanName, closed: false });
  return { ok: true, id, dir, filename: cleanName };
}

async function saveChunk(id, data) {
  const session = typeof id === 'string' ? activeSaves.get(id) : undefined;
  if (!session || session.closed) throw new Error('Save session not found.');
  if (typeof data !== 'string') throw new Error('Invalid chunk data.');
  const buf = Buffer.from(data, 'base64');
  if (buf.length > MAX_SAVE_CHUNK_BYTES) throw new Error('Save chunk too large.');
  let offset = 0;
  while (offset < buf.length) {
    const { bytesWritten } = await session.handle.write(buf, offset, buf.length - offset);
    if (bytesWritten <= 0) throw new Error('Short write to destination.');
    offset += bytesWritten;
  }
  return { ok: true, id };
}

async function saveCommit(id) {
  const session = typeof id === 'string' ? activeSaves.get(id) : undefined;
  if (!session) throw new Error('Save session not found.');
  activeSaves.delete(id);
  if (!session.closed) {
    session.closed = true;
    await session.handle.close();
  }
  try {
    let finalName = session.filename;
    let finalPath = join(session.dir, finalName);
    for (let taken = 0; taken < 10000; taken++) {
      finalName = taken === 0 ? session.filename : numberedSaveFilename(session.filename, taken);
      finalPath = join(session.dir, finalName);
      try {
        await link(session.tempPath, finalPath);
        await unlink(session.tempPath).catch(() => undefined);
        return { ok: true, id, path: finalPath, filename: finalName, folder: session.dir };
      } catch (error) {
        if (error && error.code === 'EEXIST') continue;
        // Fallback for filesystems without hard links (e.g. FAT32/exFAT): check then rename.
        if (error && ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EINVAL'].includes(error.code)) {
          if (await exists(finalPath)) continue;
          await rename(session.tempPath, finalPath);
          return { ok: true, id, path: finalPath, filename: finalName, folder: session.dir };
        }
        throw error;
      }
    }
    throw new Error('Too many files share this filename. Use Save As.');
  } catch (error) {
    await unlink(session.tempPath).catch(() => undefined);
    throw error;
  }
}

async function saveAbort(id) {
  const session = typeof id === 'string' ? activeSaves.get(id) : undefined;
  if (!session) return { ok: true, id };
  activeSaves.delete(id);
  if (!session.closed) {
    session.closed = true;
    await session.handle.close().catch(() => undefined);
  }
  await unlink(session.tempPath).catch(() => undefined);
  return { ok: true, id };
}

async function abortAllSaves() {
  await Promise.all([...activeSaves.keys()].map((id) => saveAbort(id)));
}

async function handle(message) {
  if (!message || typeof message !== 'object') return { ok: false, error: 'Invalid request.' };
  switch (message.type) {
    case 'ping': {
      const ytdlp = await findBinary('yt-dlp');
      const ytdlpVersion = await readYtDlpVersion(ytdlp);
      return {
        ok: true,
        version: VERSION,
        platform: process.platform,
        ytdlp: !!ytdlp,
        ytdlpVersion,
      };
    }
    case 'yt-update':
      return await updateYtDlp();
    case 'pick-folder': {
      const folder = await pickFolder();
      if (!folder) return { ok: false, canceled: true };
      await access(folder, constants.W_OK);
      return { ok: true, path: folder };
    }
    case 'open-folder':
      await openFolder(message.path);
      return { ok: true };
    case 'reveal-file': {
      const found = await findSavedFile(
        message.path,
        message.folderName,
        message.subfolder,
        message.filename,
      );
      if (!found) return { ok: false, error: 'Could not locate the saved file on disk.' };
      await revealFile(found);
      return { ok: true, path: found };
    }
    case 'save-begin':
      return await saveBegin(message.id, message.folderName, message.subfolders, message.filename);
    case 'save-chunk':
      return await saveChunk(message.id, message.data);
    case 'save-commit':
      return await saveCommit(message.id);
    case 'save-abort':
      return await saveAbort(message.id);
    case 'yt-inspect':
      return await ytInspect(message.url, message.referer, !!message.playlist);
    case 'yt-download':
      return await ytDownload(
        message.id,
        message.url,
        message.folderName,
        message.subfolder,
        message.quality,
        message.referer,
        message.resumeTemplate,
      );
    case 'yt-pause': {
      const id = typeof message.id === 'string' ? message.id : '';
      const child = id ? activeYt.get(id) : undefined;
      if (child) {
        pausedYt.add(id);
        activeYt.delete(id);
        child.kill('SIGTERM');
      }
      return { ok: true };
    }
    case 'yt-cancel': {
      const id = typeof message.id === 'string' ? message.id : '';
      const child = id ? activeYt.get(id) : undefined;
      if (child) {
        canceledYt.add(id);
        activeYt.delete(id);
        child.kill('SIGTERM');
      }
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unsupported command.' };
  }
}

let buffer = Buffer.alloc(0);
let saveQueue = Promise.resolve();
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = buffer.readUInt32LE(0);
    if (length === 0 || length > MAX_MESSAGE_BYTES) {
      writeMessage({ ok: false, error: 'Message size out of bounds.' });
      process.exit(1);
    }
    if (buffer.length < 4 + length) break;
    const raw = buffer.subarray(4, 4 + length).toString('utf8');
    buffer = buffer.subarray(4 + length);
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      writeMessage({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const isSaveCmd =
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.type === 'string' &&
      parsed.type.startsWith('save-');
    const run = async () => {
      try {
        const reply = await handle(parsed);
        writeMessage(
          isSaveCmd && typeof parsed.id === 'string' && reply && reply.id === undefined
            ? { ...reply, id: parsed.id }
            : reply,
        );
      } catch (error) {
        writeMessage({
          ok: false,
          ...(isSaveCmd && typeof parsed.id === 'string' ? { id: parsed.id } : {}),
          error: error instanceof Error ? error.message : String(error),
        });
      }
    };
    if (isSaveCmd) {
      saveQueue = saveQueue.then(run, run);
    } else {
      void run();
    }
  }
});
process.stdin.on('end', () => {
  saveQueue = saveQueue.then(abortAllSaves, abortAllSaves);
});
process.stdin.on('close', () => {
  void abortAllSaves();
});
