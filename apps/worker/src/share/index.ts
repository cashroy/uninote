import { Hono } from 'hono';
import type { App } from '../env';

/** Owner: milestone 10, sharing by link. Served under /api/share. */
export const share = new Hono<App>();
