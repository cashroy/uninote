import { defineConfig, devices } from '@playwright/test';

// Several checkouts can test at once when each has its own ports.
const PREVIEW = process.env.UNINOTE_PREVIEW_PORT ?? '4173';
/** For the tests that need the Worker: sync and AI. */
const BUILT = process.env.UNINOTE_SYNC_PORT ?? '5182';
const LIVE = process.env.UNINOTE_SYNC_DEV_PORT ?? '5184';
const DEV = process.env.UNINOTE_DEV_PORT ?? '5173';

/**
 * Smoke tests run against the production build, so build first: `npm run build -w @uninote/web`.
 * The UI kit page only exists in development, so its tests use the dev server.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'line',
  use: { baseURL: `http://localhost:${PREVIEW}`, locale: 'en-NZ', trace: 'retain-on-failure', actionTimeout: 5_000 },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    // Safari's engine, because iPhone is a main target. It is not a real iPhone: check there too.
    // On Windows this engine takes seconds over a click once a few windows are open. So fewer at once, and more time.
    { name: 'iphone', timeout: 60_000, workers: 2, expect: { timeout: 15_000 }, testIgnore: /ipad-sizes\.spec/, use: { actionTimeout: 15_000, ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } },
    // Safari's engine at iPad size, for the tests about writing and iPad layout. It is not a real iPad either.
    { name: 'ipad', timeout: 90_000, workers: 2, expect: { timeout: 15_000 }, testMatch: /(ink|documents|ipad-sizes)\.spec/, use: { actionTimeout: 15_000, ...devices['iPad Pro 11'], viewport: { width: 820, height: 1180 } } },
  ],
  webServer: [
    { command: `npm run preview -w @uninote/web -- --port ${PREVIEW}`, url: `http://localhost:${PREVIEW}/app/`, reuseExistingServer: !process.env.CI },
    { command: `npm run dev -w @uninote/web -- --port ${DEV}`, url: `http://localhost:${DEV}/app/`, reuseExistingServer: !process.env.CI },
    // Sync: the app, the Worker's sign-in and a pretend Google together. The build, then the live source.
    { command: `node packages/sync/dev/serve.mjs --built --port=${BUILT}`, url: `http://localhost:${BUILT}/app/`, reuseExistingServer: !process.env.CI },
    { command: `node packages/sync/dev/serve.mjs --port=${LIVE}`, url: `http://localhost:${LIVE}/app/`, reuseExistingServer: !process.env.CI },
  ],
});
