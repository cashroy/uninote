import type { Page } from '@playwright/test';
import { DEV, expect, expectAccessible, expectNoSideScroll, isPhone, seedDemo, test } from './helpers';

/** Every main screen of the demo library, and one item of each kind that opens without a file. */
async function screens(page: Page): Promise<string[]> {
  const ids = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => {
      const open = indexedDB.open('uninote');
      open.onsuccess = () => done(open.result);
    });
    const all = (table: string) => new Promise<{ id: string; type?: string; kind?: string }[]>((done) => {
      const found = db.transaction(table).objectStore(table).getAll();
      found.onsuccess = () => done(found.result);
    });
    const [papers, items, tasks] = [await all('papers'), await all('items'), await all('tasks')];
    db.close();
    return { paper: papers[0]!.id, test: tasks.find((t) => t.kind === 'test')!.id, items: ['note', 'link'].map((type) => items.find((i) => i.type === type)?.id).filter(Boolean) };
  });
  const paper = `papers/${ids.paper}`;
  return ['', 'plan', 'study', 'papers/all', 'papers/deleted', 'settings', 'focus', 'ask', 'record', 'shared', paper, `${paper}/files`, `${paper}/study`, `${paper}/grades`, `study/test/${ids.test}`, ...ids.items.map((id) => `items/${id}`)];
}
async function open(page: Page, path: string) {
  await page.goto(`${DEV}/app/${path}`);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  // Its sections arrive one by one, and what is not there yet cannot be checked.
  if (path === 'settings') for (const name of ['Open a link you were sent', 'All licences']) await expect(page.getByRole('button', { name })).toBeVisible();
}

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Layout and names are the same everywhere, and these visit every screen');
  test.setTimeout(90_000);
});

test('text at twice the size still fits, and nothing is cut off', async ({ page }) => {
  await seedDemo(page);
  for (const path of await screens(page)) {
    await open(page, path);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await expectNoSideScroll(page);
    // Names shortened with dots are fine: the whole name is one tap away. Lines that vanish are not.
    const cut = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main *, header *, nav *')].filter((e) => {
      const { overflowY, webkitLineClamp } = getComputedStyle(e);
      return e.checkVisibility() && e.clientHeight > 1 && ['hidden', 'clip'].includes(overflowY) && webkitLineClamp === 'none' && e.scrollHeight > e.clientHeight + 8 && e.innerText?.trim();
    }).map((e) => `${e.className}: ${e.innerText.slice(0, 40)}`));
    await expect.poll(cut, { message: path }).toEqual([]);
  }
});

test('a window 320 wide, as when zoomed in to 400%, needs no scrolling sideways', async ({ page }) => {
  await seedDemo(page);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of await screens(page)) {
    await open(page, path);
    await expectNoSideScroll(page);
  }
});

test('every screen has names and roles for a screen reader, and a title of its own', async ({ page }) => {
  await seedDemo(page);
  const titles = new Map<string, string>();
  for (const path of await screens(page)) {
    await open(page, path);
    await expectAccessible(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    titles.set(path, await page.title());
  }
  for (const [path, title] of titles) expect(title, path).toMatch(/UniNote/);
  expect(titles.get('plan')).not.toBe(titles.get('study'));
  expect(titles.get('plan')).toContain('Plan');
});

test('the keyboard reaches everything, in view and with a visible mark', async ({ page }) => {
  test.skip(isPhone(page), 'A phone has no keyboard');
  await seedDemo(page);
  for (const path of (await screens(page)).slice(0, 13)) {
    await open(page, path);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const now = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        const r = e.getBoundingClientRect();
        const marked = (n: Element | null) => {
          if (!n) return false;
          const s = getComputedStyle(n);
          return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
        };
        // Some boxes draw the mark around what they are in.
        let mark = false;
        for (let n: Element | null = e, up = 0; n && up < 4; n = n.parentElement, up++) mark ||= marked(n) || (up === 0 && getComputedStyle(n, '::after').outlineStyle !== 'none');
        const on = document.elementFromPoint(Math.min(Math.max(r.x + r.width / 2, 1), innerWidth - 2), Math.min(Math.max(r.y + Math.min(r.height / 2, 20), 1), innerHeight - 2));
        const label = e.closest('label');
        return {
          key: `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent?.slice(0, 40) ?? ''} ${Math.round(r.x)},${Math.round(r.y + scrollY)}`,
          mark, inView: r.bottom > 0 && r.top < innerHeight, clear: !!on && (e.contains(on) || on.contains(e) || !!label?.contains(on)),
        };
      });
      if (!now || seen.has(now.key)) break;
      seen.add(now.key);
      expect.soft(now, `${path}: ${now.key}`).toMatchObject({ mark: true, inView: true, clear: true });
    }
    expect(seen.size, path).toBeGreaterThan(1);
  }
});

test('focus goes to the new screen, into a window, and back to where it was', async ({ page }) => {
  await seedDemo(page);
  const inMain = () => page.evaluate(() => !!document.activeElement?.closest('main'));
  await page.getByRole('link', { name: 'Plan', exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await expect.poll(inMain).toBe(true);

  await page.goto(`${DEV}/app/papers/all`);
  const button = page.getByRole('main').getByRole('button', { name: 'New paper' });
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
  // It stays in the window, all the way round.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();

  const menu = page.getByRole('main').getByRole('button', { name: /More|Actions|Options/ }).first();
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('menuitem');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(menu).toBeFocused();
});

test('with reduced motion nothing slides or fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedDemo(page);
  await page.goto(`${DEV}/app/papers/all`);
  await page.getByRole('main').getByRole('button', { name: 'New paper' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const long = await page.evaluate(() => document.getAnimations().map((a) => [Number(a.effect?.getComputedTiming().duration ?? 0), String((a.effect as KeyframeEffect).target?.className), (a.effect as KeyframeEffect).pseudoElement]).filter(([ms]) => Number(ms) > 20));
  expect(long).toEqual([]);
});

test('on a phone, everything to tap is at least 44 high', async ({ page }) => {
  test.skip(!isPhone(page), 'A mouse needs less room');
  await seedDemo(page);
  for (const path of await screens(page)) {
    await open(page, path);
    const small = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, summary, [role=button], [role=tab]')].flatMap((e) => {
      // Links inside a sentence are as high as the sentence.
      if (!e.checkVisibility() || e.matches('.u-skip, [href="#main"]') || e.closest('p') && getComputedStyle(e).display === 'inline' && e.closest('p')!.textContent !== e.textContent) return [];
      const area = e.closest('label') ?? e;
      if (getComputedStyle(area).pointerEvents === 'none' || (e as HTMLButtonElement).disabled) return [];
      e.scrollIntoView({ block: 'center' });
      const r = area.getBoundingClientRect();
      if (r.width < 2) return [];
      // Measured the way a finger finds it: what is there, going up and down from the middle.
      let high = 1;
      for (const way of [-1, 1]) for (let i = 1; i < 30; i++) {
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2 + way * i);
        if (!at || !area.contains(at)) break;
        high++;
      }
      return high < 43 ? [`${high} high: ${e.getAttribute('aria-label') ?? e.textContent?.slice(0, 40)}`] : [];
    }));
    await expect.soft.poll(small, { message: path, timeout: 2000 }).toEqual([]);
  }
});

test('nothing sits under the notch or the home bar, upright or turned', async ({ page, context }) => {
  test.skip(!isPhone(page), 'Computers have neither');
  await seedDemo(page);
  const chrome = await context.newCDPSession(page);
  for (const [size, insets] of [
    [{ width: 390, height: 844 }, { top: 47, bottom: 34, left: 0, right: 0 }],
    [{ width: 844, height: 390 }, { top: 0, bottom: 21, left: 47, right: 47 }],
  ] as const) {
    await page.setViewportSize(size);
    await chrome.send('Emulation.setSafeAreaInsetsOverride', { insets });
    for (const path of await screens(page)) {
      await open(page, path);
      await expectNoSideScroll(page);
      const under = () => page.evaluate((insets) => [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, h1')].flatMap((e) => {
        if (!e.checkVisibility({ checkOpacity: true }) || getComputedStyle(e).pointerEvents === 'none') return [];
        const r = e.getBoundingClientRect();
        if (r.width < 2 || r.bottom < 0 || r.top > innerHeight) return [];
        let fixed = false;
        for (let n: HTMLElement | null = e; n; n = n.parentElement) fixed ||= ['fixed', 'sticky'].includes(getComputedStyle(n).position);
        // What scrolls may pass under the top and bottom, but never the sides. Rows may colour their edge, so a few pixels are fine.
        const bad = r.left < insets.left - 13 || r.right > innerWidth - insets.right + 13 || (fixed && (r.top < insets.top || r.bottom > innerHeight - insets.bottom));
        return bad ? [`${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent?.slice(0, 30)} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`] : [];
      }), insets);
      await expect.soft.poll(under, { message: `${path} ${size.width}`, timeout: 2000 }).toEqual([]);
    }
  }
});
