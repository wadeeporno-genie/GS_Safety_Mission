import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
await rm(resolve(root, 'dist'), { recursive: true, force: true });
await mkdir(resolve(root, 'dist'), { recursive: true });
await cp(resolve(root, 'public'), resolve(root, 'dist'), { recursive: true });
await cp(resolve(root, 'docs/ADMIN_GUIDE_TH.html'), resolve(root, 'dist/guide.html'));
console.log('Built dist/ with the player game, admin editor and live display. Netlify Functions are deployed separately from netlify/functions/.');
