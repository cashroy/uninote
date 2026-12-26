# ics

Owner: milestone 6. `POST /api/ics` with `{ "link": "..." }` fetches a Moodle calendar, because browsers may not.

This is a security boundary: it fetches an address that somebody typed, and the address holds a secret.

- Our own pages only (`sameSiteOnly`), 10 requests a minute from one address.
- `guard.ts`: https on the usual port, a real domain name, and Moodle's own export path. No IP addresses or private names.
- The name is looked up first, and refused if any answer is not on the public internet. Redirects (three at most) go
  through the same checks.
- 10 seconds and 2 MB at most, and only an answer that is a calendar in both its type and its first line.
- **The link is never logged, stored or put in an error.** Do not turn on request tracing or `observability` in
  `wrangler.jsonc` without leaving outgoing addresses out: they contain the secret.

Known limit: the name is looked up once by us and again by the fetch, and could change in between. Workers cannot fix
the address for a fetch. They run on Cloudflare's network, not inside a private one, and only calendars come back.

The tests use a pretend `fetch`. Before a release, also try it under `npm run dev:worker`: the real runtime refuses options
that Node accepts, such as `redirect: 'error'`.
