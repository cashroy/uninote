import { Hono } from 'hono';
import type { App } from '../env';

/** Owner: milestone 2, Google sign-in. Served under /api/auth. */
export const auth = new Hono<App>();
