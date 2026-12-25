// Runs the app, the Worker, a pretend Google and a pretend AI on one address, with no accounts and no
// secrets. `npm run dev:sync`, then http://localhost:5182/app/ and sign in as anyone.
//
//   --built             serve apps/web/dist with its real security headers, instead of the live source
//   --worker=<address>  send /api to a Worker that is already running, instead of running it here
//   --port=<number>
//   --ai-share=<number> neurons a day for each person, to see what happens when they run out
//
// Everything it stores is in memory and gone when it stops.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pretendAllowance } from '../../../apps/worker/dev/allowance.mjs';
import { pretendShares } from '../../../apps/worker/dev/shares.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const built = process.argv.includes('--built');
const port = Number(option('port') ?? 5182);
const origin = `http://localhost:${port}`;
const fakeUrl = `${origin}/fake-google`;

async function load(file) {
  const { outputFiles } = await build({ entryPoints: [at(file)], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const [{ FakeGoogle, ConnectionCut }, { default: worker, AiAllowance }, { SECURITY_HEADERS }] = await Promise.all([
  load('../src/fake/google.ts'), load('../../../apps/worker/src/index.ts'), load('../../../apps/web/csp.ts'),
]);

// What to do to each person's requests: { slow: ms, status, reason, cut, cutUploads }.
// `cutUploads` takes the upload and then drops the line, so only the answer is lost.
const trouble = new Map();
let lagFor = 0;
const google = new FakeGoogle({
  baseUrl: fakeUrl,
  lag: () => lagFor,
  fault: ({ user, path: asked }) => {
    const t = trouble.get(user);
    if (!t) return undefined;
    if (t.cutUploads) return asked.startsWith('/upload') ? { kind: 'cut', when: 'after' } : undefined;
    if (t.cut) return { kind: 'cut', when: 'before' };
    if (t.status) return { kind: 'error', status: t.status, reason: t.reason ?? 'backendError' };
    return t.slow ? { kind: 'slow', ms: t.slow } : undefined;
  },
});

/** For tests: change how the pretend Google behaves, or look inside it. */
async function control(request) {
  const { email, revoke, clearHidden, storage, lag, ...rest } = await request.json();
  if (revoke) google.revokeAll(email);
  if (clearHidden) google.clearHidden(email);
  if (storage) google.user(email).storage = storage;
  if (lag !== undefined) lagFor = lag;
  if (Object.keys(rest).length) trouble.set(email, rest.none ? undefined : rest);
  const user = google.user(email);
  return Response.json({ tree: google.tree(email), hidden: [...user.files.values()].filter((f) => f.space === 'appDataFolder').map((f) => f.name) });
}

const env = {
  GOOGLE_CLIENT_ID: 'fake-web-client', GOOGLE_CLIENT_SECRET: 'fake-web-secret', AUTH_KEYS: `dev:${randomBytes(32).toString('base64')}`,
  GOOGLE_DESKTOP_CLIENT_ID: 'fake-desktop-client', PUBLIC_ORIGIN: origin, FAKE_GOOGLE_URL: fakeUrl,
  FAKE_AI: '1', AI_ALLOWANCE: pretendAllowance(AiAllowance), SHARES: pretendShares(), ...(option('ai-share') ? { AI_PERSON_DAILY: option('ai-share') } : {}),
};
const workerUrl = option('worker');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const dist = path.resolve(at('../../../apps/web/dist'));
async function page(pathname) {
  const file = path.resolve(dist, `.${path.sep}${decodeURIComponent(pathname.slice('/app/'.length))}`);
  if (file !== dist && !file.startsWith(dist + path.sep)) return new Response(null, { status: 404 });
  const target = path.extname(file) ? file : path.join(dist, 'index.html');
  try {
    return new Response(await readFile(target), { headers: { ...SECURITY_HEADERS, 'Content-Type': TYPES[path.extname(target)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

const server = createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url, origin);
  if (url.pathname === '/' || url.pathname === '/app') return void outgoing.writeHead(302, { Location: '/app/' }).end();
  const ours = /^\/(api|fake-google)\//.test(url.pathname);
  if (!ours && vite) return vite.middlewares(incoming, outgoing);
  try {
    const bodyless = incoming.method === 'GET' || incoming.method === 'HEAD';
    const request = new Request(url, {
      method: incoming.method, headers: Object.entries(incoming.headers).filter(([k]) => !/^(connection|transfer-encoding|keep-alive)$/.test(k)).map(([k, v]) => [k, String(v)]),
      ...(bodyless ? {} : { body: Readable.toWeb(incoming), duplex: 'half' }),
    });
    let response;
    if (url.pathname === '/fake-google/control') response = await control(request);
    else if (url.pathname.startsWith('/fake-google/')) response = await google.handle(request);
    else if (url.pathname.startsWith('/api/')) {
      response = workerUrl
        ? await fetch(new URL(url.pathname + url.search, workerUrl), { method: request.method, headers: request.headers, redirect: 'manual', ...(bodyless ? {} : { body: request.body, duplex: 'half' }) })
        : await worker.fetch(request, env);
    } else response = await page(url.pathname);
    const headers = {};
    for (const [k, v] of response.headers) if (k !== 'set-cookie' && k !== 'content-encoding' && k !== 'content-length') headers[k] = v;
    const cookies = response.headers.getSetCookie();
    outgoing.writeHead(response.status, { ...headers, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
    if (response.body) for await (const chunk of response.body) outgoing.write(chunk);
    outgoing.end();
  } catch (error) {
    if (!(error instanceof ConnectionCut) && error?.cause?.code !== 'ECONNRESET') console.error(error);
    outgoing.destroy();
  }
});
const vite = built
  ? null
  : await (await import('vite')).createServer({ root: at('../../../apps/web/'), configFile: at('../../../apps/web/vite.config.ts'), cacheDir: `node_modules/.vite-sync${port === 5182 ? '' : `-${port}`}`, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
server.listen(port, 'localhost', () => console.log(`UniNote with a pretend Google: ${origin}/app/`));
