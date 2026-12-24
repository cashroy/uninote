import type { SyncState } from '@uninote/sync';
import type { AccountView } from './service';

export function size(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1e3))} KB`;
  return bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

export function ago(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return 'Just now';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 24 * 60) return format.format(-Math.floor(minutes / 60), 'hour');
  return format.format(-Math.floor(minutes / 1440), 'day');
}

export interface Trouble {
  title: string;
  text: string;
  /** What the button does about it. */
  fix?: 'sign-in' | 'retry' | 'resume' | 'follow';
}

/** What went wrong and what to do next. Every one of these starts from: the notes here are safe. */
export function troubleWith(sync: SyncState): Trouble | null {
  if (sync.status !== 'error') return null;
  switch (sync.problem) {
    case 'sign-in':
      return { title: 'Sign in again to keep syncing', text: 'Google has ended this sign-in. Your notes are safe on this device, and changes will sync once you are back in.', fix: 'sign-in' };
    case 'permission':
      return { title: 'UniNote cannot use your Drive', text: 'Sign in again and leave the Google Drive boxes ticked. UniNote only sees files it made itself.', fix: 'sign-in' };
    case 'account':
      return { title: 'You are signed in as someone else', text: 'These notes belong to a different Google account, so they are not syncing. Nothing was mixed.', fix: 'follow' };
    case 'full':
      return { title: 'Your Google Drive is full', text: 'New changes are saved on this device. Free up space in Drive and they will sync by themselves.', fix: 'retry' };
    case 'busy':
      return { title: 'Google Drive is busy', text: 'Your changes are saved on this device. UniNote will try again in a few minutes.', fix: 'retry' };
    case 'erased':
      return { title: 'Sync is off', text: 'Everything UniNote had in your Drive was deleted. The notes on this device are still here, and stay only here until you turn sync back on.', fix: 'resume' };
    default:
      return { title: 'Sync did not finish', text: 'Your changes are saved on this device. UniNote will try again soon.', fix: 'retry' };
  }
}

export const SIGN_IN_PROBLEMS: Record<NonNullable<AccountView['problem']>, string> = {
  cancelled: 'Sign-in was cancelled. Nothing changed.',
  drive: 'UniNote needs the Google Drive boxes ticked, because that is where your notes sync. Try again and leave them ticked.',
  failed: 'Google could not finish signing you in. Try again.',
  expired: 'That sign-in took too long or came from another window. Try again.',
  timeout: 'Nothing came back from the browser. Try again.',
  offline: 'You are offline. Connect to the internet and try again.',
  'not-configured': 'Sign-in is not set up in this version of UniNote yet. Everything else works without it.',
};
