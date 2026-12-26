import { Hono } from 'hono';
import { ai } from './ai';
import { auth } from './auth';
import type { App } from './env';
import { ics } from './ics';
import { share } from './share';

const app = new Hono<App>();

app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});
app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', auth);
app.route('/api/ai', ai);
app.route('/api/ics', ics);
app.route('/api/share', share);
app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

// Only reached when no file matches. Addresses inside the app all open the same page.
app.get('/app', (c) => c.redirect('/app/', 301));
app.get('/app/*', async (c) => {
  if (!c.req.header('accept')?.includes('text/html')) return c.notFound();
  return c.env.ASSETS.fetch(new Request(new URL('/app/', c.req.url), { headers: c.req.raw.headers }));
});

app.notFound(async (c) => {
  if (c.req.header('accept')?.includes('text/html') && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    // Cloudflare serves 404.html at this address.
    const page = await c.env.ASSETS.fetch(new Request(new URL('/404', c.req.url)));
    if (page.ok) return new Response(page.body, { status: 404, headers: page.headers });
  }
  return c.text('Not found', 404);
});
app.onError((error, c) => {
  // Never log the request: addresses and headers can hold personal tokens.
  console.error(error.name, error.message);
  return c.json({ error: 'server_error' }, 500);
});

/** Cloudflare looks for it here, by the name in wrangler.jsonc. */
export { AiAllowance } from './ai/allowance';
export default app;
