export const SITE = 'https://uninote.cashroy.uk';
export const UPDATED = '26 December 2026';

export const dot = '<span class="dot">.</span>';

export const wordmark = (path, cls = '') =>
  `<svg class="wordmark ${cls}" viewBox="53 -745 3989 762" aria-hidden="true" focusable="false"><g fill="currentColor">${path}</g><circle class="stop" cx="3945" cy="-90" r="97"/></svg>`;

/** Something only the owner can decide. Shown loudly in a draft; a launch build stops before it gets here. */
export const decide = (value, what) => value ?? `<mark>Owner to decide: ${what}</mark>`;

/**
 * The public address, as a link. The comments stop Cloudflare from swapping it for a script that our content policy
 * blocks ("Email Address Obfuscation", which is on by default): people would read "[email protected]".
 */
export const contact = ({ contact: address }) =>
  address ? `<!--email_off--><a href="mailto:${address}">${address}</a><!--/email_off-->` : decide(null, 'a contact email address');

const LINKS = [['/#download', 'Download'], ['/#iphone', 'iPhone'], ['/#android', 'Android'], ['/#questions', 'Questions']];

export function page({ path, title, description, body, hero = false }, { css, js, policy, wordmark: mark, launch }) {
  const url = SITE + (path ?? '/');
  const index = launch && path;
  return `<!doctype html>
<html lang="en"${hero ? ' class="has-hero"' : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
${index ? `<link rel="canonical" href="${url}">` : '<meta name="robots" content="noindex">'}
<meta name="theme-color" content="#e10600">
<meta property="og:type" content="website">
<meta property="og:site_name" content="UniNote">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The UniNote logo, white on red">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/LTSuperior-ExtraBold.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/LTSuperior-Regular.woff2" as="font" type="font/woff2" crossorigin>
<style>${css}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="nav"><div class="wrap">
<a class="brand" href="/" aria-label="UniNote home">${wordmark(mark)}</a>
<nav aria-label="Main">${LINKS.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}<a class="btn small white" href="/app/">Open</a></nav>
</div></header>
<main id="main">
${body}
</main>
<footer><div class="wrap">
${launch ? '' : '<p class="draft">Draft of the website. Not launched.</p>'}
<nav aria-label="Footer">${LINKS.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}<a href="/privacy/">Privacy</a><a href="/terms/">Terms</a><a href="https://github.com/cashroy/uninote">Source code</a></nav>
<p>Made by <a href="https://cashroy.github.io">cashroy</a>. Type: <a href="/fonts/OFL.txt">LT Superior</a>.</p>
</div></footer>
<script>${js}</script>
</body>
</html>
`;
}
