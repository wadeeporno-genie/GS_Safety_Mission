import { randomBytes } from 'node:crypto';
import { writeFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
const file = resolve(import.meta.dirname, '../.env');
try { await access(file); console.log('Existing .env preserved. Run npm run dev.'); process.exit(0); } catch {}
const password = randomBytes(15).toString('base64url');
await writeFile(file, `ADMIN_PASSWORD=${password}\nSESSION_SECRET=${randomBytes(48).toString('base64url')}\nMONITOR_TOKEN=${randomBytes(32).toString('base64url')}\n`, { mode: 0o600, flag: 'wx' });
console.log('Local setup ready. Keep this local admin password private:');
console.log(password);
console.log('Run npm run dev and open /admin. This local password is NOT your Netlify password.');
