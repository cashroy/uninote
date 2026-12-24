import { RATE } from '../media';

/** The picture of sound that Whisper reads: 80 bands of pitch, every hundredth of a second, for 30 seconds. */
const SIZE = 400;
const STEP = 160;
export const BANDS = 80;
export const FRAMES = 3000;
const BINS = SIZE / 2 + 1;

const toMel = (hz: number) => (hz < 1000 ? hz / (200 / 3) : 15 + Math.log(hz / 1000) / (Math.log(6.4) / 27));
const toHz = (mel: number) => (mel < 15 ? mel * (200 / 3) : 1000 * Math.exp((mel - 15) * (Math.log(6.4) / 27)));

let tables: { window: Float32Array; cos: Float32Array; sin: Float32Array; bands: { from: number; weights: Float32Array }[] } | undefined;
function prepare() {
  const window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const cos = Float32Array.from({ length: SIZE }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
  const sin = Float32Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
  const edges = Array.from({ length: BANDS + 2 }, (_, i) => toHz((toMel(RATE / 2) * i) / (BANDS + 1)));
  const bands = Array.from({ length: BANDS }, (_, b) => {
    const [low, mid, high] = [edges[b]!, edges[b + 1]!, edges[b + 2]!];
    const all = Array.from({ length: BINS }, (_, k) => {
      const hz = (k * RATE) / SIZE;
      return Math.max(0, Math.min((hz - low) / (mid - low), (high - hz) / (high - mid))) * (2 / (high - low));
    });
    const from = Math.max(0, all.findIndex((w) => w > 0));
    return { from, weights: Float32Array.from(all.slice(from, all.findLastIndex((w) => w > 0) + 1)) };
  });
  return { window, cos, sin, bands };
}

export function logMel(samples: Float32Array): Float32Array {
  const { window, cos, sin, bands } = (tables ??= prepare());
  const out = new Float32Array(BANDS * FRAMES);
  const frame = new Float32Array(SIZE);
  const power = new Float32Array(BINS);
  // Beyond the sound is silence, which is worked out once.
  const filled = Math.min(FRAMES, Math.ceil((samples.length + SIZE / 2) / STEP) + 1);
  // The edges are mirrored, as the model was trained.
  const at = (i: number) => samples[i < 0 ? -i : i] ?? 0;
  let max = -Infinity;
  for (let f = 0; f < filled; f++) {
    for (let i = 0; i < SIZE; i++) frame[i] = at(f * STEP - SIZE / 2 + i) * window[i]!;
    for (let k = 0; k < BINS; k++) {
      let [re, im] = [0, 0];
      // The two halves mirror each other, which saves half of the sums.
      for (let i = 1, turn = k; i < SIZE / 2; i++, turn += k) {
        const t = turn % SIZE;
        re += (frame[i]! + frame[SIZE - i]!) * cos[t]!;
        im += (frame[i]! - frame[SIZE - i]!) * sin[t]!;
      }
      re += frame[0]! + frame[SIZE / 2]! * (k % 2 ? -1 : 1);
      power[k] = re * re + im * im;
    }
    for (let b = 0; b < BANDS; b++) {
      const { from, weights } = bands[b]!;
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += weights[i]! * power[from + i]!;
      const log = Math.log10(Math.max(1e-10, sum));
      out[b * FRAMES + f] = log;
      if (log > max) max = log;
    }
  }
  for (let b = 0; b < BANDS; b++) out.fill(-10, b * FRAMES + filled, (b + 1) * FRAMES);
  if (filled < FRAMES) max = Math.max(max, -10);
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i]!, max - 8) + 4) / 4;
  return out;
}
