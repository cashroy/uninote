import type { DesktopReply } from '@uninote/core';
import { MAX_SHARE_BYTES } from '@uninote/core/share';
import { net } from 'electron';
import { askSite, read, reply, send, siteAddress } from './ai';
import type { registerGoogle } from './google';
import { answer, type Page } from './ipc';

/** Links to shared copies. Only making one says who is asking. Nothing here may be logged: codes and keys open and end copies. */
export function registerShare(page: Page, google: ReturnType<typeof registerGoogle>) {
  answer(page, 'share', async (action, body): Promise<DesktopReply> => {
    if (typeof body !== 'string' || (action !== 'create' && action !== 'open' && action !== 'end')) return reply(400, { error: 'not_valid' });
    if (body.length > MAX_SHARE_BYTES + 1000) return reply(413, { error: 'too_large' });
    const signal = AbortSignal.timeout(60_000);
    try {
      if (action === 'create') return await askSite(google, 'share/create', body, signal);
      return await send(`${siteAddress()}/api/share/${action}`, { method: 'POST', headers: { 'X-UniNote': '1', 'Content-Type': 'application/json' }, body, signal }).then(read);
    } catch {
      return reply(net.isOnline() ? 503 : 0, { error: 'failed' });
    }
  });
}
