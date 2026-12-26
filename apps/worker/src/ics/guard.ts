/**
 * What the calendar fetcher may connect to. The address comes from outside, so everything not clearly a public
 * Moodle calendar link is refused.
 */

/** Names that only mean something inside a network, or that are reserved. */
const PRIVATE_ENDINGS = [
  'localhost', 'local', 'localdomain', 'internal', 'intranet', 'private', 'corp', 'home', 'lan', 'arpa', 'test', 'example', 'invalid', 'onion', 'alt',
];

/** The page Moodle uses for calendar links, wherever on the site it is installed. */
const EXPORT_PAGE = /\/calendar\/export_execute\.php$/;

export type LinkProblem = 'bad_link' | 'not_moodle' | 'blocked';

/** The address to fetch, or why not. `own` is our own host, which must never call itself. */
export function checkLink(text: unknown, own?: string): URL | LinkProblem {
  if (typeof text !== 'string' || text.length > 2000) return 'bad_link';
  let url: URL;
  try {
    // `webcal:` is how calendar apps write a subscription. It means the same page.
    url = new URL(text.trim().replace(/^webcals?:/i, 'https:'));
  } catch {
    return 'bad_link';
  }
  if (url.protocol !== 'https:' || url.username || url.password) return 'bad_link';
  if (url.port) return 'blocked';
  // The URL parser has already turned every odd way of writing an IP address into the plain one.
  const host = url.hostname.toLowerCase();
  if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.') || host.endsWith('.')) return 'blocked';
  if (PRIVATE_ENDINGS.some((end) => host.endsWith(`.${end}`)) || host === own) return 'blocked';
  if (!EXPORT_PAGE.test(url.pathname) || !url.searchParams.get('authtoken')) return 'not_moodle';
  url.hash = '';
  return url;
}

const v4 = (text: string): number | null => {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text)?.slice(1).map(Number);
  return parts && parts.every((p) => p < 256) ? ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0 : null;
};

/** Every IPv4 range that is not the public internet. */
const NOT_PUBLIC_V4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
];
const publicV4 = (ip: number) => !NOT_PUBLIC_V4.some(([base, bits]) => ip >>> (32 - bits) === v4(base)! >>> (32 - bits));

/** Eight groups of an IPv6 address, or null when it is not one. */
function v6(text: string): number[] | null {
  let address = text.toLowerCase();
  const tail = /^(.*:)([\d.]+)$/.exec(address);
  if (tail && tail[2]!.includes('.')) {
    const ip = v4(tail[2]!);
    if (ip === null) return null;
    address = `${tail[1]}${(ip >>> 16).toString(16)}:${(ip & 0xffff).toString(16)}`;
  }
  const halves = address.split('::');
  if (halves.length > 2) return null;
  const [head, rest] = halves.map((h) => (h ? h.split(':') : []));
  const missing = 8 - head!.length - (rest?.length ?? 0);
  if (rest ? missing < 1 : missing !== 0) return null;
  const groups = [...head!, ...Array.from({ length: rest ? missing : 0 }, () => '0'), ...(rest ?? [])];
  return groups.every((g) => /^[\da-f]{1,4}$/.test(g)) ? groups.map((g) => parseInt(g, 16)) : null;
}

/** Whether an address from DNS is on the public internet. Anything that cannot be read is not. */
export function isPublicAddress(text: string): boolean {
  const ip = v4(text);
  if (ip !== null) return publicV4(ip);
  const g = v6(text);
  // Only 2000::/3 is in public use. That leaves out loopback, link-local, private, multicast and embedded IPv4.
  if (!g || g[0]! >> 13 !== 1) return false;
  if (g[0] === 0x2001 && (g[1]! < 0x200 || g[1] === 0xdb8)) return false; // Teredo and other special uses, documentation
  if (g[0] === 0x2002) return publicV4(((g[1]! << 16) | g[2]!) >>> 0); // 6to4 carries an IPv4 address
  return g[0] !== 0x3fff; // documentation
}
