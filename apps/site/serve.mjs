// Shows dist/ at http://localhost:5184 (or UNINOTE_SITE_PORT), answering like the live site: folders open their page, the rest is 404.html.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const PORT = Number(process.env.UNINOTE_SITE_PORT ?? 5184);

const root = fileURLToPath(new URL('./dist', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(root, normalize(path));
  if (!file.startsWith(root)) file = root;
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith('/')) return res.writeHead(307, { location: `${path}/` }).end();
    file = join(file, 'index.html');
  }
  const found = existsSync(file);
  if (!found) file = join(root, '404.html');
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const zip = /text|svg|xml/.test(type) && /gzip/.test(req.headers['accept-encoding'] ?? '');
  res.writeHead(found ? 200 : 404, { 'content-type': type, 'cache-control': 'public, max-age=3600', ...(zip && { 'content-encoding': 'gzip' }) });
  const body = createReadStream(file);
  (zip ? body.pipe(createGzip()) : body).pipe(res);
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
