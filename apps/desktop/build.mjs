import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { build } from 'esbuild';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
// The Google client for sign-in, from .env (see .env.example). Without it the app says sign-in is not set up.
const env = { ...(existsSync(at('./.env')) ? parseEnv(readFileSync(at('./.env'), 'utf8')) : {}), ...process.env };
const define = Object.fromEntries(
  // UNINOTE_TRIAL=1 makes a copy for trying the installer, which keeps away from the real app and its data.
  ['GOOGLE_DESKTOP_CLIENT_ID', 'GOOGLE_DESKTOP_CLIENT_SECRET', 'UNINOTE_TRIAL'].map((name) => [`process.env.${name}`, JSON.stringify(env[name] ?? '')]),
);

await build({
  entryPoints: { main: at('./src/main.ts'), preload: at('./src/preload.ts') },
  outdir: at('./dist'),
  outExtension: { '.js': '.cjs' },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node24',
  external: ['electron'],
  define,
  logLevel: 'warning',
});
