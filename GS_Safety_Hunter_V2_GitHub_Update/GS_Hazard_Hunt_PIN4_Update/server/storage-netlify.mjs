import { getDatabase } from '@netlify/database';
import { getStore } from '@netlify/blobs';

export function createNetlifyStore() {
  const db = getDatabase();
  const decode = row => row ? ({ key: row.key, value: JSON.parse(row.payload), version: Number(row.version) }) : null;
  return {
    async get(key) {
      const rows = await db.sql.unsafe('SELECT key,payload,version FROM hazard_records WHERE key=$1', [key]);
      return decode(rows[0]);
    },
    async insert(key, value) {
      const rows = await db.sql.unsafe('INSERT INTO hazard_records(key,payload,version,updated_at) VALUES($1,$2,1,$3) ON CONFLICT(key) DO NOTHING RETURNING key', [key, JSON.stringify(value), Date.now()]);
      return rows.length === 1;
    },
    async cas(key, version, value) {
      const rows = await db.sql.unsafe('UPDATE hazard_records SET payload=$1,version=version+1,updated_at=$2 WHERE key=$3 AND version=$4 RETURNING key', [JSON.stringify(value), Date.now(), key, version]);
      return rows.length === 1;
    },
    async list(prefix) {
      const rows = await db.sql.unsafe('SELECT key,payload,version FROM hazard_records WHERE key >= $1 AND key < $2 ORDER BY key', [prefix, prefix + '\uffff']);
      return rows.map(decode);
    },
    async delete(key) { await db.sql.unsafe('DELETE FROM hazard_records WHERE key=$1', [key]); },
    close() {},
  };
}

export function createNetlifyFiles() {
  const bucket = getStore({ name: 'gs-hazard-images', consistency: 'strong' });
  return {
    async put(id, bytes, contentType) {
      // A Buffer can share a larger backing allocation. Send only this view's bytes
      // in the ArrayBuffer shape supported by the Netlify Blobs SDK.
      const body = bytes instanceof ArrayBuffer
        ? bytes
        : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      await bucket.set(id, body, { metadata: { contentType } });
    },
    async get(id) {
      const result = await bucket.getWithMetadata(id, { type: 'arrayBuffer' });
      return result ? { bytes: result.data, contentType: result.metadata.contentType } : null;
    },
  };
}
