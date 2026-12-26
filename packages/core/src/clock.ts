/**
 * Hybrid logical clock.
 *
 * A stamp is a fixed-width string, so plain string comparison is the clock order:
 *
 *   <ms, 9 chars base36>-<counter, 4 chars base36>-<device id>
 *
 * Any stamp made after seeing another one sorts after it, even when the computer's own clock
 * is wrong or goes backwards.
 */
export type Hlc = string;

const MS_WIDTH = 9;
const COUNTER_WIDTH = 4;
const MAX_COUNTER = 36 ** COUNTER_WIDTH - 1;
const PATTERN = /^[0-9a-z]{9}-[0-9a-z]{4}-[0-9a-z]+$/;

export interface HlcParts {
  ms: number;
  counter: number;
  deviceId: string;
}

export function formatHlc({ ms, counter, deviceId }: HlcParts): Hlc {
  return `${ms.toString(36).padStart(MS_WIDTH, '0')}-${counter.toString(36).padStart(COUNTER_WIDTH, '0')}-${deviceId}`;
}

export function isHlc(value: unknown): value is Hlc {
  return typeof value === 'string' && PATTERN.test(value);
}

export function parseHlc(stamp: Hlc): HlcParts {
  if (!isHlc(stamp)) throw new Error(`Not a clock stamp: ${String(stamp)}`);
  return {
    ms: parseInt(stamp.slice(0, MS_WIDTH), 36),
    counter: parseInt(stamp.slice(MS_WIDTH + 1, MS_WIDTH + 1 + COUNTER_WIDTH), 36),
    deviceId: stamp.slice(MS_WIDTH + COUNTER_WIDTH + 2),
  };
}

export function compareHlc(a: Hlc, b: Hlc): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function maxHlc(a: Hlc | null | undefined, b: Hlc | null | undefined): Hlc | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a >= b ? a : b;
}

/** The next stamp for `deviceId`, later than `last` (the latest stamp this device has made or seen). */
export function nextHlc(last: Hlc | null, deviceId: string, now: number): Hlc {
  if (!last) return formatHlc({ ms: now, counter: 0, deviceId });
  const prev = parseHlc(last);
  if (now > prev.ms) return formatHlc({ ms: now, counter: 0, deviceId });
  if (prev.counter < MAX_COUNTER) return formatHlc({ ms: prev.ms, counter: prev.counter + 1, deviceId });
  return formatHlc({ ms: prev.ms + 1, counter: 0, deviceId });
}

export function hlcTime(stamp: Hlc): Date {
  return new Date(parseHlc(stamp).ms);
}
