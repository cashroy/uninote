import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({
  entryPoints: { main: at('./src/main.ts'), preload: at('./src/preload.ts') },
  outdir: at('./dist'),
  outExtension: { '.js': '.cjs' },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node24',
  external: ['electron'],
  logLevel: 'warning',
});
