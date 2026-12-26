export function namesFor(version: string): { windows: string[]; mac: string[] };
export function missingForRelease(version: string, env: Record<string, string | undefined>): string[];
export function wrongInRelease(folder: string, version: string, kinds: ('windows' | 'mac')[]): string[];
