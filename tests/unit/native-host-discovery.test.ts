import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const loadDiscovery = async () => {
  const mod = (await import(
    new URL('../../native-host/discover-origins.mjs', import.meta.url).href
  )) as {
    FIXED_EXTENSION_ID: string;
    FIXED_ORIGINS: string[];
    discoverChromiumOrigins: (dirs: string[]) => Promise<Set<string>>;
    mergeAllowedOrigins: (manifestPath: string, discovered: Set<string>) => Promise<Set<string>>;
  };
  return mod;
};

const tempDirs: string[] = [];
async function makeTemp() {
  const dir = await mkdtemp(join(tmpdir(), 'flux-discovery-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('native host extension origin discovery', () => {
  it('finds unpacked extensions in Secure Preferences via external manifest.json', async () => {
    const root = await makeTemp();
    const userData = join(root, 'Chrome', 'User Data');
    const profile = join(userData, 'Default');
    const unpacked = join(root, 'flux-1.0.0-rc.9');
    await mkdir(profile, { recursive: true });
    await mkdir(unpacked, { recursive: true });
    await writeFile(
      join(unpacked, 'manifest.json'),
      JSON.stringify({ name: 'Flux — Download Manager' }),
      'utf8',
    );
    await writeFile(
      join(profile, 'Secure Preferences'),
      JSON.stringify({
        extensions: {
          settings: {
            dnfmkjlgkhhpfiflbbepmpinnebgbkcm: { path: unpacked, location: 4 },
          },
        },
      }),
      'utf8',
    );

    const { discoverChromiumOrigins, FIXED_ORIGINS } = await loadDiscovery();
    const origins = await discoverChromiumOrigins([userData]);
    expect([...origins].sort()).toEqual(
      [...FIXED_ORIGINS, 'chrome-extension://dnfmkjlgkhhpfiflbbepmpinnebgbkcm/'].sort(),
    );
  });

  it('finds packed extensions in Preferences (inline manifest) and relative Extensions path', async () => {
    const root = await makeTemp();
    const userData = join(root, 'Brave', 'User Data');
    const defaultProfile = join(userData, 'Default');
    const secondProfile = join(userData, 'Profile 2');
    const relExtId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const relExtDir = join(secondProfile, 'Extensions', relExtId, '1.0.0_0');
    await mkdir(defaultProfile, { recursive: true });
    await mkdir(relExtDir, { recursive: true });

    await writeFile(
      join(defaultProfile, 'Preferences'),
      JSON.stringify({
        extensions: {
          settings: {
            bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb: {
              manifest: { name: 'Flux — Download Manager' },
            },
            cccccccccccccccccccccccccccccccc: {
              manifest: { name: 'Influx Tools' },
            },
          },
        },
      }),
      'utf8',
    );
    await writeFile(
      join(relExtDir, 'manifest.json'),
      JSON.stringify({ name: 'flux download manager' }),
      'utf8',
    );
    await writeFile(
      join(secondProfile, 'Secure Preferences'),
      JSON.stringify({
        extensions: {
          settings: {
            [relExtId]: { path: `${relExtId}/1.0.0_0` },
            'not-a-valid-id': { manifest: { name: 'Flux' } },
          },
        },
      }),
      'utf8',
    );

    const { discoverChromiumOrigins, FIXED_ORIGINS } = await loadDiscovery();
    const origins = await discoverChromiumOrigins([userData]);
    expect([...origins].sort()).toEqual(
      [
        ...FIXED_ORIGINS,
        `chrome-extension://${relExtId}/`,
        'chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/',
      ].sort(),
    );
  });

  it('preserves valid existing allowed_origins while ignoring invalid entries', async () => {
    const root = await makeTemp();
    const manifestPath = join(root, 'com.flux.downloader.chrome.json');
    await writeFile(
      manifestPath,
      JSON.stringify({
        allowed_origins: [
          'chrome-extension://dddddddddddddddddddddddddddddddd/',
          'https://evil.example/',
          'chrome-extension://bad/',
        ],
      }),
      'utf8',
    );

    const { mergeAllowedOrigins } = await loadDiscovery();
    const merged = await mergeAllowedOrigins(
      manifestPath,
      new Set(['chrome-extension://eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee/']),
    );
    expect([...merged].sort()).toEqual([
      'chrome-extension://dddddddddddddddddddddddddddddddd/',
      'chrome-extension://eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee/',
    ]);
  });

  it('always includes the fixed extension origin matching public/manifest.json key', async () => {
    const manifestPath = new URL('../../public/manifest.json', import.meta.url);
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { key?: string };
    expect(typeof manifest.key).toBe('string');
    const der = Buffer.from(manifest.key!, 'base64');
    const digest = createHash('sha256').update(der).digest();
    let derivedId = '';
    for (let i = 0; i < 16; i++) {
      const byte = digest[i]!;
      derivedId += String.fromCharCode(97 + (byte >> 4));
      derivedId += String.fromCharCode(97 + (byte & 0xf));
    }
    const { FIXED_EXTENSION_ID, FIXED_ORIGINS, discoverChromiumOrigins } = await loadDiscovery();
    expect(derivedId).toBe(FIXED_EXTENSION_ID);
    const origins = await discoverChromiumOrigins([]);
    expect([...origins]).toEqual(FIXED_ORIGINS);
  });
});
