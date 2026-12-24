import { Hono } from 'hono';
import type { App } from '../env';

/** Owner: milestone 6, the Moodle calendar proxy. Served under /api/ics. */
export const ics = new Hono<App>();
