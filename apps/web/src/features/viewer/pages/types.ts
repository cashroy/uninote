import type { Rect } from '@uninote/ink';

/** The pages of a document as pictures, for writing on, small previews and cards. Close it when done. */
export interface DocumentPages {
  readonly unit: 'page' | 'slide';
  /** Size of each page as it is shown, in points. The first is page 1. */
  readonly sizes: readonly { width: number; height: number }[];
  /**
   * Part of a page (counted from 1) as a picture, `scale` pixels to a point. Null when `signal` stopped it.
   * While `hold` says true it waits, so that nothing gets in the way of a pencil.
   */
  picture(page: number, area: Rect, scale: number, o?: { signal?: AbortSignal; hold?: () => boolean }): Promise<HTMLCanvasElement | null>;
  close(): void;
}

/** Asks for a password. `wrong` when the last one was. Null gives up. */
export type AskPassword = (wrong: boolean) => Promise<string | null>;
export class LockedDocument extends Error {}
