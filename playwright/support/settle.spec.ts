import { expect, settle, test } from './kit';

// `settle`'s two cases beyond capture-kit.spec.ts's slow and endless ones (MtgEngine#618): a
// transition that is cancelled and replaced by its reversal, and a wait scoped to one element.

test('settle waits out the reversal that replaces a cancelled transition', async ({ page }) => {
  await page.setContent('<div id="fade" style="height: 10px; transition: opacity 600ms"></div>');
  await page.evaluate(() => {
    const fade = document.getElementById('fade')!;
    getComputedStyle(fade).opacity;
    fade.style.opacity = '0';
    // Mid-way the state flips back: the fade-out is cancelled and its reversal starts.
    setTimeout(() => (fade.style.opacity = '1'), 150);
  });
  await settle(page);
  expect(
    await page.evaluate(() => ({
      running: document.getAnimations().length,
      opacity: getComputedStyle(document.getElementById('fade')!).opacity,
    })),
  ).toEqual({ running: 0, opacity: '1' });
});

test('settle on a locator waits for its subtree and not for the rest of the page', async ({
  page,
}) => {
  // Inside, a transition on a descendant's ::after, the way the filter panel draws its colour
  // discs (collection-panel.spec.ts settles the panel before it reads them).
  await page.setContent(`
    <style>
      #inside::after { content: ''; display: block; height: 10px; opacity: 0; transition: opacity 800ms; }
      #inside.on::after { opacity: 1; }
    </style>
    <section id="root"><p><i id="inside"></i></p></section>
    <div id="outside" style="height: 10px"></div>`);
  await page.evaluate(() => {
    const inside = document.getElementById('inside')!;
    getComputedStyle(inside, '::after').opacity;
    inside.classList.add('on');
    document.getElementById('outside')!.animate({ opacity: [0, 1] }, 4000);
  });
  await settle(page.locator('#root'));
  expect(
    await page.evaluate(() =>
      document.getAnimations().map((a) => (a.effect as KeyframeEffect).target!.id),
    ),
  ).toEqual(['outside']);
});
