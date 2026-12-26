const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Random lowercase id. 20 characters is about 103 bits, so clashes are not a concern. */
export function newId(length = 20): string {
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      // 252 is the largest multiple of 36 below 256; skipping the rest keeps every letter equally likely.
      if (byte < 252 && out.length < length) out += ALPHABET[byte % 36];
    }
  }
  return out;
}
