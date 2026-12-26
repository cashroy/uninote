// wrangler.jsonc is for this computer only. Wrangler runs this before it builds, and stops here when somebody runs
// `wrangler deploy` by hand: that would put the draft of the website online, and make a new, empty store for shared links.
if (process.env.WRANGLER_COMMAND !== 'dev') {
  console.error('\nwrangler.jsonc is for this computer only. To publish, use `npm run live`. See plan/LAUNCH.md.\n');
  process.exit(1);
}
