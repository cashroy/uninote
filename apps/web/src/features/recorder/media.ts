import {
  ADTS, AdtsOutputFormat, type AudioCodec, BlobSource, BufferTarget, type EncodedPacket, EncodedAudioPacketSource, EncodedPacketSink, FLAC, FlacOutputFormat, Input, MATROSKA,
  Mp3OutputFormat, MP3, MP4, Mp4OutputFormat, OGG, OggOutputFormat, Output, type OutputFormat, QTFF, StreamTarget, type StreamTargetChunk, WAVE, WavOutputFormat, WEBM, WebMOutputFormat,
} from 'mediabunny';

/**
 * Audio files, without decoding them unless someone needs to hear the samples. Everything is read and written a
 * piece at a time, so three hours are no harder than three minutes.
 *
 * What a browser's recorder writes is made for sending live: it does not say how long it is and has no index, so a
 * player cannot jump around in it. A recording that was cut short is several such files. `join` turns all of that into
 * one ordinary file. The sound itself is copied as it is, so nothing is lost and it takes moments.
 */

const FORMATS = [WEBM, MATROSKA, MP4, QTFF, MP3, OGG, WAVE, ADTS, FLAC];
const openInput = (blob: Blob) => new Input({ source: new BlobSource(blob), formats: FORMATS });

/** Thrown for a file with no sound that can be read. */
export class NoAudio extends Error {
  constructor(why = 'No audio was found') {
    super(why);
    this.name = 'NoAudio';
  }
}

interface Container {
  mime: string;
  ending: string;
  format: () => OutputFormat;
}
const WEBM_OUT: Container = { mime: 'audio/webm', ending: 'webm', format: () => new WebMOutputFormat() };
const OGG_OUT: Container = { mime: 'audio/ogg', ending: 'ogg', format: () => new OggOutputFormat() };
const MP4_OUT: Container = { mime: 'audio/mp4', ending: 'm4a', format: () => new Mp4OutputFormat({ fastStart: false }) };
const ADTS_OUT: Container = { mime: 'audio/aac', ending: 'aac', format: () => new AdtsOutputFormat() };
const MP3_OUT: Container = { mime: 'audio/mpeg', ending: 'mp3', format: () => new Mp3OutputFormat() };
const FLAC_OUT: Container = { mime: 'audio/flac', ending: 'flac', format: () => new FlacOutputFormat() };
const WAV_OUT: Container = { mime: 'audio/wav', ending: 'wav', format: () => new WavOutputFormat() };

/** Containers each kind of sound can go in, best for keeping first. */
function containers(codec: AudioCodec): Container[] {
  if (codec === 'opus') return [WEBM_OUT, OGG_OUT, MP4_OUT];
  if (codec === 'vorbis') return [WEBM_OUT, OGG_OUT];
  if (codec === 'aac') return [MP4_OUT, ADTS_OUT];
  if (codec === 'mp3') return [MP3_OUT, MP4_OUT];
  if (codec === 'flac') return [FLAC_OUT];
  if (codec.startsWith('pcm')) return [WAV_OUT];
  return [MP4_OUT];
}

/** Collects what a muxer writes, which now and then goes back to fill in the start, as blobs and not in memory. */
export class BlobWriter {
  private parts: { at: number; blob: Blob }[] = [];
  private end = 0;

  write(at: number, data: Uint8Array<ArrayBuffer>) {
    // Copied, because the muxer uses its buffer again.
    const blob = new Blob([data]);
    if (at < this.end) {
      const to = at + blob.size;
      this.parts = this.parts.flatMap((p) => {
        const until = p.at + p.blob.size;
        if (until <= at || p.at >= to) return [p];
        return [
          ...(p.at < at ? [{ at: p.at, blob: p.blob.slice(0, at - p.at) }] : []),
          ...(until > to ? [{ at: to, blob: p.blob.slice(to - p.at) }] : []),
        ];
      });
    }
    this.parts.push({ at, blob });
    this.end = Math.max(this.end, at + blob.size);
  }

  toBlob(type: string): Blob {
    this.parts.sort((a, b) => a.at - b.at);
    let at = 0;
    for (const p of this.parts) {
      if (p.at !== at) throw new Error('The file has a hole in it');
      at += p.blob.size;
    }
    return new Blob(this.parts.map((p) => p.blob), { type });
  }
}

export interface Joined {
  blob: Blob;
  ending: string;
  seconds: number;
  /** Where each piece starts in the whole, in seconds. */
  offsets: number[];
}

/**
 * One file out of several, in order. A piece that breaks off in the middle is used up to there.
 * Throws when there is no sound at all, or when the pieces cannot share a file.
 */
export async function join(blobs: readonly Blob[], signal?: AbortSignal): Promise<Joined> {
  const inputs = blobs.map(openInput);
  try {
    const writer = new BlobWriter();
    let output: Output | undefined;
    let source: EncodedAudioPacketSource | undefined;
    let container: Container | undefined;
    let shape = '';
    let end = 0;
    const offsets: number[] = [];
    for (const input of inputs) {
      const offset = end;
      offsets.push(offset);
      const track = await input.getPrimaryAudioTrack().catch(() => null);
      const codec = await track?.getCodec().catch(() => null);
      const config = await track?.getDecoderConfig().catch(() => null);
      if (!track || !codec || !config) continue;
      const own = `${codec}/${config.sampleRate}/${config.numberOfChannels}`;
      if (shape && own !== shape) throw new Error(`Recorded in different ways: ${shape} and ${own}`);
      let first: number | undefined;
      const packets = new EncodedPacketSink(track).packets();
      for (;;) {
        signal?.throwIfAborted();
        let next: IteratorResult<EncodedPacket, void>;
        try {
          next = await packets.next();
        } catch (error) {
          // The end of a piece that was cut off. What came before it is good.
          console.warn('A piece of the recording ends early.', error);
          break;
        }
        if (next.done) break;
        const packet = next.value;
        first ??= packet.timestamp;
        if (!output || !source) {
          shape = own;
          container = containers(codec)[0]!;
          source = new EncodedAudioPacketSource(codec);
          output = new Output({
            format: container.format(),
            target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write: ({ position, data }) => writer.write(position, data) }), { chunked: true, chunkSize: 2 ** 21 }),
          });
          output.addAudioTrack(source);
          await output.start();
        }
        const timestamp = Math.max(end && offset, packet.timestamp - first + offset);
        await source.add(packet.clone({ timestamp }), { decoderConfig: config });
        end = Math.max(end, timestamp + packet.duration);
      }
    }
    if (!output || !container || !end) throw new NoAudio();
    await output.finalize();
    return { blob: writer.toBlob(container.mime), ending: container.ending, seconds: end, offsets };
  } finally {
    for (const input of inputs) input.dispose();
  }
}

export interface Probed {
  seconds: number;
  hasVideo: boolean;
}
/** Looks at a file someone picked. Throws `NoAudio` when there is nothing to listen to. */
export async function probe(blob: Blob): Promise<Probed> {
  const input = openInput(blob);
  try {
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (!track || !(await track.getCodec())) throw new NoAudio();
    return { seconds: await track.computeDuration(), hasVideo: !!(await input.getPrimaryVideoTrack()) };
  } finally {
    input.dispose();
  }
}

/** What speech models listen to. */
export const RATE = 16_000;
/** Sound needs a moment of what came before to start cleanly. */
const RUN_UP = 0.2;

/** Reads any part of a long file. `samples` for a model on this device, `piece` to send somewhere as a small file. */
export class AudioReader {
  readonly seconds: number;
  private readonly input: Input;
  private readonly sink: EncodedPacketSink;
  private readonly codec: AudioCodec;
  private readonly config: AudioDecoderConfig;
  private works: Container | undefined;

  private constructor(input: Input, sink: EncodedPacketSink, codec: AudioCodec, config: AudioDecoderConfig, seconds: number) {
    this.input = input;
    this.sink = sink;
    this.codec = codec;
    this.config = config;
    this.seconds = seconds;
  }

  static async open(blob: Blob): Promise<AudioReader> {
    const input = openInput(blob);
    try {
      const track = await input.getPrimaryAudioTrack();
      const codec = await track?.getCodec();
      const config = await track?.getDecoderConfig();
      if (!track || !codec || !config) throw new NoAudio();
      return new AudioReader(input, new EncodedPacketSink(track), codec, config, await track.computeDuration());
    } catch (error) {
      input.dispose();
      throw error;
    }
  }

  close() {
    this.input.dispose();
  }

  /** A small file with the sound from `from` to `to`, and when it really starts. Undefined when there is none there. */
  private async cut(from: number, to: number, container: Container): Promise<{ bytes: ArrayBuffer; starts: number } | undefined> {
    const start = (await this.sink.getPacket(Math.max(0, from))) ?? (await this.sink.getFirstPacket());
    if (!start || start.timestamp >= to) return undefined;
    const source = new EncodedAudioPacketSource(this.codec);
    const target = new BufferTarget();
    const output = new Output({ format: container.format(), target });
    output.addAudioTrack(source);
    await output.start();
    for await (const packet of this.sink.packets(start)) {
      if (packet.timestamp >= to) break;
      await source.add(packet.clone({ timestamp: Math.max(0, packet.timestamp - start.timestamp) }), { decoderConfig: this.config });
    }
    await output.finalize();
    return { bytes: target.buffer!, starts: start.timestamp };
  }

  async piece(from: number, to: number): Promise<Blob | undefined> {
    // Raw AAC and Ogg are the ones that services accept.
    const container = containers(this.codec).find((c) => c === ADTS_OUT || c === OGG_OUT) ?? containers(this.codec)[0]!;
    const cut = await this.cut(from, to, container);
    return cut && new Blob([cut.bytes], { type: container.mime });
  }

  /** The sound itself, in one channel at `RATE`. Always the length asked for, with silence where the file has none. */
  async samples(from: number, to: number): Promise<Float32Array<ArrayBuffer>> {
    const wanted = new Float32Array(Math.round((to - from) * RATE));
    let failure: unknown;
    for (const container of this.works ? [this.works] : containers(this.codec)) {
      const cut = await this.cut(from - RUN_UP, to + 0.1, container);
      if (!cut) return wanted;
      let sound: AudioBuffer;
      try {
        sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(cut.bytes);
      } catch (error) {
        // Browsers differ in which containers they take from us, so try the next.
        failure = error;
        continue;
      }
      this.works = container;
      const skip = Math.round((from - cut.starts) * RATE);
      for (let c = 0; c < sound.numberOfChannels; c++) {
        const channel = sound.getChannelData(c);
        for (let i = Math.max(0, -skip); i < wanted.length && i + skip < channel.length; i++) wanted[i]! += channel[i + skip]! / sound.numberOfChannels;
      }
      return wanted;
    }
    throw new NoAudio(`This browser cannot decode ${this.codec}: ${String((failure as Error)?.message)}`);
  }
}
