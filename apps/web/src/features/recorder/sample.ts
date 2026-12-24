import { AppendOnlyStreamTarget, EncodedAudioPacketSource, EncodedPacket, Mp4OutputFormat, Output, WebMOutputFormat } from 'mediabunny';

/**
 * For tests: a file as a browser's recorder writes it, with no length and no index. The sound is one packet of
 * silence repeated, so three hours take a moment to make. Not part of the app.
 */
const SILENCE = new Uint8Array([0xf8, 0xff, 0xfe]);
/** OpusHead: one channel at 48 kHz. */
const HEAD = new Uint8Array([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]);

export async function pretendRecording(seconds: number, { packet = 0.02, container = 'webm', filler = 0 }: { packet?: number; container?: 'webm' | 'mp4'; filler?: number } = {}): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const target = new AppendOnlyStreamTarget(new WritableStream({ write: (chunk: Uint8Array) => void chunks.push(new Uint8Array(chunk)) }));
  const output = new Output({ format: container === 'webm' ? new WebMOutputFormat({ appendOnly: true }) : new Mp4OutputFormat({ fastStart: 'fragmented' }), target });
  const source = new EncodedAudioPacketSource('opus');
  output.addAudioTrack(source);
  await output.start();
  const data = new Uint8Array(SILENCE.length + filler);
  data.set(SILENCE);
  const decoderConfig = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, description: HEAD };
  for (let i = 0; i * packet < seconds; i++) await source.add(new EncodedPacket(data, 'key', i * packet, packet), i ? undefined : { decoderConfig });
  await output.finalize();
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
