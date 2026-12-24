import * as ort from 'onnxruntime-web/wasm';
import { BANDS, FRAMES, logMel } from './mel';
import type { ModelId, ModelStore } from './store';
import { level } from './windows';

/** Runs a speech model on this device. Used only inside the worker. */
export interface Engine {
  transcribe(samples: Float32Array<ArrayBuffer>, language: string): Promise<string>;
}

/** Seconds of sound given at a time. Moonshine reads what it gets. Whisper always reads 30, so fill them. */
export const STRETCH: Record<ModelId, number> = { english: 14, many: 28 };
/** Nobody says more than this many pieces of words a second. A model that writes more has lost the thread. */
const TOKENS_A_SECOND = 7;

interface Tokenizer {
  model: { vocab: Record<string, number> };
  added_tokens: { id: number; content: string }[];
}

const int64 = (values: number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, values.length]);
const flag = (on: boolean) => new ort.Tensor('bool', [on], [1]);
/** The likeliest next piece, leaving out some. */
function best(logits: ort.Tensor, banned: ReadonlySet<number>): number {
  const [, length, size] = logits.dims as [number, number, number];
  const data = logits.data as Float32Array;
  const from = (length - 1) * size;
  let top = -1;
  for (let i = 0; i < size; i++) if (!banned.has(i) && (top < 0 || data[from + i]! > data[from + top]!)) top = i;
  return top;
}

/** Writes one piece at a time, each time reading back what it wrote. What the model remembers is carried along. */
async function write(decoder: ort.InferenceSession, heard: ort.Tensor, start: number[], shape: { heads: number; size: number }, options: { end: number; most: number; banned: Set<number>; first?: Set<number> }): Promise<number[]> {
  const memory: Record<string, ort.Tensor> = {};
  for (const name of decoder.inputNames) if (name.startsWith('past_key_values')) memory[name] = new ort.Tensor('float32', new Float32Array(0), [1, shape.heads, 0, shape.size]);
  const out: number[] = [];
  let next = start;
  while (out.length < options.most) {
    const later = out.length > 0;
    const result = await decoder.run({ input_ids: int64(next), encoder_hidden_states: heard, use_cache_branch: flag(later), ...memory });
    const token = best(result.logits!, later ? options.banned : new Set([...options.banned, ...(options.first ?? [])]));
    for (const [name, tensor] of Object.entries(result)) {
      if (!name.startsWith('present')) continue;
      // What it remembers of the sound is only worked out the first time.
      if (later && name.includes('encoder')) continue;
      memory[name.replace('present', 'past_key_values')] = tensor;
    }
    if (token === options.end) break;
    out.push(token);
    next = [token];
  }
  return out;
}

async function open(store: ModelStore, id: ModelId) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await store.readRuntime();
  const file = async (name: string) => {
    const bytes = await store.read(id, name);
    if (!bytes) throw new Error('missing');
    return bytes;
  };
  const session = async (name: string) => ort.InferenceSession.create(await file(name), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  // One after the other, so that both are never in memory twice.
  const encoder = await session('encoder');
  const decoder = await session('decoder');
  const tokenizer = JSON.parse(new TextDecoder().decode(await file('tokenizer'))) as Tokenizer;
  const words: string[] = [];
  for (const [word, n] of Object.entries(tokenizer.model.vocab)) words[n] = word;
  const special = new Map(tokenizer.added_tokens.map((t) => [t.content, t.id]));
  return { encoder, decoder, words, special };
}

/** Pieces that stand for single bytes, such as `<0xE2>`, are put back together into letters. */
export function moonshineText(tokens: readonly number[], words: readonly string[]): string {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (const t of tokens) {
    const word = words[t] ?? '';
    const byte = /^<0x([0-9A-F]{2})>$/.exec(word);
    if (byte) bytes.push(parseInt(byte[1]!, 16));
    else if (!/^<.*>$/.test(word)) bytes.push(...encoder.encode(word.replaceAll('▁', ' ')));
  }
  return new TextDecoder().decode(Uint8Array.from(bytes)).trim();
}

/** Whisper writes each byte as a letter that can be printed. This is the way back. */
let letters: Map<string, number> | undefined;
export function whisperText(tokens: readonly number[], words: readonly string[]): string {
  if (!letters) {
    letters = new Map();
    let extra = 256;
    for (let b = 0; b < 256; b++) letters.set(String.fromCharCode((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174 ? b : extra++), b);
  }
  const bytes = tokens.flatMap((t) => [...(words[t] ?? '')].flatMap((c) => letters!.get(c) ?? []));
  return new TextDecoder().decode(Uint8Array.from(bytes)).trim();
}

async function moonshine(store: ModelStore): Promise<Engine> {
  const { encoder, decoder, words } = await open(store, 'english');
  return {
    async transcribe(samples) {
      const { last_hidden_state: heard } = await encoder.run({ input_values: new ort.Tensor('float32', level(samples), [1, samples.length]) });
      const most = Math.min(480, Math.ceil((samples.length / 16_000) * TOKENS_A_SECOND) + 4);
      return moonshineText(await write(decoder, heard!, [1], { heads: 8, size: 52 }, { end: 2, most, banned: new Set() }), words);
    },
  };
}

async function whisper(store: ModelStore): Promise<Engine> {
  const { encoder, decoder, words, special } = await open(store, 'many');
  const id = (name: string) => special.get(`<|${name}|>`)!;
  const end = id('endoftext');
  // Everything after the end mark is a sign to the model, not a word.
  const banned = new Set([...special.values()].filter((n) => n > end));
  return {
    async transcribe(samples, language) {
      const mel = new ort.Tensor('float32', logMel(level(samples)), [1, BANDS, FRAMES]);
      const { last_hidden_state: heard } = await encoder.run({ input_features: mel });
      const start = [id('startoftranscript'), id(language), id('transcribe'), id('notimestamps')];
      const most = Math.min(220, Math.ceil((samples.length / 16_000) * TOKENS_A_SECOND) + 4);
      return whisperText(await write(decoder, heard!, start, { heads: 8, size: 64 }, { end, most, banned, first: new Set([220, end]) }), words);
    },
  };
}

export const openEngine = (store: ModelStore, id: ModelId) => (id === 'english' ? moonshine(store) : whisper(store));
