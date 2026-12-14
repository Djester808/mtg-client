import { expect, test } from '@playwright/test';
import { ROUTES } from './routes';
import { openRoute } from './support/open-route';

// The policy in src/index.html is enforced, so anything it blocks is a broken image, style
// or call on screen. Each route is loaded once at the phone floor and once on the desktop;
// the policy does not depend on the device, so the other projects would only repeat this.
const PROJECTS = ['se-375', 'desktop-1280'];

for (const route of ROUTES) {
  test(`${route.id} loads without a content security policy violation`, async ({
    page,
    context,
  }, testInfo) => {
    test.skip(!PROJECTS.includes(testInfo.project.name), 'policy is device-independent');
    await context.addInitScript(() => {
      const seen: string[] = [];
      Object.defineProperty(window, '__cspViolations', { value: seen });
      document.addEventListener('securitypolicyviolation', (e) =>
        seen.push(`${e.effectiveDirective} ${e.blockedURI}`),
      );
    });

    await openRoute(page, context, route);

    const violations = await page.evaluate(
      () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
    );
    expect(violations).toEqual([]);
  });
}
