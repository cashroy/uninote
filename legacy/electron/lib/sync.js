const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const store = require("./store");
const library = require("./library");

// Account = the user's GitHub account (via a personal access token). The whole
// library — library.json plus every file under the library folder — is synced to
// a private repo using the Git Data API, so a back-up is a single commit no matter
// how many files there are, and unchanged files are never re-uploaded (Git is
// content-addressed, so we reuse blob SHAs that already exist remotely).
//
// Deliberately NOT synced: settings.json (holds this device's encrypted API keys
// and the GitHub token itself) and the re-derivable text/ extraction cache.

const API = "https://api.github.com";
const REPO = "uninote-library"; // private repo the library lives in
const BRANCH = "main";
const DB_FILE = "library.json"; // at the repo root
const LIB_PREFIX = "library/"; // the file tree under repo/library/
const MAX_FILE = 90 * 1024 * 1024; // stay under GitHub's ~100MB blob limit
const SKIP = new Set([".DS_Store", "Thumbs.db"]);

function requireToken() {
  const t = store.getGithubToken();
  if (!t) throw new Error("Connect your GitHub account first.");
  return t;
}

async function ghFetch(pathname, opts, token) {
  const res = await fetch(API + pathname, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...((opts && opts.headers) || {}),
    },
  });
  if (!res.ok) {
    let msg = await res.text();
    try { msg = JSON.parse(msg).message || msg; } catch {}
    throw new Error(`GitHub ${res.status}: ${String(msg).slice(0, 200)}`);
  }
  return res.json();
}

// Retry a network operation a few times, but only on transient failures — a bad
// token or a missing object should fail fast, not be hammered.
async function withRetry(fn, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); }
    catch (e) {
      lastErr = e;
      const transient = /terminated|checksum mismatch|ECONNRESET|ETIMEDOUT|EPIPE|network|fetch failed|socket hang up|other side closed/i;
      if (!transient.test(e && e.message)) throw e;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

// Stream a git blob's raw bytes straight to disk. Asking for the raw media type
// (instead of the default base64-JSON envelope) means big files aren't inflated
// ~33% and parsed into a single JS string — which is what triggers undici's
// "terminated" on large restores. We write to a .part file, verify it hashes to
// the sha we asked for, then atomically rename, so a truncated download can never
// clobber good local data.
async function downloadBlob(owner, sha, dest, token) {
  const res = await fetch(`${API}/repos/${owner}/${REPO}/git/blobs/${sha}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github.raw",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!res.ok || !res.body) {
    let msg = res.ok ? "empty response body" : await res.text().catch(() => res.statusText);
    try { msg = JSON.parse(msg).message || msg; } catch {}
    throw new Error(`GitHub ${res.status}: ${String(msg).slice(0, 200)}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  if (gitBlobSha(fs.readFileSync(tmp)) !== sha) {
    try { fs.unlinkSync(tmp); } catch {}
    throw new Error("checksum mismatch"); // transient → retried by withRetry
  }
  fs.renameSync(tmp, dest);
}

// git's blob object id: sha1("blob <len>\0<bytes>"). Matches what GitHub stores,
// so we can compare a local file against the remote tree without uploading it.
function gitBlobSha(buf) {
  return crypto.createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
}

function commitMessage() {
  let host = "a device";
  try { host = os.hostname() || host; } catch {}
  return `UniNote sync from ${host} · ${new Date().toISOString()}`;
}

async function currentUser(token) {
  const u = await ghFetch("/user", {}, token);
  return u.login;
}

async function ensureRepo(token, owner) {
  try {
    await ghFetch(`/repos/${owner}/${REPO}`, {}, token);
    return;
  } catch (e) {
    if (!/GitHub 404/.test(e.message)) throw e;
  }
  await ghFetch("/user/repos", {
    method: "POST",
    body: JSON.stringify({
      name: REPO,
      private: true,
      auto_init: false,
      description: "UniNote library sync — managed by the UniNote app.",
    }),
  }, token);
}

async function remoteHead(token, owner) {
  try {
    const ref = await ghFetch(`/repos/${owner}/${REPO}/git/ref/heads/${BRANCH}`, {}, token);
    return ref.object.sha;
  } catch (e) {
    // 404 = the repo or ref doesn't exist; 409 = the repo exists but has no
    // commits yet ("Git Repository is empty"). Both mean there's no head yet —
    // i.e. this is the first back-up — so start a fresh history.
    if (/GitHub 40[49]/.test(e.message)) return null;
    throw e;
  }
}

// Map a remote repo path back to an absolute local path, refusing anything that
// would escape the library folder (path-traversal guard).
function repoToLocal(repoPath) {
  if (repoPath === DB_FILE) return library.dbPath();
  if (repoPath.startsWith(LIB_PREFIX)) {
    const root = path.resolve(library.libRoot());
    const local = path.resolve(path.join(root, repoPath.slice(LIB_PREFIX.length)));
    if (local !== root && !local.startsWith(root + path.sep)) return null;
    return local;
  }
  return null;
}

// Every local file that belongs to the account: library.json + the library tree.
function walkLocal() {
  const files = [];
  const skipped = [];
  const db = library.dbPath();
  if (fs.existsSync(db)) files.push({ repoPath: DB_FILE, absPath: db });

  const root = library.libRoot();
  const walk = (dir, rel) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (SKIP.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name; // posix separators for the repo
      if (e.isDirectory()) walk(abs, r);
      else if (e.isFile()) {
        let size = 0;
        try { size = fs.statSync(abs).size; } catch { continue; }
        if (size > MAX_FILE) { skipped.push(`${LIB_PREFIX}${r}`); continue; }
        files.push({ repoPath: `${LIB_PREFIX}${r}`, absPath: abs });
      }
    }
  };
  walk(root, "");
  return { files, skipped };
}

async function connect(token) {
  const login = await currentUser(token); // throws on an invalid token
  store.setGithubToken(token);
  try {
    await ensureRepo(token, login);
  } catch (e) {
    return {
      ok: false,
      login,
      error: `Signed in as ${login}, but couldn't reach the sync repo — the token needs "repo" scope. (${e.message})`,
    };
  }
  return { ok: true, login, repo: `${login}/${REPO}` };
}

function disconnect() {
  store.setGithubToken(null);
  store.saveSettings({ syncRepo: null, syncOwner: "", lastSyncCommit: null, lastSyncAt: null });
  return { ok: true };
}

async function status() {
  const token = store.getGithubToken();
  if (!token) return { connected: false };
  try {
    const login = await currentUser(token);
    const head = await remoteHead(token, login).catch(() => null);
    const s = store.getSettings();
    return {
      connected: true,
      login,
      repo: `${login}/${REPO}`,
      hasRemote: !!head,
      lastSyncAt: s.lastSyncAt || null,
      remoteAhead: !!(head && s.lastSyncCommit && head !== s.lastSyncCommit),
    };
  } catch (e) {
    return { connected: false, error: e.message || String(e) };
  }
}

// Back up this device's library to the account. Refuses to overwrite an account
// copy that has moved on since our last sync (another device backed up) unless
// force is set — so Restore-first is the default and clobbering is a choice.
//
// mode "mirror" (default, manual back-ups): the account ends up matching this
//   device exactly, so files deleted locally are removed from the account too.
// mode "additive" (auto-backups): new/changed files are pushed, but files that
//   exist in the account and not locally are LEFT ALONE — auto-sync must never
//   silently delete. Those are reported as `pendingDeletions` so the UI can ask.
async function push({ force = false, mode = "mirror" } = {}) {
  const additive = mode === "additive";
  const token = requireToken();
  const owner = await currentUser(token);
  await ensureRepo(token, owner);
  const head = await remoteHead(token, owner);

  const s = store.getSettings();
  if (!force && head && s.lastSyncCommit && head !== s.lastSyncCommit) {
    return {
      ok: false,
      conflict: true,
      note: "This account has newer changes backed up from another device. Restore first, or force the back-up to overwrite the account copy.",
    };
  }

  // Build path -> blob-sha from the current remote tree so unchanged files are
  // reused instead of re-uploaded.
  const baseTree = {};
  let baseTreeSha = null;
  if (head) {
    const commit = await ghFetch(`/repos/${owner}/${REPO}/git/commits/${head}`, {}, token);
    baseTreeSha = commit.tree.sha;
    const tree = await ghFetch(`/repos/${owner}/${REPO}/git/trees/${baseTreeSha}?recursive=1`, {}, token);
    if (tree.truncated) return { ok: false, error: "The account library has too many files to back up in one request." };
    for (const e of tree.tree) if (e.type === "blob") baseTree[e.path] = e.sha;
  }

  const { files, skipped } = walkLocal();
  if (!files.length) return { ok: false, error: "Nothing to back up yet." };

  const localSet = new Set(files.map((f) => f.repoPath));
  const deletions = Object.keys(baseTree).filter((p) => !localSet.has(p));
  // "A file is missing locally" only means "the user deleted it" when this device
  // is actually in step with the account. On a device that's behind (or has never
  // synced), missing-locally just means not-yet-restored — don't report those as
  // pending deletions or we'd nag about files the user never touched.
  const authoritative = !!head && !!s.lastSyncCommit && head === s.lastSyncCommit;

  // Upload new/changed blobs. In additive mode the base_tree carries unchanged
  // files forward, so we only send the ones that differ; in mirror mode the tree
  // is rebuilt from scratch, so every current file must be listed.
  let uploaded = 0;
  const entries = [];
  for (const f of files) {
    const buf = fs.readFileSync(f.absPath);
    const sha = gitBlobSha(buf);
    const changed = baseTree[f.repoPath] !== sha;
    if (additive && !changed) continue; // base_tree already has this exact blob
    let useSha = sha;
    if (changed) {
      const blob = await withRetry(() => ghFetch(`/repos/${owner}/${REPO}/git/blobs`, {
        method: "POST",
        body: JSON.stringify({ content: buf.toString("base64"), encoding: "base64" }),
      }, token));
      useSha = blob.sha;
      uploaded++;
    }
    entries.push({ path: f.repoPath, mode: "100644", type: "blob", sha: useSha });
  }

  // Additive with nothing changed: the tree would equal what's already there and
  // deletions aren't applied, so there's nothing to commit.
  if (additive && !entries.length) {
    return { ok: true, unchanged: true, files: files.length, pendingDeletions: authoritative ? deletions : [], at: s.lastSyncAt };
  }

  const newTree = await ghFetch(`/repos/${owner}/${REPO}/git/trees`, {
    method: "POST",
    // additive overlays onto the remote tree; mirror is a fresh tree of exactly
    // the local files (so anything missing locally disappears from the account).
    body: JSON.stringify(additive ? { base_tree: baseTreeSha, tree: entries } : { tree: entries }),
  }, token);

  // If the result is identical to HEAD's tree, skip the commit so periodic
  // auto-backups don't pile up empty commits.
  if (head && newTree.sha === baseTreeSha) {
    return { ok: true, unchanged: true, files: files.length, pendingDeletions: additive && authoritative ? deletions : [], at: s.lastSyncAt };
  }

  const commit = await ghFetch(`/repos/${owner}/${REPO}/git/commits`, {
    method: "POST",
    body: JSON.stringify({ message: commitMessage(), tree: newTree.sha, parents: head ? [head] : [] }),
  }, token);

  if (head) {
    await ghFetch(`/repos/${owner}/${REPO}/git/refs/heads/${BRANCH}`, {
      method: "PATCH",
      body: JSON.stringify({ sha: commit.sha, force: !!force }),
    }, token);
  } else {
    await ghFetch(`/repos/${owner}/${REPO}/git/refs`, {
      method: "POST",
      body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha: commit.sha }),
    }, token);
  }

  const at = new Date().toISOString();
  store.saveSettings({ syncRepo: `${owner}/${REPO}`, syncOwner: owner, lastSyncCommit: commit.sha, lastSyncAt: at });
  return {
    ok: true, commit: commit.sha, uploaded, files: files.length, skipped, at,
    removed: additive ? 0 : deletions.length,
    pendingDeletions: additive && authoritative ? deletions : [],
  };
}

// Replace this device's library with the account copy.
async function pull() {
  const token = requireToken();
  const owner = await currentUser(token);
  const head = await remoteHead(token, owner);
  if (!head) return { ok: false, error: "This account has no back-up yet — back up from another device first." };

  const commit = await ghFetch(`/repos/${owner}/${REPO}/git/commits/${head}`, {}, token);
  const tree = await ghFetch(`/repos/${owner}/${REPO}/git/trees/${commit.tree.sha}?recursive=1`, {}, token);
  if (tree.truncated) return { ok: false, error: "The account library is too large to restore in one request." };

  const remote = new Map();
  for (const e of tree.tree) if (e.type === "blob") remote.set(e.path, e.sha);

  let downloaded = 0;
  for (const [repoPath, sha] of remote) {
    const local = repoToLocal(repoPath);
    if (!local) continue; // unknown/unsafe path — skip
    if (fs.existsSync(local) && gitBlobSha(fs.readFileSync(local)) === sha) continue; // already current
    await withRetry(() => downloadBlob(owner, sha, local, token));
    downloaded++;
  }

  // Mirror deletions: drop local library files the account no longer has.
  let deleted = 0;
  const { files } = walkLocal();
  for (const f of files) {
    if (!remote.has(f.repoPath)) {
      try { fs.unlinkSync(f.absPath); deleted++; } catch {}
    }
  }

  const at = new Date().toISOString();
  store.saveSettings({ syncRepo: `${owner}/${REPO}`, syncOwner: owner, lastSyncCommit: head, lastSyncAt: at });
  return { ok: true, files: remote.size, downloaded, deleted, at };
}

module.exports = { connect, disconnect, status, push, pull, gitBlobSha, walkLocal };
