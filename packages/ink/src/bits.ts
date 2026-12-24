/** Growing byte buffer, with whole-byte and single-bit writing. */
export class Writer {
  private bytes = new Uint8Array(256);
  private size = 0;
  private hold = 0;
  private held = 0;

  private push(byte: number) {
    if (this.size === this.bytes.length) {
      const bigger = new Uint8Array(this.size * 2);
      bigger.set(this.bytes);
      this.bytes = bigger;
    }
    this.bytes[this.size++] = byte;
  }
  byte(value: number) {
    this.align();
    this.push(value & 255);
  }
  /** Whole numbers from 0 to 2^53: small ones take one byte. */
  varint(value: number) {
    this.align();
    while (value > 127) {
      this.push((value % 128) | 128);
      value = Math.floor(value / 128);
    }
    this.push(value);
  }
  signed(value: number) {
    this.varint(value < 0 ? -value * 2 - 1 : value * 2);
  }
  raw(bytes: Uint8Array) {
    this.align();
    for (const b of bytes) this.push(b);
  }
  bits(value: number, count: number) {
    for (let i = count - 1; i >= 0; i--) {
      this.hold = (this.hold << 1) | ((value >>> i) & 1);
      if (++this.held === 8) {
        this.push(this.hold);
        this.hold = this.held = 0;
      }
    }
  }
  align() {
    if (this.held) this.bits(0, 8 - this.held);
  }
  done(): Uint8Array {
    this.align();
    return this.bytes.slice(0, this.size);
  }
}

export class Reader {
  at = 0;
  private bit = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  /** Nothing left but the unused end of the last byte. */
  get ended() {
    return this.at + (this.bit ? 1 : 0) >= this.bytes.length;
  }
  byte(): number {
    this.align();
    const value = this.bytes[this.at++];
    if (value === undefined) throw new RangeError('Ink ends too soon');
    return value;
  }
  varint(): number {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = this.byte();
      value += (b & 127) * scale;
      if (b < 128) return value;
    }
  }
  signed(): number {
    const v = this.varint();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  }
  raw(count: number): Uint8Array {
    this.align();
    if (this.at + count > this.bytes.length) throw new RangeError('Ink ends too soon');
    return this.bytes.subarray(this.at, (this.at += count));
  }
  bits(count: number): number {
    let value = 0;
    while (count > 0) {
      const byte = this.bytes[this.at];
      if (byte === undefined) throw new RangeError('Ink ends too soon');
      const take = Math.min(8 - this.bit, count);
      value = (value << take) | ((byte >> (8 - this.bit - take)) & ((1 << take) - 1));
      count -= take;
      if ((this.bit += take) === 8) {
        this.bit = 0;
        this.at++;
      }
    }
    return value;
  }
  /** How many 1s before the next 0, up to `most`. */
  ones(most: number): number {
    let n = 0;
    while (n < most && this.bits(1)) n++;
    return n;
  }
  align() {
    if (this.bit) {
      this.bit = 0;
      this.at++;
    }
  }
}

/*
 * A list of small whole numbers, mostly near zero, in as few bits as possible (Rice coding).
 * Four bits say how many low bits each number keeps, chosen for this list; 15 means all are zero.
 */
const ESCAPE = 12;
const fold = (v: number) => (v < 0 ? -v * 2 - 1 : v * 2);
const cost = (v: number, k: number) => {
  const high = v >>> k;
  return high < ESCAPE ? high + 1 + k : ESCAPE + 24;
};

export function writeSmall(w: Writer, values: readonly number[]) {
  const folded = values.map(fold);
  if (folded.every((v) => v === 0)) return w.bits(15, 4);
  let best = 0;
  let least = Infinity;
  for (let k = 0; k < 13; k++) {
    const total = folded.reduce((sum, v) => sum + cost(v, k), 0);
    if (total < least) [best, least] = [k, total];
  }
  w.bits(best, 4);
  for (const v of folded) {
    const high = v >>> best;
    if (high < ESCAPE) {
      w.bits((1 << (high + 1)) - 2, high + 1);
      w.bits(v & ((1 << best) - 1), best);
    } else {
      w.bits((1 << ESCAPE) - 1, ESCAPE);
      w.bits(Math.min(v, 0xffffff), 24);
    }
  }
}

export function readSmall(r: Reader, count: number): Int32Array {
  const out = new Int32Array(count);
  const k = r.bits(4);
  if (k === 15) return out;
  for (let i = 0; i < count; i++) {
    const high = r.ones(ESCAPE);
    const v = high === ESCAPE ? r.bits(24) : (high << k) | (k ? r.bits(k) : 0);
    out[i] = v & 1 ? -((v + 1) >> 1) : v >> 1;
  }
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
export function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
