import { access, readdir, readFile } from 'node:fs/promises';
import { resolve, relative, extname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const failures = [];
const checked = [];
const required = [
  'package.json', 'package-lock.json', 'netlify.toml', 'public/index.html',
  'server/api.mjs', 'server/default-config.mjs', 'server/storage-netlify.mjs',
  'server/storage-sqlite.mjs', 'netlify/functions/api.mjs',
  'netlify/database/migrations/0001_hazard_records.sql',
  'scripts/build.mjs', 'scripts/dev.mjs', 'scripts/setup-local.mjs',
  'docs/README_TH.md', 'docs/ADMIN_GUIDE_TH.html', 'docs/ARCHITECTURE.md',
];
for (const name of required) {
  try { await access(resolve(root, name)); } catch { failures.push(`Missing required release file: ${name}`); }
}

async function walk(directory) {
  const files = [];
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return files; throw error; }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const file = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) { failures.push(`Release source contains a symbolic link: ${relative(root, file)}`); continue; }
    if (entry.isDirectory()) files.push(...await walk(file));
    else files.push(file);
  }
  return files;
}

for (const folder of ['public', 'server', 'netlify/functions', 'scripts', 'tests']) {
  for (const file of await walk(resolve(root, folder))) {
    if (!['.js', '.mjs', '.cjs'].includes(extname(file))) continue;
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (check.status !== 0) failures.push(`JavaScript syntax error in ${relative(root, file)}:\n${check.stderr || check.stdout}`);
    checked.push(file);
  }
}

for (const folder of ['public', 'dist']) {
  const files = await walk(resolve(root, folder));
  for (const file of files) {
    const name = basename(file);
    const rel = relative(resolve(root, folder), file);
    if (/^\.env(?:\.|$)/.test(name) || /\.(?:sqlite|sqlite3|db)(?:-wal|-shm)?$/.test(name) || /^(?:server|netlify|\.data|\.git)(?:\/|\\)/.test(rel)) {
      failures.push(`Private runtime/source file found in publish directory: ${relative(root, file)}`);
    }
    if (!['.html', '.js', '.mjs', '.json', '.css', '.txt', '.md'].includes(extname(file))) continue;
    const text = await readFile(file, 'utf8');
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) failures.push(`Private key found in publish directory: ${relative(root, file)}`);
    if (/(?:ADMIN_PASSWORD|SESSION_SECRET|MONITOR_TOKEN)\s*[:=]\s*["'][^"'\r\n]{12,}["']/.test(text)) failures.push(`A literal runtime secret may be embedded in ${relative(root, file)}`);
  }
}

try {
  const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
  for (const name of ['@netlify/database', '@netlify/blobs']) {
    if (!pkg.dependencies?.[name]) failures.push(`Required runtime dependency missing: ${name}`);
  }
  const html = await readFile(resolve(root, 'public/index.html'), 'utf8');
  if (!/<html\b[^>]*\blang=["']th["']/i.test(html)) failures.push('Player document must identify Thai as its language.');
  if (!/<meta\b[^>]*\bname=["']viewport["']/i.test(html)) failures.push('Responsive viewport metadata missing.');
  for (const match of html.matchAll(/(?:src|href)=["'](\/[^"'#?]+)["']/g)) {
    const url = match[1];
    if (!/\.(?:js|mjs|css|svg|png|jpg|webp|ttf|woff2?)$/i.test(url)) continue;
    try { await access(resolve(root, 'public', '.' + url)); }
    catch { failures.push(`Asset linked from index.html is missing: ${url}`); }
  }
} catch (error) { failures.push(`Cannot validate release metadata: ${error.message}`); }

if (failures.length) {
  console.error(`Release check failed (${failures.length}):\n` + failures.map(item => `- ${item}`).join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Release check passed: required project files, ${checked.length} JavaScript sources, public asset links, and publish-directory secret checks.`);
}
