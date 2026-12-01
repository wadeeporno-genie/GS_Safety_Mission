export function createMemoryStore() {
  const rows = new Map();
  return {
    async get(key) { const row = rows.get(key); return row ? structuredClone(row) : null; },
    async insert(key, value) {
      if (rows.has(key)) return false;
      rows.set(key, { key, value: structuredClone(value), version: 1 });
      return true;
    },
    async cas(key, version, value) {
      const row = rows.get(key);
      if (!row || row.version !== version) return false;
      rows.set(key, { key, value: structuredClone(value), version: version + 1 });
      return true;
    },
    async list(prefix) {
      return [...rows.values()].filter(row => row.key.startsWith(prefix)).map(row => structuredClone(row));
    },
    async delete(key) { rows.delete(key); },
    close() {},
  };
}

export function createMemoryFiles() {
  const files = new Map();
  return {
    async put(id, bytes, contentType) { files.set(id, { bytes: new Uint8Array(bytes), contentType }); },
    async get(id) { return files.get(id) ?? null; },
  };
}
