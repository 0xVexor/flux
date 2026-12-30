/**
 * Discovers installed Flux extension origins across Chromium-based browser profiles.
 * Handles both packed extensions (Preferences / inline manifest) and unpacked extensions
 * (Secure Preferences / external manifest.json at info.path).
 */
import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export const EXT_ID_RE = /^[a-p]{32}$/;
export const ORIGIN_RE = /^chrome-extension:\/\/[a-p]{32}\/$/;
export const FIXED_EXTENSION_ID = 'naojjhhlocgbkbdkpkfljheahdcebhdi';
export const FIXED_ORIGINS = [`chrome-extension://${FIXED_EXTENSION_ID}/`];
const FLUX_NAME_RE = /\bflux\b/i;

export async function isFluxExtension(info, profileDir) {
  const inlineName = String(info?.manifest?.name || '');
  if (FLUX_NAME_RE.test(inlineName)) return true;
  const extPath = typeof info?.path === 'string' ? info.path.trim() : '';
  if (!extPath) return false;
  const resolved = isAbsolute(extPath) ? extPath : join(profileDir, 'Extensions', extPath);
  try {
    const manifest = JSON.parse(await readFile(join(resolved, 'manifest.json'), 'utf8'));
    return FLUX_NAME_RE.test(String(manifest?.name || ''));
  } catch {
    return false;
  }
}

export async function discoverChromiumOrigins(userDataDirs) {
  const origins = new Set(FIXED_ORIGINS);
  for (const userData of userDataDirs) {
    try {
      for (const entry of await readdir(userData, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const profileDir = join(userData, entry.name);
        for (const fileName of ['Preferences', 'Secure Preferences']) {
          const prefPath = join(profileDir, fileName);
          try {
            const data = JSON.parse(await readFile(prefPath, 'utf8'));
            const settings = data?.extensions?.settings || {};
            for (const [id, info] of Object.entries(settings)) {
              if (EXT_ID_RE.test(id) && (await isFluxExtension(info, profileDir))) {
                origins.add(`chrome-extension://${id}/`);
              }
            }
          } catch {
            /* ignore unreadable or absent profile preference file */
          }
        }
      }
    } catch {
      /* browser not installed */
    }
  }
  return origins;
}

export async function mergeAllowedOrigins(manifestPath, discovered) {
  const merged = new Set(discovered);
  try {
    const existing = JSON.parse(await readFile(manifestPath, 'utf8'));
    for (const origin of existing?.allowed_origins || []) {
      if (typeof origin === 'string' && ORIGIN_RE.test(origin)) {
        merged.add(origin);
      }
    }
  } catch {
    /* no existing manifest */
  }
  return merged;
}
