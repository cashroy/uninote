// Puts the site and the app side by side in dist/, with the security headers the app needs.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
for (const [name, dir] of [['web', '../web/dist'], ['site', '../site/dist']]) {
  if (!existsSync(at(dir))) {
    console.error(`apps/${name} has not been built. Run \`npm run build:worker\` from the top folder.`);
    process.exit(1);
  }
}
rmSync(at('./dist'), { recursive: true, force: true });
mkdirSync(at('./dist/app'), { recursive: true });
cpSync(at('../site/dist'), at('./dist'), { recursive: true });
cpSync(at('../web/dist'), at('./dist/app'), { recursive: true });

const { outputFiles } = await build({ entryPoints: [at('../web/csp.ts')], bundle: true, format: 'esm', write: false });
const { SECURITY_HEADERS } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);
// Cloudflare otherwise adds its visitor counter to every page of a domain that has Web Analytics on. We promise none.
// The rest is what Cloudflare sends by itself. Only for pages: a rule for all of /app would join the ones for its files.
const UNCHANGED = { 'Cache-Control': 'public, max-age=0, must-revalidate, no-transform' };
const headers = (path, values) => `${path}\n${Object.entries(values).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n`;
writeFileSync(
  at('./dist/_headers'),
  [
    headers('/app/*', SECURITY_HEADERS),
    // The Worker fetches this one for every address inside the app.
    headers('/app/', UNCHANGED),
    // Cloudflare joins the headers of every rule that matches, so none of these may cover /app as well.
    // Each page holds its own content policy. Only this part of it has to be a header.
    ...['/', '/privacy/*', '/terms/*', '/404'].map((path) => headers(path, {
      'Content-Security-Policy': "frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Strict-Transport-Security': 'max-age=2592000', ...UNCHANGED,
    })),
    // Their names stay the same when they change, so they are checked again now and then.
    headers('/fonts/*', { 'Cache-Control': 'public, max-age=2592000, stale-while-revalidate=31536000', 'X-Content-Type-Options': 'nosniff' }),
    headers('/captures/*', { 'Cache-Control': 'public, max-age=86400, stale-while-revalidate=2592000', 'X-Content-Type-Options': 'nosniff' }),
    headers('/app/assets/*', { 'Cache-Control': 'public, max-age=31536000, immutable' }),
    // The version is in the name of the folder.
    headers('/app/models/*', { 'Cache-Control': 'public, max-age=31536000, immutable' }),
    headers('/app/sw.js', { 'Cache-Control': 'no-cache' }),
    headers('/app/sw-start-over.js', { 'Cache-Control': 'no-cache' }),
  ].join('\n'),
);

// Checks that the Worker bundles, without needing a Cloudflare login.
await build({ entryPoints: [at('./src/index.ts')], bundle: true, format: 'esm', platform: 'browser', conditions: ['worker'], write: false });
console.log('Worker assets ready in apps/worker/dist');
