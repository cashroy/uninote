import type { AiInput, AiTask } from '@uninote/ai/server';
import { fakeReply } from '@uninote/ai/fake';

/** Stands in for Workers AI on this computer. It reads the task back out of the prompt. */
export async function run(_model: string, body: Record<string, unknown>): Promise<unknown> {
  const [, user] = body.messages as [unknown, { content: string | { type: string; text?: string }[] }];
  const text = typeof user.content === 'string' ? user.content : (user.content.find((p) => p.type === 'text')?.text ?? '');
  const passages = [...text.matchAll(/<<(\w+) S\d+[^\n]*>>\n([\s\S]*?)\n<<\1 end of S\d+>>/g)].map((m) => ({ itemId: '', page: null, text: m[2]! }));
  const task: AiTask = TASKS.find(([, words]) => text.includes(words))?.[0] ?? 'summary';
  const request = /(?:The student's question|The student added): ([^\n]*)/.exec(text)?.[1] ?? '';
  const count = Number(/Make (\d+) flashcards|Write (\d+) practice/.exec(text)?.slice(1).find(Boolean)) || undefined;
  await new Promise((resolve) => setTimeout(resolve, request.includes('slowly') ? 5000 : 150));
  const reply = fakeReply(task, { request, passages, ...(count ? { count } : {}) } satisfies AiInput);
  return { choices: [{ message: { content: reply }, finish_reason: 'stop' }], usage: { prompt_tokens: Math.ceil(text.length / 4), completion_tokens: Math.ceil(reply.length / 4) } };
}
const TASKS: [AiTask, string][] = [
  ['answer', "Answer the student's question"], ['cards', 'flashcards from the sources'], ['quiz', 'practice questions from the sources'],
  ['mark', 'S3 is what the student wrote'], ['read-outline', 'the outline of a course'], ['read-handwriting', 'The picture is a page'],
];
