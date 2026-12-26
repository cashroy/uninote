export interface Live {
  origin: string | null;
  sharesId: string | null;
  googleClientId: string | null;
  googleDesktopClientId: string | null;
  ai: boolean | null;
}
export function readJsonc(text: string): Record<string, unknown>;
export function liveConfig(base: Record<string, unknown>, live: Live, open: boolean): Record<string, unknown> & { vars: Record<string, string> };
export function missingValues(live: Partial<Live>): string[];
export function wrongInConfig(config: Record<string, unknown>): string[];
export function wrongInFiles(dir: string, version: string): string[];
export const SECRETS: string[];
export function missingSecrets(names: string[]): string[];
