const fs = require("fs");
const path = require("path");
const library = require("./library");
const store = require("./store");
const sync = require("./sync");

// Automatic, additive back-ups. When the user turns auto-sync on we watch the
// library for changes and push them to the account on a timer and once more when
// the app quits. Back-ups are ADDITIVE (mode: "additive") — new and changed files
// go up, but files removed locally are never silently deleted from the account.
// Those show up as `pendingDeletions`, and the UI asks before a mirror back-up
// actually removes them. Restore stays manual.

const INTERVAL_MS = 5 * 60 * 1000; // periodic catch-up while the app is running
const STARTUP_MS = 8 * 1000; // first back-up shortly after enabling/launch
const QUIT_TIMEOUT_MS = 15 * 1000; // never hang the quit on a slow network

let timer = null;
let watchers = [];
let dirty = false; // something changed locally since the last successful push
let inFlight = null; // the current push promise, if any
let notify = () => {}; // (payload) => renderer event

function enabled() {
  const s = store.getSettings();
  return !!s.autoSync && !!store.getGithubToken();
}

function markDirty() { dirty = true; }

function stopWatchers() {
  for (const w of watchers) { try { w.close(); } catch {} }
  watchers = [];
}

function watchPaths() {
  stopWatchers();
  // The whole synced tree lives under the library folder…
  try {
    watchers.push(fs.watch(library.libRoot(), { recursive: true }, markDirty));
  } catch {}
  // …and library.json (timetable, deadlines, notes text, etc.) sits beside it.
  // Watch its directory and filter by name — editors replace-on-save, which a
  // direct file watch can miss.
  try {
    const db = library.dbPath();
    watchers.push(fs.watch(path.dirname(db), (_evt, name) => {
      if (name === path.basename(db)) markDirty();
    }));
  } catch {}
}

async function doFlush(reason) {
  if (!enabled()) return;
  if (reason === "interval" && !watchers.length) dirty = true; // no watcher: poll
  if (!dirty && reason !== "quit") return;
  if (!dirty && reason === "quit") return;

  const wasDirty = dirty;
  dirty = false; // clear up front; re-set on failure so we retry
  try {
    const st = await sync.status();
    if (!st.connected) { dirty = wasDirty; return; }
    if (st.hasRemote && !st.lastSyncAt) {
      // The account already has a copy but this device has never synced. Auto-
      // pushing now would merge (and could overwrite library.json) before the
      // user restores — make them Restore or back up once by hand first.
      dirty = wasDirty;
      notify({ kind: "needs-restore", at: Date.now() });
      return;
    }
    if (st.remoteAhead) {
      // Another device is ahead — pushing now would need a force. Leave it to the
      // user to Restore first; keep the dirty flag so we try again afterwards.
      dirty = wasDirty;
      notify({ kind: "remote-ahead", at: Date.now() });
      return;
    }
    const res = await sync.push({ mode: "additive" });
    if (res.ok) {
      notify({
        kind: "ok",
        at: res.at || new Date().toISOString(),
        unchanged: !!res.unchanged,
        uploaded: res.uploaded || 0,
        pendingDeletions: res.pendingDeletions || [],
      });
    } else if (res.conflict) {
      dirty = wasDirty;
      notify({ kind: "conflict", at: Date.now() });
    } else {
      dirty = wasDirty;
      notify({ kind: "err", error: res.error || "Back-up failed.", at: Date.now() });
    }
  } catch (e) {
    dirty = true;
    notify({ kind: "err", error: (e && e.message) || String(e), at: Date.now() });
  }
}

// Coalesce concurrent triggers (timer + quit + startup) onto one push at a time.
function flush(reason) {
  if (inFlight) return inFlight;
  inFlight = doFlush(reason).finally(() => { inFlight = null; });
  return inFlight;
}

function start(send) {
  notify = (payload) => { try { send("sync:auto", payload); } catch {} };
  stop();
  if (!enabled()) return;
  watchPaths();
  dirty = true; // catch up on anything changed while auto-sync was off
  setTimeout(() => flush("startup"), STARTUP_MS);
  timer = setInterval(() => flush("interval"), INTERVAL_MS);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  stopWatchers();
}

// True when auto-sync is on and there are un-pushed local changes — lets the quit
// handler decide whether it needs to wait for a final back-up at all.
function hasPending() {
  return enabled() && (dirty || !!inFlight);
}

// A final back-up on quit, bounded so a slow network can't wedge the shutdown.
function flushOnQuit() {
  return Promise.race([
    flush("quit"),
    new Promise((r) => setTimeout(r, QUIT_TIMEOUT_MS)),
  ]);
}

module.exports = { start, stop, flush, hasPending, flushOnQuit, markDirty };
