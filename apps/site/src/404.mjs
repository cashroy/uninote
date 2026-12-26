import { dot } from './layout.mjs';

export const notFound = () => ({
  title: 'Page not found | UniNote',
  description: 'There is no page at this address.',
  body: `<div class="lost"><div class="wrap">
<h1>Nothing filed here${dot}</h1>
<p>There is no page at this address. It may have moved, or the link may be missing a letter.</p>
<p class="buttons"><a class="btn red" href="/">Go to the home page</a><a class="btn" href="/app/">Open UniNote</a></p>
</div></div>`,
});
