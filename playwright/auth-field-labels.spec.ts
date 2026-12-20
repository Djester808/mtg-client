import { expect, test, type Locator, type Page } from '@playwright/test';
import { ROUTES } from './routes';
import { noUnansweredApi, openRoute } from './support/open-route';

// Every field label on /login and /register is one role (MtgEngine#519). The register
// form's Confirm password label was a bare `<label>` in the body face, sentence case, with
// the form's 20 px gap above it, while Username, Email and Password wore the display face,
// 11 px, uppercase, tracked and sat 6 px over their field. The role is read from the page,
// never typed here: all labels must agree with each other, the colour with --text-secondary,
// and every label must sit one 8 px step above its own field with a shared left edge.
// A field's error and hint sit under the field in the same group, on the same left edge.

test.beforeEach(async ({}, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one phone and one mouse width',
  );
});

const route = (id: string) => ROUTES.find((r) => r.id === id)!;

interface Type {
  family: string;
  size: string;
  weight: string;
  transform: string;
  tracking: string;
  lineHeight: string;
  color: string;
}

const typeOf = (el: Locator): Promise<Type> =>
  el.evaluate((n) => {
    const s = getComputedStyle(n);
    return {
      family: s.fontFamily,
      size: s.fontSize,
      weight: s.fontWeight,
      transform: s.textTransform,
      tracking: s.letterSpacing,
      lineHeight: s.lineHeight,
      color: s.color,
    };
  });

const colourOf = (page: Page, token: string): Promise<string> =>
  page.evaluate((t) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${t})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

/** The label's box, its field's box, measured on screen. */
const boxes = (label: Locator, field: Locator) =>
  Promise.all([label.boundingBox(), field.boundingBox()]).then(([l, f]) => {
    expect(l, 'label is on screen').not.toBeNull();
    expect(f, 'field is on screen').not.toBeNull();
    return { label: l!, field: f! };
  });

async function expectOneLabelRole(page: Page, scope: string) {
  const labels = page.locator(`${scope} form label[for]`);
  const count = await labels.count();
  expect(count, 'the form has field labels').toBeGreaterThanOrEqual(2);
  const first = await typeOf(labels.first());
  for (let i = 0; i < count; i++) {
    const label = labels.nth(i);
    const name = (await label.innerText()).split('\n')[0];
    expect(await typeOf(label), `${name} wears the same label type`).toEqual(first);
    const id = await label.getAttribute('for');
    const { label: l, field: f } = await boxes(label, page.locator(`#${id}`));
    expect(f.y - (l.y + l.height), `${name}: label to field gap`).toBe(8);
    expect(l.x, `${name}: label and field share a left edge`).toBe(f.x);
  }
  expect(first.color, 'label colour is --text-secondary').toBe(
    await colourOf(page, '--text-secondary'),
  );
  expect(first.transform, 'sentence case, as the controls label').toBe('none');
  expect(parseFloat(first.size), 'label is at the 12 px type floor').toBeGreaterThanOrEqual(12);
}

test('login: every field label is one role, one 8 px above its field', async ({
  page,
  context,
}) => {
  const api = await openRoute(page, context, route('login'));
  await expectOneLabelRole(page, 'app-login');
  noUnansweredApi(api);
});

test('register: every field label is one role, one 8 px above its field', async ({
  page,
  context,
}) => {
  const api = await openRoute(page, context, route('register'));
  await expectOneLabelRole(page, 'app-register');
  noUnansweredApi(api);
});

test('register: the mismatch error sits under Confirm password on its left edge', async ({
  page,
  context,
}) => {
  const api = await openRoute(page, context, route('register'));
  await page.locator('#password').fill('correct-horse');
  await page.locator('#confirmPassword').fill('battery-staple');
  await page.locator('#confirmPassword').blur();

  const error = page.locator('app-register #confirmPassword ~ .field-error');
  await expect(error).toHaveText('Passwords must match.');
  // A screen reader hears the error when it appears, not only when the field is revisited.
  await expect(page.getByRole('alert')).toHaveText('Passwords must match.');
  const { label: e, field: f } = await boxes(error, page.locator('#confirmPassword'));
  expect(e.y - (f.y + f.height), 'error sits one 8 px step under its field').toBe(8);
  expect(e.x, 'error shares the field left edge').toBe(f.x);
  const style = await typeOf(error);
  expect(style.color, 'error reads in the danger text token').toBe(
    await colourOf(page, '--danger-text'),
  );
  expect(parseFloat(style.size), 'error is at least 12 px').toBeGreaterThanOrEqual(12);
  await expect(page.locator('#confirmPassword')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#confirmPassword')).toHaveAttribute(
    'aria-describedby',
    await error.getAttribute('id').then((id) => id ?? 'missing'),
  );
  noUnansweredApi(api);
});

test('register: at 200% text a label rule moves to the next line whole, never splits', async ({
  page,
  context,
}) => {
  const api = await openRoute(page, context, route('register'));
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '2'));
  const hints = page.locator('app-register .field-label-hint');
  await expect(hints).toHaveCount(2);
  const pieces = await hints
    .filter({ hasText: '(8–128 characters)' })
    .evaluate((n) => n.getClientRects().length);
  expect(pieces, '(8–128 characters) is one box').toBe(1);
  noUnansweredApi(api);
});

test('register: the strength hint sits under Password, and gaps between fields match', async ({
  page,
  context,
}) => {
  const api = await openRoute(page, context, route('register'));
  const form = page.locator('app-register form');
  const groups = form.locator('.field-group');
  await expect(groups).toHaveCount(4);
  const tops: { y: number; height: number }[] = [];
  for (let i = 0; i < 4; i++) tops.push((await groups.nth(i).boundingBox())!);
  const gaps = tops.slice(1).map((b, i) => b.y - (tops[i].y + tops[i].height));
  expect(new Set(gaps).size, `gaps between field groups ${gaps}`).toBe(1);
  expect(gaps[0] % 4, 'group gap is on the 4 px scale').toBe(0);
  const hint = page.locator('app-register #password ~ .field-hint');
  await expect(hint).toContainText('Password strength');
  const { label: h, field: f } = await boxes(hint, page.locator('#password'));
  expect(h.y - (f.y + f.height)).toBe(8);
  expect(h.x).toBe(f.x);
  noUnansweredApi(api);
});
