/**
 * The content security policy, used by the web server and the desktop app alike.
 * Adding a host here is a security decision: say why in the pull request.
 */
const POLICY: Record<string, string[]> = {
  'default-src': ["'self'"],
  // wasm is for on-device transcription. Never add 'unsafe-inline' or 'unsafe-eval'.
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
  'worker-src': ["'self'", 'blob:'],
  'style-src': ["'self'"],
  // KaTeX places symbols with style attributes.
  'style-src-attr': ["'unsafe-inline'"],
  'img-src': ["'self'", 'blob:', 'data:'],
  'media-src': ["'self'", 'blob:'],
  'font-src': ["'self'"],
  // Drive sync (milestone 2) and the student's own Gemini key (milestone 5) go straight from the device.
  'connect-src': ["'self'", 'blob:', 'https://www.googleapis.com', 'https://generativelanguage.googleapis.com'],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};

export const CSP = Object.entries(POLICY).map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
};
