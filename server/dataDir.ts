import fs from 'fs';
import path from 'path';

let warnedSplitDb = false;

/**
 * Resolves the single persistent data directory for Vybe Connect.
 * Priority:
 * 1. VYBE_DATA_DIR (explicit override)
 * 2. RAILWAY_VOLUME_MOUNT_PATH (persistent volume on Railway)
 *    - Uses <mount>/.vybe-data unless <mount>/vybe.sqlite already exists directly at mount root.
 * 3. <cwd>/.vybe-data (default local/self-hosted directory)
 */
export function getVybeDataDir(): string {
  const explicit = process.env.VYBE_DATA_DIR?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }

  const railwayMount = process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
  if (railwayMount) {
    const resolvedMount = path.resolve(railwayMount);
    const nestedDir = path.resolve(resolvedMount, '.vybe-data');
    const rootDb = path.resolve(resolvedMount, 'vybe.sqlite');
    const rootStagingDb = path.resolve(resolvedMount, 'vybe.staging.sqlite');
    if (fs.existsSync(nestedDir)) {
      return nestedDir;
    }
    if (fs.existsSync(rootDb) || fs.existsSync(rootStagingDb)) {
      return resolvedMount;
    }
    return nestedDir;
  }

  return path.resolve(process.cwd(), '.vybe-data');
}

export function resolveUploadsDir(): string {
  return path.resolve(getVybeDataDir(), 'uploads');
}

export function resolvePrivateUploadsDir(): string {
  return path.resolve(getVybeDataDir(), 'private-uploads');
}

export function resolveSoundsDir(): string {
  return path.resolve(getVybeDataDir(), 'sounds');
}

export function resolveLocalKeyFile(): string {
  return path.resolve(getVybeDataDir(), '.local-encryption.key');
}

export function warnIfSplitDatabaseFiles(selectedDbPath: string, dataDir: string): void {
  if (warnedSplitDb || process.env.NODE_ENV === 'test') return;
  const prodFile = path.resolve(dataDir, 'vybe.sqlite');
  const stagingFile = path.resolve(dataDir, 'vybe.staging.sqlite');
  if (fs.existsSync(prodFile) && fs.existsSync(stagingFile)) {
    warnedSplitDb = true;
    console.warn(
      `[Vybe DB] Both vybe.sqlite and vybe.staging.sqlite exist in ${dataDir}. Active DB: ${selectedDbPath}. Verify APP_ENV/VYBE_DB_PATH so content is not read from the wrong database.`
    );
  }
}
