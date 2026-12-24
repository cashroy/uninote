/**
 * Encrypts what goes in cookies, with AES-GCM. The name of the key travels with the value, so a new
 * key can be added in front of the old one and everyone stays signed in: their cookie is written
 * again with the new key the next time they use the app.
 */

interface Key {
  name: string;
  key: CryptoKey;
}
export type Keys = [Key, ...Key[]];

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

export const randomText = (bytes = 32) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function readKeys(setting: string): Promise<Keys> {
  const keys: Key[] = [];
  for (const entry of setting.split(',').map((s) => s.trim()).filter(Boolean)) {
    const at = entry.indexOf(':');
    const name = entry.slice(0, at);
    const bytes = fromBase64Url(entry.slice(at + 1).replace(/=+$/, ''));
    // Never include the entry itself: it is a secret.
    if (!/^[a-z0-9]{1,16}$/i.test(name) || bytes.length !== 32) throw new Error('AUTH_KEYS needs entries like name:key, each key 32 bytes in base64');
    keys.push({ name, key: await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']) });
  }
  if (!keys.length) throw new Error('AUTH_KEYS is empty');
  return keys as Keys;
}

/** `purpose` is checked when opening, so a cookie made for one job cannot be passed off as another. */
export async function seal(value: unknown, purpose: string, [newest]: Keys): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) }, newest.key, encoder.encode(JSON.stringify(value)),
  );
  return `${newest.name}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`;
}

/** Undefined when it was changed, belongs to a key we no longer have, or was made for something else. */
export async function open<T>(text: string | undefined, purpose: string, keys: Keys): Promise<{ value: T; old: boolean } | undefined> {
  const [name, iv, sealed, ...rest] = (text ?? '').split('.');
  const found = keys.find((k) => k.name === name);
  if (!found || !iv || !sealed || rest.length) return undefined;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64Url(iv), additionalData: encoder.encode(purpose) }, found.key, fromBase64Url(sealed),
    );
    return { value: JSON.parse(new TextDecoder().decode(plain)) as T, old: found !== keys[0] };
  } catch {
    return undefined;
  }
}
