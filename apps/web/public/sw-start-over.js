// Runs at the start of the offline worker, before the code that Workbox writes. While the first copy is being saved, one
// download that never ends would hold everything up for good: the browser puts each new try in a queue behind it. So the
// page can ask to give up on what is open. The browser then forgets this try, and the next one goes on from what was saved.
// See src/app/offlineCopy.ts.
(() => {
  const stop = new AbortController();
  const plain = self.fetch.bind(self);
  let saving = true;
  self.fetch = (request, options) => plain(request, saving ? { ...options, signal: stop.signal } : options);
  self.addEventListener('activate', () => (saving = false));
  self.addEventListener('message', (event) => {
    if (event.data === 'start-over' && saving) stop.abort();
  });
})();
