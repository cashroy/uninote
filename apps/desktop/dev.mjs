// Starts the web dev server, then Electron pointed at it. Close the window to stop both.
import electron from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Resolved, because a trailing backslash breaks argument quoting on Windows.
const here = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
const server = await createServer({ root: fileURLToPath(new URL('../web/', import.meta.url)), server: { strictPort: false } });
await server.listen();
const child = spawn(electron, [here], { stdio: 'inherit', env: { ...process.env, UNINOTE_DEV_URL: server.resolvedUrls.local[0] } });
child.on('close', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
