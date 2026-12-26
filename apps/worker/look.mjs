// Looks at a running website the way a stranger would, and lists what is wrong. It signs in nowhere and changes nothing.
//   npm run live:look                                      the live website
//   npm run live:look -- http://localhost:8790 --local     a rehearsal on this computer
const args = process.argv.slice(2);
const site = (args.find((a) => /^https?:/.test(a)) ?? 'https://uninote.cashroy.uk').replace(/\/$/, '');
const local = args.includes('--local');
const wrong = [];
let done = 0;
const check = (what, ok, saw = '') => {
  done++;
  console.log(`${ok ? 'fine ' : 'WRONG'}  ${what}${ok ? '' : `  ${saw}`}`);
  if (!ok) wrong.push(what);
};
const get = (path, options = {}) => fetch(path.startsWith('http') ? path : site + path, { redirect: 'manual', ...options, headers: { accept: 'text/html', ...options.headers } });
const post = (path, body) => fetch(site + path, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-uninote': '1', origin: site }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})), headers: r.headers }));

try {
  for (const [path, words] of [['/', 'Open the web app'], ['/privacy/', 'Limited Use'], ['/terms/', 'What you agree to']]) {
    const r = await get(path);
    const text = await r.text();
    const h = (name) => r.headers.get(name) ?? '';
    check(`${path} opens`, r.status === 200 && text.includes(words), r.status);
    check(`${path} is the public one`, !/class="draft"|Owner to decide|name="robots"/.test(text));
    check(`${path} has its security headers`, h('content-security-policy').includes("frame-ancestors 'none'") && h('x-content-type-options') === 'nosniff' && !!h('strict-transport-security'));
    // The visitor counter is allowed here, and the privacy page says so. It is not allowed in the app: see below.
    check(`${path} sets no cookie and has only the visitor counter added to it`, !h('set-cookie') && !/__cf_email__|cdn-cgi/.test(text.replace(/<script[^>]*static\.cloudflareinsights\.com[^>]*><\/script>/g, '')));
  }
  check('The address for questions can be read', /mailto:[^"]+@/.test(await (await get('/privacy/')).text()));
  const robots = await (await get('/robots.txt')).text();
  check('Search engines may come in', !/^Disallow: \/$/m.test(robots) && robots.includes('Sitemap:'));
  const none = await get('/nowhere/at/all');
  check('An unknown address gives the 404 page', none.status === 404 && (await none.text()).includes('</html>'), none.status);
  const api = await get('/api/nowhere');
  check('An unknown service gives 404', api.status === 404 && api.headers.get('cache-control') === 'no-store', api.status);

  const bare = await get('/app');
  check('/app leads to /app/', [301, 307, 308].includes(bare.status) && new URL(bare.headers.get('location'), site).pathname === '/app/', bare.status);
  const app = await get('/app/');
  const page = await app.text();
  check('The app opens', app.status === 200 && page.includes('<div id="root"'), app.status);
  check('Nothing was added to the app, and nothing may be', !/cloudflareinsights|cdn-cgi/.test(page) && (app.headers.get('cache-control') ?? '').includes('no-transform'), app.headers.get('cache-control'));
  check('The app has its security policy once', (app.headers.get('content-security-policy') ?? '').split("default-src 'self'").length === 2);
  const deep = await get('/app/plan');
  check('An address inside the app opens the app', deep.status === 200 && (await deep.text()) === page, deep.status);
  check('It has the same security policy', deep.headers.get('content-security-policy') === app.headers.get('content-security-policy'));
  const script = /src="(\/app\/assets\/[^"]+\.js)"/.exec(page)?.[1];
  const js = await get(script ?? '/app/assets/none.js');
  check('Its files are kept for a year', js.status === 200 && /immutable/.test(js.headers.get('cache-control') ?? ''), `${js.status} ${js.headers.get('cache-control')}`);
  const gone = await get('/app/assets/gone-00000000.js', { headers: { accept: '*/*' } });
  check('A file that is gone gives 404, not the app', gone.status === 404, gone.status);
  const worker = await get('/app/sw.js');
  check('The offline worker is always looked up again', worker.status === 200 && worker.headers.get('cache-control') === 'no-cache', worker.headers.get('cache-control'));
  const manifest = await (await get('/app/manifest.webmanifest')).json();
  check('It can be installed', manifest.id === '/app/' && manifest.start_url === '/app/' && manifest.display === 'standalone');
  for (const icon of manifest.icons) check(`Icon ${icon.src}`, (await get(`/app/${icon.src}`)).status === 200);
  const models = await get('/app/models/LICENCES.txt');
  check('The speech models are there', models.status === 200 && (await models.text()).includes('huggingface.co'), models.status);

  check('The service answers', (await (await get('/api/health')).json()).ok === true);
  const start = await post('/api/auth/start', {});
  const address = start.body.address ? new URL(start.body.address) : null;
  check('Sign-in is set up', start.status === 200 && !!address, `${start.status} ${start.body.error ?? ''}`);
  if (address) {
    check('Google sends people back to the right place', address.searchParams.get('redirect_uri') === `${site}/api/auth/callback`, address.searchParams.get('redirect_uri'));
    check('It asks Google for these five things only', address.searchParams.get('scope').split(' ').sort().join(' ') === ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.appdata'].sort().join(' '));
    const cookie = start.headers.get('set-cookie') ?? '';
    check('The sign-in cookie is locked', /HttpOnly/i.test(cookie) && (local || /^__Secure-.*Secure/i.test(cookie)));
  }
  const other = await fetch(`${site}/api/auth/start`, { method: 'POST', headers: { origin: 'https://example.com', 'x-uninote': '1' }, body: '{}' });
  check('Another website cannot use it', other.status === 403, other.status);
  const ai = await post('/api/ai/status', {});
  // 503 means that it is not set up, or was turned off.
  check('The built-in AI is on, for people who signed in', ai.status === 401, `${ai.status} ${ai.body.error ?? ''}`);
  const share = await post('/api/share/open', { code: 'A'.repeat(22) });
  check('Shared links are set up', share.status === 404 && share.body.error === 'not_found', `${share.status} ${share.body.error ?? ''}`);
  const make = await post('/api/share/create', { copy: {} });
  check('Making one needs a sign-in', make.status === 401, `${make.status} ${make.body.error ?? ''}`);

  if (!local) {
    const plain = await get(site.replace('https:', 'http:'));
    check('http leads to https', [301, 302, 307, 308].includes(plain.status) && (plain.headers.get('location') ?? '').startsWith('https:'), plain.status);
  }
  const home = await (await get('/')).text();
  for (const [, link] of home.matchAll(/href="(https:\/\/github\.com\/[^"]+\.(?:exe|dmg))"/g)) check(`${link.split('/').pop()} can be downloaded`, (await fetch(link, { method: 'HEAD' })).ok);
} catch (error) {
  check(`The website answers (${error.cause?.code ?? error.message})`, false);
}
console.log(wrong.length ? `\n${wrong.length} of ${done} wrong.` : `\nAll ${done} fine.`);
process.exitCode = wrong.length ? 1 : 0;
