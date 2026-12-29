import { expect, openRoute, test } from './support/kit';

// MtgEngine#780: a native control has its own browser face unless one is set for it. The global
// rule gives every one the body font, so a control no component styles matches the page.

test('a button, input, select and textarea nobody styles draw the body font', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'one rule, no layout: one project');
  await openRoute(page, context, { id: 'login', path: '/login', ready: 'app-login' });
  const fonts = await page.evaluate(() => {
    const drawn = (tag: string) => {
      const el = document.body.appendChild(document.createElement(tag));
      const family = getComputedStyle(el).fontFamily;
      el.remove();
      return [tag, family];
    };
    return {
      body: getComputedStyle(document.body).fontFamily,
      controls: Object.fromEntries(['button', 'input', 'select', 'textarea'].map(drawn)),
    };
  });
  expect(fonts.controls).toEqual({
    button: fonts.body,
    input: fonts.body,
    select: fonts.body,
    textarea: fonts.body,
  });
});
