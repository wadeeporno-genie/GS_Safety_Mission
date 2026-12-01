import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';

export function createSqliteStore(filename) {
  mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  // Local development schema only. Production schema is applied by Netlify migrations.
  db.exec('CREATE TABLE IF NOT EXISTS hazard_records (key TEXT PRIMARY KEY, payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL)');
  const decode = row => row ? ({ key: row.key, value: JSON.parse(row.payload), version: Number(row.version) }) : null;
  return {
    async get(key) { return decode(db.prepare('SELECT key,payload,version FROM hazard_records WHERE key=?').get(key)); },
    async insert(key, value) {
      return db.prepare('INSERT INTO hazard_records(key,payload,version,updated_at) VALUES(?,?,1,?) ON CONFLICT(key) DO NOTHING').run(key, JSON.stringify(value), Date.now()).changes === 1;
    },
    async cas(key, version, value) {
      return db.prepare('UPDATE hazard_records SET payload=?,version=version+1,updated_at=? WHERE key=? AND version=?').run(JSON.stringify(value), Date.now(), key, version).changes === 1;
    },
    async list(prefix) {
      return db.prepare('SELECT key,payload,version FROM hazard_records WHERE key >= ? AND key < ? ORDER BY key').all(prefix, prefix + '\uffff').map(decode);
    },
    async delete(key) { db.prepare('DELETE FROM hazard_records WHERE key=?').run(key); },
    close() { db.close(); },
  };
}

export function createLocalFiles(directory) {
  const valid = id => /^[a-f0-9]{40}\.(?:png|jpg|webp)$/.test(id);
  return {
    async put(id, bytes, contentType) {
      if (!valid(id)) throw new Error('Invalid image key');
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, id), new Uint8Array(bytes));
      await writeFile(join(directory, id + '.json'), JSON.stringify({ contentType }));
    },
    async get(id) {
      if (!valid(id)) return null;
      try {
        const [bytes, metadata] = await Promise.all([readFile(join(directory, id)), readFile(join(directory, id + '.json'), 'utf8')]);
        return { bytes, contentType: JSON.parse(metadata).contentType };
      } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
  };
}
