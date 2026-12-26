export interface GoogleAccount {
  /** Google's fixed id for the person. An email address can change; this does not. */
  id: string;
  email: string;
  name: string;
}

export type DesktopSignInResult =
  | { ok: true; account: GoogleAccount }
  /** `drive`: they left the Drive boxes unticked. `not-configured`: this build has no Google client. */
  | { ok: false; reason: 'cancelled' | 'timeout' | 'drive' | 'offline' | 'not-configured' | 'failed' };

export type DesktopTokenResult =
  | { ok: true; token: string; expiresAt: number; account: GoogleAccount }
  | { ok: false; reason: 'signed-out' | 'offline' | 'failed' };

export interface DesktopGoogle {
  signIn(): Promise<DesktopSignInResult>;
  /** Stop waiting for the browser. */
  cancel(): Promise<void>;
  token(): Promise<DesktopTokenResult>;
  /** Google then ends access on all of the person's devices. */
  signOut(): Promise<{ revoked: boolean }>;
  /** Sign out here only, for backing out of a sign-in that was never finished. */
  forget(): Promise<unknown>;
}

/** A file that the main process lets the page read, by a made-up name. The page never sees a full path. */
export interface DesktopFile {
  ref: string;
  name: string;
  size: number;
  /** Epoch milliseconds. */
  modifiedAt: number;
}

/** `status` 0 means that it could not be reached. */
export interface DesktopReply {
  status: number;
  /** JSON, as text. */
  body: string;
}

/** Everything the page may ask for with AI. The addresses, headers and keys belong to the main process. */
export type DesktopAiAction = 'free-status' | 'free-generate' | 'gemini-generate' | 'claude-generate';
export type DesktopKeyOwner = 'gemini' | 'claude';

/**
 * `library` is the name of the open library's database. A key belongs to the library it was added in, so that two people
 * who share a computer never use each other's.
 */
export interface DesktopAi {
  /** `id` is made up by the page, so that it can stop the request. `body` is JSON. */
  send(library: string, id: string, action: DesktopAiAction, body: string): Promise<DesktopReply>;
  stop(id: string): Promise<void>;
  /** Tries the key with its owner first, and keeps it only when that works. */
  saveKey(library: string, owner: DesktopKeyOwner, key: string): Promise<DesktopReply>;
  /** `session`: this computer has nowhere safe to keep it, so it is forgotten when the app closes. */
  hasKey(library: string, owner: DesktopKeyOwner): Promise<'kept' | 'session' | null>;
  removeKey(library: string, owner: DesktopKeyOwner): Promise<void>;
}

/** What Claude is asked. Which models there are is decided by the main process too. */
export interface DesktopClaudeAsk {
  model: string;
  system: string;
  user: string;
  maxOutput: number;
  jsonSchema?: Record<string, unknown>;
  images?: { type: string; data: string }[];
}
/** `stop` is Claude's own word for why it stopped writing. */
export interface DesktopClaudeAnswer {
  text: string;
  stop: string | null;
}

/** What the page may ask of shared links. The address and the sign-in belong to the main process. */
export type DesktopShareAction = 'create' | 'open' | 'end';

export type DesktopCalendarResult = { ok: true; text: string } | { ok: false; problem: string };

/** A version 1 library, as found. `library` is its library.json, which nobody has checked yet. */
export interface DesktopV1Library {
  /** The folder's name, for showing. */
  folder: string;
  library: unknown;
  /** Only the two settings that version 2 has a use for. Keys and sign-ins never leave the main process. */
  settings: { theme?: string; dateFormat?: string };
  /** Every file under the folder, by its place in it with forward slashes, such as `library/2026/A/x.pdf`. */
  files: Record<string, DesktopFile>;
  /** Places that could not be read, such as folders without permission. */
  unreadable: string[];
}
export type DesktopV1Result = { ok: true; found: DesktopV1Library } | { ok: false; reason: 'none' | 'cancelled' | 'damaged' | 'unreadable' };

export interface DesktopV1 {
  /** Looks where version 1 keeps its library. Never writes to it. */
  look(): Promise<DesktopV1Result>;
  /** Asks the student for a folder, for a library restored from a backup. */
  pick(): Promise<DesktopV1Result>;
}

export type DesktopUpdate =
  | { state: 'idle' | 'checking' | 'current' | 'off' }
  | { state: 'downloading' | 'ready'; version: string }
  /** This copy cannot update itself, so the student gets the new one from the website. */
  | { state: 'by-hand'; version: string }
  | { state: 'failed' };

export interface DesktopUpdates {
  now(): Promise<DesktopUpdate>;
  check(): Promise<DesktopUpdate>;
  /** Only when a version is ready, and only because the student pressed Restart. */
  restart(): Promise<void>;
  /** Opens UniNote's own download page. */
  openDownloads(): Promise<void>;
}

export interface MoodleCourse {
  id: string;
  name: string;
}
export interface MoodleFile {
  id: string;
  name: string;
  /** The heading it is under, such as "Week 3". */
  section: string;
}
export type MoodleProblem = 'bad-address' | 'closed' | 'signed-out' | 'busy' | 'offline' | 'not-moodle' | 'not-a-file' | 'too-large' | 'failed';
export type MoodleResult<T> = { ok: true; value: T } | { ok: false; problem: MoodleProblem };

/** A separate window where the student signs in to Moodle themselves. The page never sees what they type. */
export interface DesktopMoodle {
  open(address: string): Promise<MoodleResult<{ site: string }>>;
  courses(): Promise<MoodleResult<MoodleCourse[]>>;
  files(courseId: string): Promise<MoodleResult<MoodleFile[]>>;
  fetch(fileId: string): Promise<MoodleResult<DesktopFile>>;
  /** Closes the window, signs out here, and forgets everything it held. */
  close(): Promise<void>;
}

export type DesktopCommand = 'new-note' | 'search' | 'today' | 'plan' | 'study' | 'papers' | 'settings' | 'import' | 'moodle' | 'about' | 'updates';
export type DesktopEvent =
  | { type: 'command'; command: DesktopCommand }
  /** Files were opened with UniNote. Ask for them with `files.opened()`. */
  | { type: 'files' }
  | { type: 'update'; update: DesktopUpdate }
  | { type: 'moodle'; state: 'signed-in' | 'closed' };

export interface DesktopFiles {
  /** Files that were opened with the app since the last time this was asked. */
  opened(): Promise<DesktopFile[]>;
  /** Up to 8 MB from `offset`. Null when the file is gone, has changed, or is not allowed. */
  read(ref: string, offset: number): Promise<Uint8Array | null>;
}

/** What the desktop app adds to the page, as `window.uninote`. Absent in a browser. */
export interface DesktopBridge {
  /** Google sign-in through the system browser. The refresh token never reaches the page. */
  readonly google: DesktopGoogle;
  readonly ai: DesktopAi;
  readonly files: DesktopFiles;
  readonly v1: DesktopV1;
  readonly updates: DesktopUpdates;
  readonly moodle: DesktopMoodle;
  readonly platform: 'win32' | 'darwin' | 'linux';
  readonly version: string;
  /** Colours the Windows window buttons to match the app. */
  setTitleBar(colours: { background: string; symbols: string }): void;
  /** Says what must not be cut short, so that closing or updating asks first. */
  setBusy(what: 'recording' | 'importing' | null): void;
  /** Fetches a Moodle calendar link, which browsers may not. */
  calendar(link: string): Promise<DesktopCalendarResult>;
  /** Makes, opens or ends a link to a shared copy. `body` is JSON. */
  share(action: DesktopShareAction, body: string): Promise<DesktopReply>;
  /** Returns a function that stops listening. */
  on(listener: (event: DesktopEvent) => void): () => void;
}

declare global {
  interface Window {
    readonly uninote?: DesktopBridge;
  }
}
