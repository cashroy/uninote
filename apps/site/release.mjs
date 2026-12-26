// Finds the newest published UniNote 2 release and saves its download links:  npm run release -w @uninote/site
// Version 1 is never offered. With no version 2 release, release.json holds null and the site says so.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REPO = 'cashroy/uninote';

/** From GitHub's list of releases to what the site needs, or null. */
export function pickRelease(releases) {
  const parts = (r) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(r.tag_name)?.slice(1).map(Number);
  const found = releases
    .filter((r) => !r.draft && !r.prerelease && (parts(r)?.[0] ?? 0) >= 2)
    .sort((a, b) => {
      const [x, y] = [parts(a), parts(b)];
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    })[0];
  if (!found) return null;
  const asset = (test) => {
    const a = found.assets.find((f) => test.test(f.name));
    return a ? { url: a.browser_download_url, mb: Math.round(a.size / 1e6) } : null;
  };
  return {
    version: found.tag_name.replace(/^v/, ''),
    page: found.html_url,
    windows: asset(/setup.*\.exe$/i),
    mac: asset(/\.dmg$/i),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, { headers: { accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const release = pickRelease(await res.json());
  writeFileSync(new URL('./release.json', import.meta.url), `${JSON.stringify(release, null, 2)}\n`);
  console.log(release ? `Version ${release.version}` : 'No version 2 release yet. The site offers the web app only.');
}
