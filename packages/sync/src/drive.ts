import { SyncError } from './errors';

export interface AccessToken {
  token: string;
  /** Google's fixed id for whoever this token belongs to. */
  accountId: string;
}

/**
 * Gives a short-lived Google access token. The web and desktop apps each have their own.
 * Throws a `SyncError` with `sign-in` when the student has to sign in again, `offline` when there is no network.
 */
export interface TokenSource {
  /** `fresh`: the last one was refused, so do not hand out the same one again. */
  getAccessToken(options?: { fresh?: boolean }): Promise<AccessToken>;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  createdTime?: string;
  /** Bytes, as text: that is how Drive sends it. */
  size?: string;
  trashed?: boolean;
  /** Put in the bin itself, rather than being inside a folder that was. */
  explicitlyTrashed?: boolean;
  sha256Checksum?: string;
}

export interface NewFile {
  id: string;
  name: string;
  parents: string[];
  mimeType?: string;
  appProperties?: Record<string, string>;
}

export interface Quota {
  /** Null when the account has no limit. */
  limit: number | null;
  usage: number;
}

export interface UploadOptions {
  /** A resumable upload started earlier. Carries on from where Google got to. */
  session?: string | undefined;
  /** Called with the address of a new resumable upload, so it can be kept in case the app closes. */
  onSession?: (address: string) => Promise<void>;
  onProgress?: (sent: number) => void;
}

export interface DriveOptions {
  tokens: TokenSource;
  /** Only this person's Drive may be touched. */
  accountId: string;
  /** Differs only in tests and local development. */
  baseUrl?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Tries for each request before giving up until the next sync. */
  attempts?: number;
  signal?: AbortSignal;
}

export const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,mimeType,parents,appProperties,createdTime,size,trashed,explicitlyTrashed,sha256Checksum';
/** Google's limit for sending a file in one request. */
const SMALL = 5 * 1024 * 1024;
/** Must be a multiple of 256 KB. Small enough to finish inside the time limit on slow Wi-Fi. */
const PIECE = 4 * 1024 * 1024;
const QUICK = 30_000;
const SLOW = 180_000;
const MAX_WAIT = 32_000;

const BUSY = new Set(['userRateLimitExceeded', 'rateLimitExceeded', 'dailyLimitExceeded', 'sharingRateLimitExceeded']);

/** A failure worth another try straight away, after a pause. */
class Again extends Error {
  readonly problem: 'busy' | 'offline';
  readonly wait: number | undefined;
  constructor(problem: 'busy' | 'offline', message: string, wait?: number) {
    super(message);
    this.problem = problem;
    this.wait = wait;
  }
}

class Status extends Error {
  readonly status: number;
  constructor(status: number, reason: string) {
    // Reasons are Google's fixed words. Never put an address or a file name here: errors get logged.
    super(`Google Drive answered ${status}${reason ? ` ${reason}` : ''}`);
    this.name = 'DriveStatusError';
    this.status = status;
  }
}

export const statusOf = (error: unknown) => (error instanceof Status ? error.status : undefined);

/** The few Drive requests UniNote makes, each safe to repeat after a lost answer. */
export class Drive {
  private readonly o: Required<Omit<DriveOptions, 'signal'>> & { signal?: AbortSignal };
  private readonly upload_: string;
  private readonly files: string;

  constructor(options: DriveOptions) {
    this.o = {
      baseUrl: 'https://www.googleapis.com',
      fetch: (...args) => fetch(...args),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      random: Math.random,
      attempts: 5,
      ...options,
    };
    this.files = `${this.o.baseUrl}/drive/v3/files`;
    this.upload_ = `${this.o.baseUrl}/upload/drive/v3/files`;
  }

  /** Every file the app can see in one space. Deleted ones may linger and new ones may be missing for a while. */
  async list(space: 'appDataFolder' | 'drive'): Promise<DriveFile[]> {
    const all: DriveFile[] = [];
    let page: string | undefined;
    do {
      const query = new URLSearchParams({ spaces: space, pageSize: '1000', fields: `nextPageToken,files(${FIELDS})` });
      if (page) query.set('pageToken', page);
      const part = await this.json<{ files: DriveFile[]; nextPageToken?: string }>(`${this.files}?${query}`);
      all.push(...part.files);
      page = part.nextPageToken;
    } while (page);
    return all;
  }

  /** Undefined when it does not exist. Unlike a listing, this is always up to date. */
  async get(id: string): Promise<DriveFile | undefined> {
    try {
      return await this.json<DriveFile>(`${this.files}/${encodeURIComponent(id)}?fields=${FIELDS}`);
    } catch (error) {
      if (statusOf(error) === 404) return undefined;
      throw error;
    }
  }

  /** An id to create a file with. Using the same id again after a lost answer cannot make a second file. */
  async newId(space: 'appDataFolder' | 'drive'): Promise<string> {
    const { ids } = await this.json<{ ids: string[] }>(`${this.files}/generateIds?count=1&space=${space}`);
    return ids[0]!;
  }

  async createFolder(folder: NewFile): Promise<DriveFile> {
    try {
      return await this.json<DriveFile>(`${this.files}?fields=${FIELDS}`, jsonBody('POST', { ...folder, mimeType: FOLDER }));
    } catch (error) {
      return this.madeEarlier(error, folder.id);
    }
  }

  async update(id: string, patch: Partial<DriveFile>, move?: { to: string; from: string[] }): Promise<DriveFile> {
    const query = new URLSearchParams({ fields: FIELDS });
    if (move) {
      query.set('addParents', move.to);
      if (move.from.length) query.set('removeParents', move.from.join(','));
    }
    return this.json<DriveFile>(`${this.files}/${encodeURIComponent(id)}?${query}`, jsonBody('PATCH', patch));
  }

  /** For good, not to the bin. Only used on the app's own hidden files. */
  async delete(id: string): Promise<void> {
    try {
      await this.send(`${this.files}/${encodeURIComponent(id)}`, { method: 'DELETE' }, async () => undefined);
    } catch (error) {
      if (statusOf(error) !== 404) throw error;
    }
  }

  async quota(): Promise<Quota> {
    const { storageQuota: q } = await this.json<{ storageQuota: { limit?: string; usage: string } }>(`${this.o.baseUrl}/drive/v3/about?fields=storageQuota`);
    return { limit: q.limit === undefined ? null : Number(q.limit), usage: Number(q.usage) };
  }

  /** Large files come in pieces, so a dropped connection costs one piece and not the whole file. */
  async download(id: string, size?: number, onProgress?: (got: number) => void): Promise<Blob> {
    const address = `${this.files}/${encodeURIComponent(id)}?alt=media`;
    if (!size || size <= PIECE) return this.send(address, {}, (r) => r.blob(), SLOW);
    const parts: Blob[] = [];
    for (let at = 0; at < size; ) {
      const range = `bytes=${at}-${Math.min(at + PIECE, size) - 1}`;
      const { status, blob } = await this.send(address, { headers: { Range: range } }, async (r) => ({ status: r.status, blob: await r.blob() }), SLOW);
      // Some answers ignore the range and send everything.
      if (status === 200) return blob;
      if (!blob.size) throw new SyncError('offline', 'A download came back empty');
      parts.push(blob);
      at += blob.size;
      onProgress?.(at);
    }
    return new Blob(parts);
  }

  async upload(file: NewFile, contents: Blob, options: UploadOptions = {}): Promise<DriveFile> {
    try {
      return contents.size <= SMALL ? await this.uploadWhole(file, contents) : await this.uploadPieces(file, contents, options);
    } catch (error) {
      return this.madeEarlier(error, file.id);
    }
  }

  /** 409 means an earlier try did work, and only its answer was lost. */
  private async madeEarlier(error: unknown, id: string): Promise<DriveFile> {
    const made = statusOf(error) === 409 ? await this.get(id) : undefined;
    if (!made) throw error;
    return made;
  }

  private uploadWhole(file: NewFile, contents: Blob): Promise<DriveFile> {
    const edge = `uninote-${Math.floor(this.o.random() * 1e15).toString(36)}`;
    const body = new Blob([
      `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(file)}\r\n--${edge}\r\nContent-Type: ${file.mimeType ?? 'application/octet-stream'}\r\n\r\n`,
      contents,
      `\r\n--${edge}--`,
    ]);
    return this.json(
      `${this.upload_}?uploadType=multipart&fields=${FIELDS}`,
      { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body },
      SLOW,
    );
  }

  private async uploadPieces(file: NewFile, contents: Blob, { session, onSession, onProgress }: UploadOptions): Promise<DriveFile> {
    const total = contents.size;
    type Step = { done: DriveFile } | { next: number };
    const read = async (r: Response): Promise<Step> => {
      if (r.status !== 308) return { done: (await r.json()) as DriveFile };
      const got = /-(\d+)$/.exec(r.headers.get('Range') ?? '');
      return { next: got ? Number(got[1]) + 1 : 0 };
    };
    // Safe to repeat, and says how far the upload really got, whatever happened to the last answer.
    const ask = (address: string) => this.send(address, { method: 'PUT', headers: { 'Content-Range': `bytes */${total}` } }, read);

    for (let restarts = 0; ; restarts++) {
      try {
        let step: Step = { next: 0 };
        if (session) {
          step = await ask(session);
        } else {
          session = await this.send(
            `${this.upload_}?uploadType=resumable&fields=${FIELDS}`,
            {
              ...jsonBody('POST', file),
              headers: {
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Type': file.mimeType ?? 'application/octet-stream',
                'X-Upload-Content-Length': String(total),
              },
            },
            async (r) => r.headers.get('Location') ?? undefined,
          );
          if (!session) throw new SyncError('other', 'Google Drive did not start the upload');
          await onSession?.(session);
        }
        let stuck = 0;
        while ('next' in step) {
          const from = step.next;
          onProgress?.(from);
          const to = Math.min(from + PIECE, total);
          try {
            step = await this.send(
              session,
              { method: 'PUT', headers: { 'Content-Range': `bytes ${from}-${to - 1}/${total}` }, body: contents.slice(from, to) },
              read, SLOW, 1,
            );
          } catch (error) {
            if (!(error instanceof SyncError) || (error.problem !== 'offline' && error.problem !== 'busy')) throw error;
            await this.pause(stuck, error.retryAfter);
            step = await ask(session);
          }
          stuck = 'next' in step && step.next <= from ? stuck + 1 : 0;
          if (stuck >= this.o.attempts) throw new SyncError('offline', 'An upload stopped making progress');
        }
        return step.done;
      } catch (error) {
        const status = statusOf(error);
        // The upload address ran out, usually after a week. Start again, with the same file id.
        if (!session || restarts >= 2 || (status !== 404 && status !== 410 && status !== 400)) throw error;
        session = undefined;
      }
    }
  }

  private json<R>(address: string, init: RequestInit = {}, limit?: number): Promise<R> {
    return this.send(address, init, (r) => r.json() as Promise<R>, limit);
  }

  private pause(attempt: number, asked?: number): Promise<void> {
    return this.o.sleep(Math.max(asked ?? 0, Math.min(2 ** attempt * 1000, MAX_WAIT) + this.o.random() * 1000));
  }

  /** One request with retries. `read` runs inside the retry, because a connection can drop halfway through the answer. */
  private async send<R>(address: string, init: RequestInit, read: (r: Response) => Promise<R>, limit = QUICK, attempts = this.o.attempts): Promise<R> {
    let refused = false;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(address, init, read, limit, refused);
      } catch (error) {
        if (statusOf(error) === 401) {
          if (refused) throw new SyncError('sign-in', 'Google refused a new access token');
          refused = true;
          continue;
        }
        if (!(error instanceof Again)) throw error;
        if (attempt + 1 >= attempts || (error.wait ?? 0) > MAX_WAIT * 2) throw new SyncError(error.problem, error.message, error.wait);
        await this.pause(attempt, error.wait);
      }
    }
  }

  private async once<R>(address: string, init: RequestInit, read: (r: Response) => Promise<R>, limit: number, fresh: boolean): Promise<R> {
    const { signal } = this.o;
    const stopped = () => new SyncError('offline', 'Sync was stopped');
    if (signal?.aborted) throw stopped();
    const { token, accountId } = await this.o.tokens.getAccessToken({ fresh });
    // Checked on every request: another tab may have signed in as someone else since the last one.
    if (accountId !== this.o.accountId) throw new SyncError('account', 'Signed in with a different Google account');

    const stop = new AbortController();
    const abort = () => stop.abort();
    signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, limit);
    try {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const response = await this.o.fetch(address, { ...init, headers, signal: stop.signal, credentials: 'omit', cache: 'no-store' });
      if (response.ok || response.status === 308) return await read(response);
      throw await failure(response);
    } catch (error) {
      if (error instanceof Again || error instanceof Status || error instanceof SyncError) throw error;
      if (signal?.aborted) throw stopped();
      // Network errors, time limits and answers cut off halfway all end here.
      throw new Again('offline', 'The connection to Google Drive dropped');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
}

function jsonBody(method: string, body: object): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body) };
}

async function failure(response: Response): Promise<Error> {
  const { status } = response;
  const body = (await response.json().catch(() => null)) as { error?: { errors?: { reason?: string }[]; status?: string; details?: { reason?: string }[] } } | null;
  const reasons = [...(body?.error?.errors ?? []), ...(body?.error?.details ?? [])].map((e) => e.reason ?? '');
  const reason = reasons.find((r) => /^\w+$/.test(r)) ?? '';
  const seconds = Number(response.headers.get('Retry-After'));
  const wait = seconds > 0 ? seconds * 1000 : undefined;
  if (status === 429 || status >= 500 || (status === 403 && BUSY.has(reason))) return new Again('busy', `Google Drive is busy (${status})`, wait);
  if (status === 403 && reason === 'storageQuotaExceeded') return new SyncError('full', 'Google Drive is full');
  if (status === 403 && reasons.some((r) => r === 'insufficientPermissions' || r === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
    return new SyncError('permission', 'UniNote does not have permission to use Drive');
  }
  return new Status(status, reason);
}
