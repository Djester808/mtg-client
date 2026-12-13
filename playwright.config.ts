import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';

// Visual regression suite (MtgEngine#98). Every /api call is answered from
// playwright/fixtures, so the dev server's proxy target never matters and no account is
// touched. See CLAUDE.md § "Visual snapshots".

const port = Number(process.env['PW_PORT'] ?? 4280);
const baseURL = `http://localhost:${port}`;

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
 * text-200 is the exception, because there the DPR *is* the setting (see below).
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
  // 200% text the way a phone user gets it in this app: browser zoom. Every font size here
  // is px (scaled only by the app's own --text-scale, which stops at 160%), so a larger
  // default root font size would change nothing. Chrome's 200% zoom halves the CSS
  // viewport and doubles the device pixel ratio, which is exactly this.
  ['text-200', { ...phone, viewport: { width: 188, height: 334 }, deviceScaleFactor: 2 }],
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
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 60_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      maxDiffPixels: 0,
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
    reuseExistingServer: !process.env['CI'],
    timeout: 300_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
