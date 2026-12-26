import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { SECURITY_HEADERS } from '../../web/csp';
import { HOST, SCHEME } from './scheme';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};

/** Turns an address into a file inside `root`, or null when it is not ours or points outside. */
export function resolveFile(root: string, address: string): string | null {
  let url: URL;
  let name: string;
  try {
    url = new URL(address);
    name = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (url.protocol !== `${SCHEME}:` || url.host !== HOST || !name.startsWith('/app/') || name.includes('\0')) return null;
  const file = path.resolve(root, `.${path.sep}${name.slice('/app/'.length)}`);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  // An address inside the app, such as /app/papers/abc, opens the app itself.
  return path.extname(file) ? file : path.join(root, 'index.html');
}

export async function serve(root: string, request: Pick<Request, 'url' | 'method'>): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  const file = resolveFile(root, request.url);
  if (!file) return new Response(null, { status: 404 });
  try {
    const body = await readFile(file);
    return new Response(new Uint8Array(body), {
      headers: { ...SECURITY_HEADERS, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
