import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CACHE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const defaultDirectory = fileURLToPath(new URL('./data/cache/', import.meta.url));

export class JsonCache {
  constructor(directory = process.env.CITATION_ATLAS_CACHE_DIR || defaultDirectory, now = Date.now) {
    this.directory = directory;
    this.now = now;
  }

  filename(namespace, key) {
    const hash = createHash('sha256').update(key).digest('hex');
    return join(this.directory, namespace, hash + '.json');
  }

  async read(namespace, key, { allowExpired = false } = {}) {
    try {
      const entry = JSON.parse(await readFile(this.filename(namespace, key), 'utf8'));
      const age = this.now() - Date.parse(entry.retrievedAt);
      if (entry.key !== key || !Number.isFinite(age) || age < 0 || !('value' in entry)) return null;
      if (!allowExpired && age >= CACHE_YEAR_MS) return null;
      return { ...entry, expired: age >= CACHE_YEAR_MS };
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  }

  async write(namespace, key, value, retrievedAt = new Date(this.now()).toISOString()) {
    const file = this.filename(namespace, key);
    await mkdir(join(this.directory, namespace), { recursive: true, mode: 0o700 });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, JSON.stringify({ key, retrievedAt, value }, null, 2), { mode: 0o600 });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
    return { key, retrievedAt, value, expired: false };
  }

  async getOrFetch(namespace, key, retrieve, onRetrieve = async () => {}) {
    const existing = await this.read(namespace, key);
    if (existing) return existing;
    const value = await retrieve();
    const retrievedAt = new Date(this.now()).toISOString();
    await onRetrieve(value, retrievedAt);
    return this.write(namespace, key, value, retrievedAt);
  }
}
