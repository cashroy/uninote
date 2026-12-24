import { Hono } from 'hono';
import type { App } from '../env';

/** Owner: milestone 5, the built-in AI allowance. Served under /api/ai. */
export const ai = new Hono<App>();
