import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Visual regression suite (MtgEngine#98). Every /api call is answered from
// playwright/fixtures, so the dev server's proxy target never matters and no account is
// touched. See CLAUDE.md § "Visual snapshots".

const port = Number(process.env['PW_PORT'] ?? 4280);
const baseURL = `http://localhost:${port}`;

/**
 * Reuse a running server only when you asked for it: PW_PORT is set, this is not CI, and
 * `node tools/pw-serve.js start` left a PID file for that port naming a live process.
 * Anything else starts a fresh `ng serve`, and Playwright then fails if the port is already
 * taken, so a stranger's server on 4280 is never photographed by accident.
 */
function reuseServer(): boolean {
  if (process.env['CI'] || !process.env['PW_PORT']) return false;
  const pidFile = join(__dirname, 'node_modules', '.cache', 'pw-serve', `${port}.pid`);
  if (!existsSync(pidFile)) return false;
  try {
    process.kill(Number(readFileSync(pidFile, 'utf8')), 0);
    return true;
  } catch {
    return false;
  }
}

type Project = NonNullable<PlaywrightTestConfig['projects']>[number];
type ProjectUse = NonNullable<Project['use']>;

const phone: ProjectUse = { isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const desktop: ProjectUse = { isMobile: false, hasTouch: false, deviceScaleFactor: 1 };
const se: ProjectUse = { ...phone, viewport: { width: 375, height: 667 } };

/**
 * One row per project. Device rows change only the screen; preference rows hold the
 * 375 x 667 floor still and change one thing a user can set.
 *
 * DPR is 1 for every device: it never changes CSS layout, and it quadruples PNG size.
 */
const PROJECTS: [string, ProjectUse][] = [
  ['se-375', se],
  ['fold-344', { ...phone, viewport: { width: 344, height: 882 } }],
  ['android-412', { ...phone, viewport: { width: 412, height: 915 } }],
  ['ipad-744', { ...phone, viewport: { width: 744, height: 1133 } }],
  ['phone-landscape', { ...phone, viewport: { width: 667, height: 375 } }],
  ['desktop-1280', { ...desktop, viewport: { width: 1280, height: 800 } }],
  ['desktop-1920', { ...desktop, viewport: { width: 1920, height: 1080 } }],
  ['reduced-motion', { ...se, reducedMotion: 'reduce' }],
  ['forced-colors', { ...se, forcedColors: 'active' }],
  // No "dark" project: nothing in src reads prefers-color-scheme (the app is dark-only),
  // so it would be a byte-identical copy of se-375.
];

export default defineConfig({
  testDir: './playwright',
  snapshotPathTemplate: '{testDir}/snapshots/{platform}/{projectName}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  workers: process.env['CI'] ? 2 : 4,
  // On CI each project runs on its own runner and writes a blob; the `visual` job merges
  // the blobs into one HTML report (.github/workflows/ci.yml).
  reporter: process.env['CI'] ? [['list'], ['blob']] : [['list'], ['html', { open: 'never' }]],
  timeout: 60_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      maxDiffPixels: 0,
      // Per-pixel colour tolerance (pixelmatch YIQ). The default, 0.2, lets a grey shift of
      // ~52/255 per channel through, so a contrast regression would pass. 0 is flaky: Chromium's
      // gradient dithering moves a few pixels by a YIQ delta of up to 4 between runs (needs
      // > 0.011). 0.02 passes that noise and fails any shift past ~5/255.
      threshold: 0.02,
    },
  },
  use: {
    baseURL,
    browserName: 'chromium',
    locale: 'en-US',
    timezoneId: 'America/Chicago',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: PROJECTS.map(([name, use]) => ({ name, use })),
  webServer: {
    command: `npx ng serve --port ${port}`,
    url: baseURL,
    reuseExistingServer: reuseServer(),
    timeout: 300_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
