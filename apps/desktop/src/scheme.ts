/**
 * The address the desktop app is served from. Never change it: the student's library belongs to this
 * origin, and a new one would open an empty library.
 */
export const SCHEME = 'app';
export const HOST = 'uninote';
export const ORIGIN = `${SCHEME}://${HOST}`;
export const START = `${ORIGIN}/app/`;
