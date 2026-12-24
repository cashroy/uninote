// Placeholder: copies src to dist. Milestone 4 replaces this. Keep `npm run build` writing to dist/.
import { cpSync, rmSync } from 'node:fs';
const at = (p) => new URL(p, import.meta.url);
rmSync(at('./dist'), { recursive: true, force: true });
cpSync(at('./src'), at('./dist'), { recursive: true });
