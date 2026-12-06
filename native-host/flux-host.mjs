#!/usr/bin/env node
/**
 * Flux optional Native Messaging Host.
 * Speaks Chrome's 4-byte length-prefixed JSON protocol over stdin/stdout.
 */
import { access, constants, mkdir, stat } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const hostDir = dirname(fileURLToPath(import.meta.url));
const VERSION = '1.1.0';
const MAX_MESSAGE_BYTES = 1024 * 1024;
const activeYt = new Map();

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
        const { stdout } = await execFileAsync(cmd, [name]);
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
    resolvedUrl: targetUrl,
    title: typeof info?.title === 'string' ? info.title : undefined,
    duration: typeof info?.duration === 'number' ? info.duration : undefined,
    options,
    audioSize: bestAudioSize || null,
  };
}

async function ytInspect(url, referer) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url))
    throw new Error('Only http(s) URLs are supported.');
  const ytdlp = await findBinary('yt-dlp');
  if (!ytdlp) throw new Error('yt-dlp is not installed.');
  const extraPath =
    process.platform === 'win32' ? '' : '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin';
  const env = {
    ...process.env,
    PATH: extraPath ? `${extraPath}:${process.env.PATH ?? ''}` : process.env.PATH,
  };
  const hasReferer =
    typeof referer === 'string' && /^https?:\/\//i.test(referer) && referer !== url;
  const refArgs = hasReferer ? ['--referer', referer] : [];
  // Prefer the page URL when yt-dlp has a native extractor for it (avoids 2s preview/chunk URLs).
  if (hasReferer && !/\.(m3u8|mpd)(?:$|[?#])/i.test(url)) {
    try {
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

async function ytDownload(id, url, folderName, subfolder, quality, referer) {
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
  const args = [
    '--no-playlist',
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
    join(outDir, '%(title).120B.%(ext)s'),
    '--print',
    'after_move:FLUX_DONE:%(filepath)s',
  ];
  if (ffmpeg) args.push('--ffmpeg-location', dirname(ffmpeg));
  args.push(url);

  const extraPath =
    process.platform === 'win32' ? '' : '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin';
  const env = {
    ...process.env,
    PATH: extraPath ? `${extraPath}:${process.env.PATH ?? ''}` : process.env.PATH,
  };

  let outTemplate = join(outDir, '%(title).120B.%(ext)s');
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
  args[args.indexOf('-o') + 1] = outTemplate;

  const child = spawn(ytdlp, args, { env });
  if (typeof id === 'string' && id) activeYt.set(id, child);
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

  return { ok: true, started: true, id };
}

async function handle(message) {
  if (!message || typeof message !== 'object') return { ok: false, error: 'Invalid request.' };
  switch (message.type) {
    case 'ping': {
      const ytdlp = await findBinary('yt-dlp');
      return { ok: true, version: VERSION, platform: process.platform, ytdlp: !!ytdlp };
    }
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
    case 'yt-inspect':
      return await ytInspect(message.url, message.referer);
    case 'yt-download':
      return await ytDownload(
        message.id,
        message.url,
        message.folderName,
        message.subfolder,
        message.quality,
        message.referer,
      );
    case 'yt-cancel': {
      const child = typeof message.id === 'string' ? activeYt.get(message.id) : undefined;
      if (child) {
        activeYt.delete(message.id);
        child.kill('SIGTERM');
      }
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unsupported command.' };
  }
}

let buffer = Buffer.alloc(0);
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
    void (async () => {
      try {
        const msg = JSON.parse(raw);
        writeMessage(await handle(msg));
      } catch (error) {
        writeMessage({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
  }
});
