/** Why a sync stopped. The app turns these into words and decides whether to try again by itself. */
export type SyncProblem =
  /** Google wants the student to sign in again: access was removed, or a test sign-in ran out after 7 days. */
  | 'sign-in'
  /** Signed in, but without permission to use Drive. */
  | 'permission'
  /** Signed in as someone other than the person whose notes these are. */
  | 'account'
  | 'full'
  | 'busy'
  | 'offline'
  /** Someone chose "delete everything from Drive" on another device. */
  | 'erased'
  /** Another device uses a newer version of the app. */
  | 'update'
  | 'other';

export class SyncError extends Error {
  readonly problem: SyncProblem;
  /** Milliseconds Google asked us to wait, if it said. */
  readonly retryAfter: number | undefined;
  constructor(problem: SyncProblem, message: string, retryAfter?: number) {
    super(message);
    this.name = 'SyncError';
    this.problem = problem;
    this.retryAfter = retryAfter;
  }
}

export const problemOf = (error: unknown): SyncProblem => (error instanceof SyncError ? error.problem : 'other');
/** Trying again later, without the student doing anything, may work. */
export const passes = (problem: SyncProblem) => problem === 'offline' || problem === 'busy' || problem === 'other' || problem === 'full';
