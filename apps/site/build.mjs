// Writes the site to dist/. `--launch` builds the public version, and refuses while anything is missing.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { CAPTURES } from './captures.mjs';
import { notFound } from './src/404.mjs';
import { home } from './src/home.mjs';
import { page, SITE } from './src/layout.mjs';
import { privacy } from './src/privacy.mjs';
import { terms } from './src/terms.mjs';

const at = (p) => new URL(p, import.meta.url);
const text = (p) => readFileSync(at(p), 'utf8');
const json = (p) => JSON.parse(text(p));

const owner = json('./owner.json');
const release = json('./release.json');
const icon = json('../../packages/ui/brand/choice.json');
const launch = process.argv.includes('--launch');

const missing = [
  ...Object.entries(CAPTURES).filter(([, c]) => !c.ready).map(([id, c]) => `picture "${id}" (milestone ${c.milestone})`),
  ...Object.entries(owner).filter(([, v]) => !v).map(([k]) => `owner.json: ${k}`),
  ...(icon.decided ? [] : ['the owner has not chosen an icon']),
];
if (launch && missing.length) {
  console.error(`The site is not ready to launch. Missing:\n${missing.map((m) => `  - ${m}`).join('\n')}`);
  process.exit(1);
}

rmSync(at('./dist'), { recursive: true, force: true });
mkdirSync(at('./dist/fonts'), { recursive: true });
cpSync(at('./src/static'), at('./dist'), { recursive: true });
cpSync(at('./src/captures'), at('./dist/captures'), { recursive: true });
for (const f of ['LTSuperior-Regular.woff2', 'LTSuperior-ExtraBold.woff2', 'OFL.txt']) {
  cpSync(at(`../../packages/ui/src/fonts/${f}`), at(`./dist/fonts/${f}`));
}
for (const f of readdirSync(at('./src/captures'))) {
  const id = f.replace(/-\d+\.webp$/, '');
  if (!CAPTURES[id]?.ready) throw new Error(`src/captures/${f} does not belong to a finished picture in captures.mjs`);
}

// Small enough to sit inside each page, which saves a round trip. Hashes let the policy stay strict.
const css = text('./src/site.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '');
const js = text('./src/site.js').trim();
const hash = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
// Cloudflare adds its visitor counter to these pages, and it reports to our own address. The privacy page says so. Never in the app.
const policy = `default-src 'none'; img-src 'self'; font-src 'self'; connect-src 'self'; style-src ${hash(css)}; script-src ${hash(js)} https://static.cloudflareinsights.com; base-uri 'none'; form-action 'none'`;

const wordmark = /<path[^>]*\/>/.exec(text('../../packages/ui/brand/wordmark.svg'))[0];
const context = { owner, release, launch, css, js, policy, wordmark };
const pages = { '/': home, '/privacy/': privacy, '/terms/': terms };
for (const [path, make] of Object.entries(pages)) {
  mkdirSync(at(`./dist${path}`), { recursive: true });
  writeFileSync(at(`./dist${path}index.html`), page({ path, ...make(context) }, context));
}
writeFileSync(at('./dist/404.html'), page({ path: null, ...notFound(context) }, context));
writeFileSync(at('./dist/robots.txt'), launch
  ? `User-agent: *\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\n`
  : 'User-agent: *\nDisallow: /\n');
writeFileSync(at('./dist/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.keys(pages).map((p) => `<url><loc>${SITE}${p}</loc></url>`).join('\n')}
</urlset>
`);
if (!existsSync(at('./dist/share.png'))) throw new Error('No sharing image. Run npm run icons -w @uninote/site');
console.log(launch ? 'Site built for launch.' : `Site built as a draft. Before launch: ${missing.length} things missing.`);
