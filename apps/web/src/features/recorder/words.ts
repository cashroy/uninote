import type { Interruption, RecorderView } from './service';

/** `45 min`, `1 h 20 min`, or `under a minute`. */
export function lengthText(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under a minute';
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}
/** `about 3 minutes`, for how long something will still take. */
export function aboutText(seconds: number): string {
  if (seconds < 50) return 'less than a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 30) / 2;
  return `about ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

const DESKTOP = typeof window !== 'undefined' && !!window.uninote;
export const MIC_WORDS: Record<NonNullable<RecorderView['problem']>, { title: string; text: string }> = {
  refused: {
    title: 'UniNote is not allowed to use the microphone',
    text: DESKTOP
      ? 'Allow it for UniNote in this computer\'s privacy settings, then try again.'
      : 'Allow it in the settings for this site, usually behind the icon beside the address. On an iPhone or iPad, look in Settings, under Apps, Safari, Microphone. Then try again.',
  },
  none: { title: 'No microphone was found', text: 'Plug one in or connect it, then try again.' },
  busy: { title: 'The microphone is in use', text: 'Another app has it, such as a call. Close that app, then try again.' },
  unsupported: { title: 'This browser cannot record', text: 'Update it, or open UniNote in Chrome, Edge or Safari. You can also record with another app and add the audio file to a paper.' },
  failed: { title: 'The microphone could not be started', text: 'Try again. If it keeps happening, restart the browser.' },
  elsewhere: { title: 'Another window is already recording', text: 'UniNote is open in another tab or window on this device, and records there. Stop that one first.' },
};
export const WHY_WORDS: Record<Interruption, string> = {
  taken: 'Something else is using the microphone, such as a call. What you had is saved.',
  ended: 'The microphone was disconnected. What you had is saved.',
  slept: 'This device went to sleep. What you had is saved.',
};
