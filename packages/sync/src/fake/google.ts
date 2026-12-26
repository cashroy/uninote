/**
 * A pretend Google: the sign-in pages and the parts of Drive that UniNote uses, for tests and local
 * development. It behaves like the real one where that is awkward: listings lag behind, tokens run out,
 * folders take their contents to the bin with them, and an upload can work while its answer gets lost.
 *
 * Nothing here is used by the app itself, and it only ever holds invented accounts.
 */

const DRIVE = 'https://www.googleapis.com/auth/drive';
export const SCOPES = ['openid', 'email', 'profile', `${DRIVE}.file`, `${DRIVE}.appdata`];
const FOLDER = 'application/vnd.google-apps.folder';
const DAY = 24 * 3600_000;

export type Fault =
  /** An error answer, before anything happens. */
  | { kind: 'error'; status: number; reason: string; retryAfter?: number }
  /** The connection drops before the request arrives, or after it worked but before the answer. */
  | { kind: 'cut'; when: 'before' | 'after' | 'halfway' }
  | { kind: 'slow'; ms: number };

export interface FakeRequest {
  method: string;
  /** Without the server's own prefix, e.g. `/drive/v3/files`. */
  path: string;
  user: string | null;
  /** `multipart` or `resumable`, for uploads. */
  upload: string | null;
}

export interface FakeOptions {
  /** Where it is served, e.g. `http://localhost:5182/fake-google`. */
  baseUrl?: string;
  now?: () => number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** How long a listing takes to show a change. */
  lag?: () => number;
  /** Called for every Drive and token request. Return a fault to make it go wrong. */
  fault?: (request: FakeRequest) => Fault | undefined;
  /** Google ends sign-ins after 7 days while an app is in testing mode. */
  testing?: boolean;
  /** Bytes each account may store. */
  storage?: number;
  webClient?: { id: string; secret: string };
  desktopClient?: { id: string; secret?: string };
}

export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parent: string;
  appProperties: Record<string, string>;
  createdTime: string;
  bytes: Uint8Array;
  sha256: string;
  binned: boolean;
  space: 'drive' | 'appDataFolder';
  /** What listings showed before the latest change, and until when they still show it. */
  before: Omit<FakeFile, 'before'> | null;
  staleUntil: number;
}

export interface FakeUser {
  id: string;
  email: string;
  files: Map<string, FakeFile>;
  /** Deleted for good, but still in listings for a while. */
  ghosts: FakeFile[];
  storage: number;
}

interface Upload {
  user: string;
  meta: Meta;
  total: number;
  got: Uint8Array;
  expires: number;
  done: string | null;
}
interface Meta {
  id?: string;
  name?: string;
  mimeType?: string;
  parents?: string[];
  appProperties?: Record<string, string | null>;
  trashed?: boolean;
}
interface Grant {
  user: string;
  scopes: string[];
  client: string;
  expires: number;
}

class Stop extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super('stop');
    this.response = response;
  }
}

/** What `fetch` throws when a connection drops. */
export class ConnectionCut extends TypeError {
  constructor() {
    super('fetch failed');
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=UTF-8', ...headers } });
const fail = (status: number, reason: string, headers?: Record<string, string>) =>
  new Stop(json({ error: { code: status, message: reason, errors: [{ domain: 'global', reason, message: reason }] } }, status, headers));
const html = (body: string, status = 200) =>
  new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pretend Google</title>
<style>body{font:16px system-ui;max-width:420px;margin:40px auto;padding:0 20px}label{display:block;margin:12px 0}input[type=email]{width:100%;padding:8px;box-sizing:border-box}button{padding:10px 16px;margin-right:8px}</style>${body}</html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = (bytes: Uint8Array) => crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);

export class FakeGoogle {
  readonly users = new Map<string, FakeUser>();
  /** Every request to Drive, for counting. */
  readonly requests: FakeRequest[] = [];
  fault: FakeOptions['fault'];
  testing: boolean;
  private readonly o: Required<Omit<FakeOptions, 'fault' | 'testing'>>;
  private readonly prefix: string;
  private readonly codes = new Map<string, Grant & { redirect: string; challenge: string; nonce: string }>();
  private readonly refresh = new Map<string, Grant>();
  private readonly access = new Map<string, Grant>();
  private readonly uploads = new Map<string, Upload>();
  private readonly ids = new Map<string, 'drive' | 'appDataFolder'>();
  private count = 0;

  constructor(options: FakeOptions = {}) {
    this.fault = options.fault;
    this.testing = options.testing ?? true;
    this.o = {
      baseUrl: 'https://google.test', now: Date.now, random: Math.random, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), lag: () => 0,
      storage: 15e9, webClient: { id: 'fake-web-client', secret: 'fake-web-secret' }, desktopClient: { id: 'fake-desktop-client' }, ...options,
    };
    this.prefix = new URL(this.o.baseUrl).pathname.replace(/\/$/, '');
  }

  /** A stand-in for `fetch`. */
  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const { signal } = request;
    const answer = this.handle(request);
    return new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException('Aborted', 'AbortError'));
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort);
      answer.then(resolve, reject);
    });
  };

  user(email: string): FakeUser {
    const key = email.trim().toLowerCase();
    let user = this.users.get(key);
    if (!user) {
      user = { id: `1000000000000000${1000 + this.users.size}`, email: key, files: new Map(), ghosts: [], storage: this.o.storage };
      this.users.set(key, user);
    }
    return user;
  }

  /** A signed-in access token, without going through the pages. */
  tokenFor(email: string, scopes = SCOPES): { token: string; accountId: string } {
    const token = this.secret('at');
    this.access.set(token, { user: this.user(email).email, scopes, client: this.o.webClient.id, expires: this.o.now() + 3600_000 });
    return { token, accountId: this.user(email).id };
  }

  /** As if the student removed UniNote on their Google account page. */
  revokeAll(email: string) {
    for (const map of [this.refresh, this.access]) for (const [token, grant] of map) if (grant.user === email.trim().toLowerCase()) map.delete(token);
  }

  /** As if the student used "Delete hidden app data" in Drive's settings. */
  clearHidden(email: string) {
    const user = this.user(email);
    for (const file of [...user.files.values()]) if (file.space === 'appDataFolder') this.erase(user, file);
  }

  /** The visible files as paths, such as `UniNote/COMPX101/Week 3/Slides.pdf`. */
  tree(email: string): string[] {
    const user = this.user(email);
    const path = (f: FakeFile): string => {
      const parent = user.files.get(f.parent);
      return parent ? `${path(parent)}/${f.name}` : f.name;
    };
    return [...user.files.values()].filter((f) => f.space === 'drive' && f.mimeType !== FOLDER && !this.trashed(user, f)).map(path).sort();
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.startsWith(this.prefix) ? url.pathname.slice(this.prefix.length) : url.pathname;
    const origin = request.headers.get('Origin');
    // Like Google, answers any website, and says which headers it may read.
    const cors: Record<string, string> = origin
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Location, Range, Retry-After', Vary: 'Origin' }
      : {};
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE', 'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') ?? '' },
      });
    }
    let response: Response;
    let cut = false;
    try {
      if (path === '/o/oauth2/v2/auth') return await this.signInPage(url, request);
      const grant = path.startsWith('/drive/') || path.startsWith('/upload/') ? this.authorise(request) : null;
      const info = { method: request.method, path, user: grant?.user ?? null, upload: url.searchParams.get('uploadType') };
      if (grant) this.requests.push(info);
      const fault = this.fault?.(info);
      if (fault?.kind === 'slow') await this.o.sleep(fault.ms);
      if (fault?.kind === 'error') {
        throw fail(fault.status, fault.reason, fault.retryAfter ? { 'Retry-After': String(fault.retryAfter) } : undefined);
      }
      if (fault?.kind === 'cut' && fault.when === 'before') throw new ConnectionCut();
      response = await this.route(path, url, request, grant);
      if (fault?.kind === 'cut') {
        if (fault.when === 'after') throw new ConnectionCut();
        cut = true;
      }
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      response = error.response;
    }
    for (const [k, v] of Object.entries(cors)) response.headers.set(k, v);
    return cut ? this.halve(response) : response;
  }

  /** The answer starts, then the connection drops. */
  private async halve(response: Response): Promise<Response> {
    const bytes = new Uint8Array(await response.arrayBuffer());
    let sent = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) return controller.error(new ConnectionCut());
        sent = true;
        controller.enqueue(bytes.slice(0, Math.floor(bytes.length / 2) + 1));
      },
    });
    return new Response(response.status === 204 ? null : body, { status: response.status, headers: response.headers });
  }

  private secret(kind: string): string {
    return `fake-${kind}-${(++this.count).toString(36)}-${base64url(crypto.getRandomValues(new Uint8Array(18)))}`;
  }

  private authorise(request: Request): Grant {
    const token = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    const grant = token && this.access.get(token);
    if (!grant || grant.expires < this.o.now()) throw fail(401, 'authError');
    return grant;
  }

  private async route(path: string, url: URL, request: Request, grant: Grant | null): Promise<Response> {
    if (path === '/token' && request.method === 'POST') return this.token(new URLSearchParams(await request.text()));
    if (path === '/oauth2/v3/certs') return this.certs();
    if (path === '/revoke' && request.method === 'POST') return this.revoke(new URLSearchParams(await request.text()).get('token') ?? url.searchParams.get('token') ?? '');
    if (!grant) throw fail(404, 'notFound');
    const user = this.user(grant.user);
    const may = (scope: string) => {
      if (!grant.scopes.includes(scope)) throw fail(403, 'insufficientPermissions');
    };
    const mayUse = (space: string) => may(space === 'appDataFolder' ? `${DRIVE}.appdata` : `${DRIVE}.file`);

    if (path === '/drive/v3/about') {
      if (!url.searchParams.get('fields')) throw fail(400, 'required');
      return json({ storageQuota: { limit: String(user.storage), usage: String(this.used(user)), usageInDrive: String(this.used(user)) } });
    }
    if (path === '/drive/v3/files/generateIds') {
      const space = url.searchParams.get('space') === 'appDataFolder' ? 'appDataFolder' : 'drive';
      const ids = Array.from({ length: Number(url.searchParams.get('count') ?? 10) }, () => `1${base64url(crypto.getRandomValues(new Uint8Array(24)))}`);
      for (const id of ids) this.ids.set(id, space);
      return json({ ids, space });
    }
    if (path === '/drive/v3/files' && request.method === 'GET') {
      const space = url.searchParams.get('spaces') ?? 'drive';
      mayUse(space);
      return this.list(user, space, url);
    }
    if (path === '/drive/v3/files' && request.method === 'POST') {
      const meta = (await request.json()) as Meta;
      return json(this.show(user, await this.create(user, meta, new Uint8Array(), mayUse)));
    }
    if (path === '/upload/drive/v3/files') return this.upload(user, url, request, mayUse);

    const id = decodeURIComponent(/^\/drive\/v3\/files\/([^/]+)$/.exec(path)?.[1] ?? '');
    const file = user.files.get(id);
    if (!file) throw fail(404, 'notFound');
    mayUse(file.space);
    if (request.method === 'GET') {
      if (url.searchParams.get('alt') !== 'media') return json(this.show(user, file));
      return this.media(file, request.headers.get('Range'));
    }
    if (request.method === 'DELETE') {
      this.erase(user, file);
      return new Response(null, { status: 204 });
    }
    if (request.method === 'PATCH') return json(this.show(user, this.patch(user, file, (await request.json()) as Meta, url)));
    throw fail(404, 'notFound');
  }

  private media(file: FakeFile, range: string | null): Response {
    const headers = { 'Content-Type': file.mimeType };
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? [];
    if (from === undefined) return new Response(file.bytes as Uint8Array<ArrayBuffer>, { headers });
    const end = Math.min(to ? Number(to) + 1 : Infinity, file.bytes.length);
    return new Response(file.bytes.slice(Number(from), end), {
      status: 206, headers: { ...headers, 'Content-Range': `bytes ${from}-${end - 1}/${file.bytes.length}` },
    });
  }

  private list(user: FakeUser, space: string, url: URL): Response {
    const now = this.o.now();
    const shown: FakeFile[] = [];
    for (const f of [...user.files.values(), ...user.ghosts]) {
      if (f.space !== space) continue;
      const lagging = f.staleUntil > now;
      const as = lagging ? f.before : user.ghosts.includes(f) ? null : f;
      if (as) shown.push(as as FakeFile);
    }
    shown.sort((a, b) => (a.createdTime < b.createdTime ? 1 : a.createdTime > b.createdTime ? -1 : a.id < b.id ? 1 : -1));
    const size = Math.min(Number(url.searchParams.get('pageSize') ?? 100), 1000);
    const at = Number(url.searchParams.get('pageToken') ?? 0);
    return json({
      files: shown.slice(at, at + size).map((f) => this.show(user, f)),
      ...(at + size < shown.length ? { nextPageToken: String(at + size) } : {}),
    });
  }

  /** In the bin, or inside something that is. */
  trashed(user: FakeUser, file: FakeFile): boolean {
    const parent = user.files.get(file.parent);
    return file.binned || (!!parent && this.trashed(user, parent));
  }

  private show(user: FakeUser, f: FakeFile) {
    return {
      kind: 'drive#file', id: f.id, name: f.name, mimeType: f.mimeType, parents: [f.parent], appProperties: f.appProperties, createdTime: f.createdTime,
      trashed: this.trashed(user, f), explicitlyTrashed: f.binned,
      ...(f.mimeType === FOLDER ? {} : { size: String(f.bytes.length), sha256Checksum: f.sha256 }),
    };
  }

  private used(user: FakeUser) {
    return [...user.files.values()].reduce((sum, f) => sum + f.bytes.length, 0);
  }

  /** Remember what listings go on showing until the change gets through. */
  private lagging(file: FakeFile, created = false) {
    const { before: _, ...now } = file;
    if (file.staleUntil <= this.o.now()) file.before = created ? null : now;
    file.staleUntil = this.o.now() + this.o.lag();
  }

  private async create(user: FakeUser, meta: Meta, bytes: Uint8Array, mayUse: (space: string) => void): Promise<FakeFile> {
    const parent = meta.parents?.[0] ?? 'root';
    const inside = user.files.get(parent);
    const space = parent === 'appDataFolder' || inside?.space === 'appDataFolder' ? 'appDataFolder' : 'drive';
    mayUse(space);
    if (parent !== 'root' && parent !== 'appDataFolder' && !inside) throw fail(404, 'notFound');
    const id = meta.id ?? `1${base64url(crypto.getRandomValues(new Uint8Array(24)))}`;
    if (meta.id && this.ids.get(meta.id) !== space) throw fail(400, 'invalid');
    if (user.files.has(id)) throw fail(409, 'fileIdInUse');
    if (this.used(user) + bytes.length > user.storage) throw fail(403, 'storageQuotaExceeded');
    const appProperties: Record<string, string> = {};
    this.setProperties(appProperties, meta.appProperties);
    const file: FakeFile = {
      id, name: meta.name ?? 'Untitled', mimeType: meta.mimeType ?? 'application/octet-stream', parent, appProperties,
      createdTime: new Date(this.o.now()).toISOString(), bytes, sha256: hex(await sha256(bytes)), binned: false, space, before: null, staleUntil: 0,
    };
    // Someone else may have used the id while we were hashing.
    if (user.files.has(id)) throw fail(409, 'fileIdInUse');
    this.lagging(file, true);
    user.files.set(id, file);
    return file;
  }

  private setProperties(target: Record<string, string>, given: Meta['appProperties']) {
    for (const [k, v] of Object.entries(given ?? {})) {
      if (v === null) delete target[k];
      else if (new TextEncoder().encode(k + v).length > 124) throw fail(400, 'propertyTooLarge');
      else target[k] = v;
    }
  }

  private patch(user: FakeUser, file: FakeFile, meta: Meta, url: URL): FakeFile {
    if (file.space === 'appDataFolder' && (meta.trashed !== undefined || url.searchParams.has('addParents'))) throw fail(403, 'notSupportedForAppDataFolderFiles');
    const to = url.searchParams.get('addParents');
    if (to && to !== 'root' && !user.files.has(to)) throw fail(404, 'notFound');
    this.lagging(file);
    file.appProperties = { ...file.appProperties };
    this.setProperties(file.appProperties, meta.appProperties);
    if (meta.name !== undefined) file.name = meta.name;
    if (meta.trashed !== undefined) file.binned = meta.trashed;
    if (to) file.parent = to;
    return file;
  }

  private erase(user: FakeUser, file: FakeFile) {
    this.lagging(file);
    user.files.delete(file.id);
    user.ghosts.push(file);
    for (const child of [...user.files.values()]) if (child.parent === file.id) this.erase(user, child);
  }

  private async upload(user: FakeUser, url: URL, request: Request, mayUse: (space: string) => void): Promise<Response> {
    const type = url.searchParams.get('uploadType');
    const session = url.searchParams.get('upload_id');
    if (request.method === 'POST' && type === 'multipart') {
      const bytes = new Uint8Array(await request.arrayBuffer());
      const edge = /boundary=(.+)$/.exec(request.headers.get('Content-Type') ?? '')?.[1];
      if (!edge) throw fail(400, 'badContent');
      const { meta, contents } = splitParts(bytes, edge);
      if (contents.length > 5 * 1024 * 1024) throw fail(413, 'uploadTooLarge');
      return json(this.show(user, await this.create(user, meta, contents, mayUse)));
    }
    if (request.method === 'POST' && type === 'resumable') {
      const meta = (await request.json()) as Meta;
      if (meta.id && user.files.has(meta.id)) throw fail(409, 'fileIdInUse');
      const total = Number(request.headers.get('X-Upload-Content-Length'));
      if (this.used(user) + total > user.storage) throw fail(403, 'storageQuotaExceeded');
      const id = this.secret('upload');
      this.uploads.set(id, { user: user.email, meta, total, got: new Uint8Array(), expires: this.o.now() + 7 * DAY, done: null });
      return new Response(null, { status: 200, headers: { Location: `${this.o.baseUrl}/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` } });
    }
    if (request.method === 'PUT' && session) {
      const upload = this.uploads.get(session);
      if (!upload || upload.user !== user.email || upload.expires < this.o.now()) throw fail(404, 'notFound');
      const finished = () => json(this.show(user, user.files.get(upload.done!)!));
      if (upload.done) return finished();
      const incomplete = () => new Response(null, { status: 308, headers: upload.got.length ? { Range: `bytes=0-${upload.got.length - 1}` } : {} });
      const [, from, to] = /^bytes (\d+)-(\d+)\/\d+$/.exec(request.headers.get('Content-Range') ?? '') ?? [];
      if (from === undefined) return incomplete();
      const piece = new Uint8Array(await request.arrayBuffer());
      const last = Number(to) + 1 === upload.total;
      if (Number(from) !== upload.got.length || piece.length !== Number(to) - Number(from) + 1 || (!last && piece.length % (256 * 1024))) throw fail(400, 'badRequest');
      // Google may keep only the first part of what was sent.
      const kept = !last && piece.length > 256 * 1024 && this.o.random() < 0.2 ? piece.slice(0, 256 * 1024) : piece;
      const joined = new Uint8Array(upload.got.length + kept.length);
      joined.set(upload.got);
      joined.set(kept, upload.got.length);
      upload.got = joined;
      if (joined.length < upload.total) return incomplete();
      upload.done = (await this.create(user, upload.meta, joined, mayUse)).id;
      return finished();
    }
    throw fail(400, 'badRequest');
  }

  // ---- Sign-in ----

  private async signInPage(url: URL, request: Request): Promise<Response> {
    const q = url.searchParams;
    const client = q.get('client_id');
    const redirect = q.get('redirect_uri') ?? '';
    const bad = (why: string) => html(`<h1>Error 400: ${escape(why)}</h1>`, 400);
    if (client !== this.o.webClient.id && client !== this.o.desktopClient.id) return bad('invalid_client');
    const loopback = /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(redirect);
    if (client === this.o.desktopClient.id ? !loopback : !redirect.endsWith('/api/auth/callback')) return bad('redirect_uri_mismatch');
    if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge') || !q.get('state')) return bad('invalid_request');
    const asked = (q.get('scope') ?? '').split(' ');
    if (request.method !== 'POST') {
      return html(`<h1>Pretend Google sign-in</h1><p>For testing only. Never type a real password anywhere here.</p>
<form method="post"><label>Email <input type="email" name="email" required value="${escape(q.get('login_hint') ?? 'alex@example.com')}"></label>
<label><input type="checkbox" name="drive" checked> See, create and delete only the Drive files it uses</label>
<button name="go" value="yes">Continue</button><button name="go" value="no" formnovalidate>Cancel</button></form>`);
    }
    const form = new URLSearchParams(await request.text());
    const back = new URL(redirect);
    back.searchParams.set('state', q.get('state')!);
    if (form.get('go') !== 'yes') {
      back.searchParams.set('error', 'access_denied');
    } else {
      const scopes = asked.filter((s) => form.get('drive') || !s.startsWith(DRIVE));
      const code = this.secret('code');
      this.codes.set(code, {
        user: this.user(form.get('email') ?? '').email, scopes, client, expires: this.o.now() + 600_000, redirect, challenge: q.get('code_challenge')!, nonce: q.get('nonce') ?? '',
      });
      back.searchParams.set('code', code);
      back.searchParams.set('scope', scopes.join(' '));
    }
    return new Response(null, { status: 302, headers: { Location: back.href } });
  }

  private async token(form: URLSearchParams): Promise<Response> {
    const refuse = (error: string, status = 400) => new Stop(json({ error, error_description: 'Refused by the pretend Google' }, status));
    const client = form.get('client_id');
    const known = client === this.o.webClient.id ? this.o.webClient : client === this.o.desktopClient.id ? this.o.desktopClient : null;
    if (!known || (known.secret && form.get('client_secret') !== known.secret)) throw refuse('invalid_client', 401);
    const now = this.o.now();
    if (form.get('grant_type') === 'refresh_token') {
      const grant = this.refresh.get(form.get('refresh_token') ?? '');
      if (!grant || grant.client !== client || grant.expires < now) throw refuse('invalid_grant');
      return json({ ...this.accessFor(grant), id_token: await this.idToken(grant) });
    }
    if (form.get('grant_type') !== 'authorization_code') throw refuse('unsupported_grant_type');
    const code = this.codes.get(form.get('code') ?? '');
    this.codes.delete(form.get('code') ?? '');
    const challenge = base64url(new Uint8Array(await sha256(new TextEncoder().encode(form.get('code_verifier') ?? ''))));
    if (!code || code.client !== client || code.expires < now || code.redirect !== form.get('redirect_uri') || code.challenge !== challenge) throw refuse('invalid_grant');
    const grant: Grant = { user: code.user, scopes: code.scopes, client: code.client, expires: now + (this.testing ? 7 * DAY : 180 * DAY) };
    const refresh = this.secret('rt');
    this.refresh.set(refresh, grant);
    return json({ ...this.accessFor(grant), refresh_token: refresh, id_token: await this.idToken(grant, code.nonce) });
  }

  /** Signed for real, with a key that is made up each time, so that whoever checks it can be tested. */
  private signing: Promise<CryptoKeyPair> | undefined;
  private signer(): Promise<CryptoKeyPair> {
    return (this.signing ??= crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'],
    ) as Promise<CryptoKeyPair>);
  }

  /** Public, so that tests can make one for anybody. */
  async idToken(grant: { user: string; client: string }, nonce?: string, more: object = {}): Promise<string> {
    const user = this.user(grant.user);
    const now = Math.floor(this.o.now() / 1000);
    const claims = {
      iss: 'https://accounts.google.com', aud: grant.client, sub: user.id, email: user.email, email_verified: true,
      name: user.email.split('@')[0]!.replace(/^./, (c) => c.toUpperCase()), ...(nonce ? { nonce } : {}), iat: now, exp: now + 3600, ...more,
    };
    const part = (o: object) => base64url(new TextEncoder().encode(JSON.stringify(o)));
    const said = `${part({ alg: 'RS256', typ: 'JWT', kid: 'fake-key' })}.${part(claims)}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', (await this.signer()).privateKey, new TextEncoder().encode(said));
    return `${said}.${base64url(new Uint8Array(signature))}`;
  }

  private async certs(): Promise<Response> {
    const { n, e } = (await crypto.subtle.exportKey('jwk', (await this.signer()).publicKey)) as JsonWebKey;
    return new Response(JSON.stringify({ keys: [{ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'fake-key', n, e }] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' } });
  }

  private accessFor(grant: Grant) {
    const token = this.secret('at');
    this.access.set(token, { ...grant, expires: this.o.now() + 3600_000 });
    return { access_token: token, expires_in: 3599, scope: grant.scopes.join(' '), token_type: 'Bearer' };
  }

  /** Google ends the whole permission, on every device, whichever token is given. */
  private revoke(token: string): Response {
    const grant = this.refresh.get(token) ?? this.access.get(token);
    if (!grant) return json({ error: 'invalid_token' }, 400);
    this.revokeAll(grant.user);
    return json({});
  }
}

function splitParts(bytes: Uint8Array, edge: string): { meta: Meta; contents: Uint8Array } {
  const text = new TextDecoder('latin1').decode(bytes);
  const first = text.indexOf('\r\n\r\n') + 4;
  const second = text.indexOf(`\r\n--${edge}\r\n`, first);
  const start = text.indexOf('\r\n\r\n', second) + 4;
  const end = text.lastIndexOf(`\r\n--${edge}--`);
  return { meta: JSON.parse(new TextDecoder().decode(bytes.slice(first, second))) as Meta, contents: bytes.slice(start, end) };
}

/** A repeatable random number generator, so that a failing test can be run again exactly. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
