import { net } from 'electron';
import { Readable } from 'node:stream';
import type { Get } from './calendar';

/** Uses the computer's own proxy settings, which many campuses need, and sends no cookies. */
export const get: Get = (address, signal) =>
  new Promise((resolve, reject) => {
    const request = net.request({ url: address, redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    const stop = () => {
      request.abort();
      reject(new Error('Stopped'));
    };
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    request.setHeader('Accept', 'text/calendar');
    request.on('redirect', (status, _method, location) => {
      resolve({ status, type: '', location, body: Readable.from([]) });
      request.abort();
    });
    request.on('response', (response) => {
      const type = response.headers['content-type'];
      resolve({ status: response.statusCode, type: String(Array.isArray(type) ? type[0] : (type ?? '')), location: null, body: response as unknown as AsyncIterable<Uint8Array> });
    });
    request.on('error', () => reject(new Error('Could not be reached')));
    request.end();
  });
