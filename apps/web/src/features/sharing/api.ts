import type { DesktopShareAction } from '@uninote/core';
import type { Shared, ShareProblem } from '@uninote/core/share';

/** `offline` and `unreachable` are for when there was no answer at all. */
export type Problem = ShareProblem | 'offline' | 'unreachable';
export type Answer<T> = ({ ok: true } & T) | { ok: false; problem: Problem; resetsAt?: number };

/** Nothing here logs what is sent or what comes back: a code opens a copy, and a key ends one. */
async function ask<T>(action: DesktopShareAction, body: object): Promise<Answer<T>> {
  if (!navigator.onLine) return { ok: false, problem: 'offline' };
  let status = 0;
  let answer: unknown;
  try {
    const desktop = window.uninote?.share;
    if (desktop) {
      const reply = await desktop(action, JSON.stringify(body));
      status = reply.status;
      answer = status ? JSON.parse(reply.body) : null;
    } else {
      const response = await fetch(`/api/share/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-UniNote': '1' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000), referrerPolicy: 'no-referrer',
      });
      status = response.status;
      answer = await response.json();
    }
  } catch {
    return { ok: false, problem: navigator.onLine ? 'unreachable' : 'offline' };
  }
  if (status === 200) return { ok: true, ...(answer as T) };
  const { error, resetsAt } = (answer ?? {}) as { error?: ShareProblem; resetsAt?: number };
  return { ok: false, problem: status ? (error ?? 'failed') : navigator.onLine ? 'unreachable' : 'offline', ...(resetsAt ? { resetsAt } : {}) };
}

export const createLink = (copy: Shared) => ask<{ code: string; key: string; expiresAt: number }>('create', { copy });
/** `copy` has not been checked yet. Give it to `cleanCopy`. */
export const openLink = (code: string) => ask<{ copy: unknown; expiresAt: number }>('open', { code });
export const endLink = (key: string) => ask<{ ended: true }>('end', { key });

/** The code comes after the #, which browsers never send, so that it is in no server's log. */
export const linkFor = (code: string) => `${window.uninote ? 'https://uninote.cashroy.uk' : location.origin}/app/shared#${code}`;

/** Takes the code out of a link, or a code on its own. */
export function codeIn(text: string): string | null {
  return /(?:^|#)([\w-]{22})$/.exec(text.trim())?.[1] ?? null;
}

const clock = (at: number) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(at);
export function problemWords(problem: Problem, resetsAt = 0): string {
  switch (problem) {
    case 'offline': return 'You are offline. Connect to the internet and try again.';
    case 'signed_out': return 'Sign in first. Only people who are signed in can make links.';
    case 'person_limit': return `You have made all the links you can today. You can make more after ${clock(resetsAt)}.`;
    case 'everyone_limit': return `UniNote is free and has a limit on new links each day, for everyone together. Today's are used up. Try again after ${clock(resetsAt)}.`;
    case 'too_many': return 'That was a lot in a short time. Wait a minute and try again.';
    case 'too_large': return 'This is too large to share. The limit is 1 MB of text, which is about 500 pages. Split it into smaller parts.';
    case 'not_valid': return 'There is something in this that cannot be shared.';
    case 'not_set_up': return 'Sharing is not switched on yet. Everything else in UniNote works without it.';
    case 'not_found': return 'This link has ended, or part of it is missing. Ask whoever sent it for a new one.';
    default: return 'UniNote could not be reached. Try again in a moment.';
  }
}
