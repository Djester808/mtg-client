import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';

// MtgEngine#577. The life counter's one-of-N controls showed the chosen option only through a
// class, so a screen reader heard a row of unlabelled buttons with no choice. Each is asked
// here the way assistive technology asks: by role, with its state in the accessibility tree.

async function openSetup(page: Page, context: Parameters<typeof openRoute>[1]) {
  return openRoute(page, context, { id: 'lc', path: '/tools/life-counter', ready: '.setup' });
}

const focusedRadio = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    return `${el.getAttribute('role')}:${el.textContent!.trim()}`;
  });

test('the player count and starting life are radio groups that name the chosen chip', async ({
  page,
  context,
}) => {
  const api = await openSetup(page, context);

  const players = page.getByRole('radiogroup', { name: 'Players' });
  await expect(players.getByRole('radio')).toHaveCount(7);
  await expect(players.getByRole('radio', { checked: true })).toHaveText('4');
  await players.getByRole('radio', { name: '2', exact: true }).click();
  await expect(players.getByRole('radio', { checked: true })).toHaveText('2');
  await expect(players.getByRole('radio', { checked: true })).toHaveCount(1);

  const life = page.getByRole('radiogroup', { name: 'Starting life' });
  await expect(life.getByRole('radio', { checked: true })).toHaveText('40');
  await life.getByRole('radio', { name: '20', exact: true }).click();
  await expect(life.getByRole('radio', { checked: true })).toHaveText('20');
  await expect(life.getByRole('radio', { checked: true })).toHaveCount(1);
  noUnansweredApi(api);
});

test('Tab enters each chip group once, and the arrows move and choose within it', async ({
  page,
  context,
}) => {
  await openSetup(page, context);
  const players = page.getByRole('radiogroup', { name: 'Players' });
  const life = page.getByRole('radiogroup', { name: 'Starting life' });

  // One stop per group: the chosen chip, then the next group's chosen chip, then Start.
  await page.getByRole('link', { name: '← Tools' }).focus();
  await page.keyboard.press('Tab');
  expect(await focusedRadio(page)).toBe('radio:4');
  await page.keyboard.press('Tab');
  expect(await focusedRadio(page)).toBe('radio:40');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Start' })).toBeFocused();

  await players.getByRole('radio', { checked: true }).focus();
  await page.keyboard.press('ArrowRight');
  expect(await focusedRadio(page)).toBe('radio:5');
  await expect(players.getByRole('radio', { checked: true })).toHaveText('5');
  await page.keyboard.press('ArrowDown');
  await expect(players.getByRole('radio', { checked: true })).toHaveText('6');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(players.getByRole('radio', { checked: true })).toHaveText('4');
  // The row wraps: left of the first chip is the last.
  await page.keyboard.press('Home');
  await expect(players.getByRole('radio', { checked: true })).toHaveText('2');
  await page.keyboard.press('ArrowLeft');
  await expect(players.getByRole('radio', { checked: true })).toHaveText('8');

  await life.getByRole('radio', { checked: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(life.getByRole('radio', { checked: true })).toHaveText('30');
  await expect(life.getByRole('radio', { checked: true })).toHaveCount(1);
});

test('Face across is a switch that reports whether it is on', async ({ page, context }) => {
  await openSetup(page, context);
  await page.getByRole('button', { name: 'Start' }).click();

  const faceAcross = page.getByRole('switch', { name: 'Face across' });
  await expect(faceAcross).toBeChecked();
  await faceAcross.click();
  await expect(faceAcross).not.toBeChecked();
  await faceAcross.focus();
  await page.keyboard.press('Space');
  await expect(faceAcross).toBeChecked();
});

test('the partner pair is a named radio group, and One and Two move with the arrows', async ({
  page,
  context,
}) => {
  await openSetup(page, context);
  await page.getByRole('button', { name: 'Start' }).click();
  await page
    .getByRole('button', { name: /^Options for / })
    .first()
    .click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await settle(page);
  await sheet.getByRole('tab', { name: /commander/i }).click();

  const pair = sheet.getByRole('radiogroup', { name: 'This player has partners' });
  await expect(pair.getByRole('radio', { checked: true })).toHaveText('One');
  await pair.getByRole('radio', { name: 'Two' }).click();
  await expect(pair.getByRole('radio', { checked: true })).toHaveText('Two');
  await expect(pair.getByRole('radio', { checked: true })).toHaveCount(1);

  await page.keyboard.press('ArrowLeft');
  await expect(pair.getByRole('radio', { checked: true })).toHaveText('One');
  expect(await focusedRadio(page)).toBe('radio:One');
  await page.keyboard.press('ArrowRight');
  await expect(pair.getByRole('radio', { checked: true })).toHaveText('Two');
});
