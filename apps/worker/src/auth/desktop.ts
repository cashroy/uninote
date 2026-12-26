import type { Env } from '../env';
import { fromBase64Url } from './seal';

/**
 * Who is asking, when it is the desktop app. It has no cookie from us, so it shows the proof of sign-in that Google
 * gave it: a token that Google signed, for our desktop app, that lasts an hour. It is checked here in full, and never
 * kept or logged. It holds the person's name and email address, which nothing here reads.
 */
interface Key extends JsonWebKey {
  kid?: string;
}
let keys: { from: string; at: number; until: number; list: Key[] } | null = null;
const MINUTE = 60_000;

/** Google changes its keys every few weeks, and says how long each list is good for. */
async function keysFrom(address: string, kid: string): Promise<Key[]> {
  const now = Date.now();
  const same = keys?.from === address ? keys : null;
  // An unknown key may be a new one, so look again. But not more than once a minute, whatever anyone sends.
  if (same && now < same.until && (same.list.some((k) => k.kid === kid) || now - same.at < MINUTE)) return same.list;
  const response = await fetch(address, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Google\'s keys could not be fetched');
  const { keys: list } = (await response.json()) as { keys: Key[] };
  const age = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 0) * 1000;
  keys = { from: address, at: now, until: now + Math.min(Math.max(age, 5 * MINUTE), 24 * 60 * MINUTE), list };
  return list;
}

const json = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part))) as Record<string, unknown>;

export async function readDesktopToken(token: string, env: Pick<Env, 'GOOGLE_DESKTOP_CLIENT_ID' | 'FAKE_GOOGLE_URL'>, origin: string): Promise<{ id: string } | null> {
  if (!env.GOOGLE_DESKTOP_CLIENT_ID || token.length > 4000) return null;
  const local = ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);
  const address = local && env.FAKE_GOOGLE_URL ? `${env.FAKE_GOOGLE_URL}/oauth2/v3/certs` : 'https://www.googleapis.com/oauth2/v3/certs';
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let head: Record<string, unknown>;
  let claims: Record<string, unknown>;
  let signature: Uint8Array;
  try {
    [head, claims, signature] = [json(parts[0]!), json(parts[1]!), fromBase64Url(parts[2]!)];
  } catch {
    return null;
  }
  // The cheap checks first, so that a made-up token does not make us ask Google for anything.
  const now = Date.now() / 1000;
  const issuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (head.alg !== 'RS256' || typeof head.kid !== 'string' || !issuer || claims.aud !== env.GOOGLE_DESKTOP_CLIENT_ID) return null;
  if (!(Number(claims.exp) > now) || !(Number(claims.iat) < now + 300) || typeof claims.sub !== 'string' || !claims.sub) return null;
  const jwk = (await keysFrom(address, head.kid)).find((k) => k.kid === head.kid && k.kty === 'RSA');
  if (!jwk) return null;
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n!, e: jwk.e! }, algorithm, false, ['verify']);
  const good = await crypto.subtle.verify(algorithm.name, key, signature as Uint8Array<ArrayBuffer>, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  return good ? { id: claims.sub } : null;
}
