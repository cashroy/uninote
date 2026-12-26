import { AiError, type EngineId } from '@uninote/ai';

/** `7:00 am`, in the student's own time. */
export const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Whose key it is, and where to look after it. */
export const OWNERS: Record<Exclude<EngineId, 'builtin'>, { company: string; name: string; place: string; address: string }> = {
  gemini: { company: 'Google', name: 'Gemini', place: 'Google AI Studio', address: 'https://aistudio.google.com/apikey' },
  claude: { company: 'Anthropic', name: 'Claude', place: 'the Claude Console', address: 'https://platform.claude.com/settings/keys' },
};

/** What went wrong and what to do about it, in plain words. Null when the student stopped it. */
export function problemWords(error: unknown): string | null {
  if (error instanceof DOMException && error.name === 'AbortError') return null;
  if (!(error instanceof AiError)) {
    console.warn(error);
    return 'Something went wrong. Nothing was lost. Try again.';
  }
  const { company, place } = OWNERS[error.engine === 'claude' ? 'claude' : 'gemini'];
  switch (error.problem) {
    case 'offline': return 'The AI could not be reached. Check your connection and try again.';
    case 'signed-out': return 'You were signed out. Sign in again in Settings, then try again.';
    case 'not-set-up': return 'AI is not set up. See Settings.';
    case 'allowance-used':
      if (!error.resetsAt) return `${company} says your key has reached its limit for now. Try again later, or look at your limits in ${place}.`;
      return error.everyone
        ? `Everyone shares the free AI, and today's is used up. It starts again at ${clock(error.resetsAt)}.`
        : `There is not enough left of your free AI today for this. It starts again at ${clock(error.resetsAt)}. Something shorter may still fit.`;
    case 'busy': return 'The AI is busy. Wait a minute and try again.';
    case 'too-long': return 'That is more than the AI can read at once. Choose fewer pages.';
    case 'refused': return 'The AI would not answer this one. Try asking in a different way.';
    case 'bad-output': return 'The AI gave an answer that could not be used. Try again, or ask for less at once.';
    case 'key': return `${company} did not accept your key. Check it in Settings.`;
    case 'billing': return `${company} says this key has no credit, or needs billing turned on. You can do that in ${place}.`;
    case 'region': return `${company} does not offer this where you are, or needs a paid key there.`;
    default: return 'The AI could not do this. Try again.';
  }
}
