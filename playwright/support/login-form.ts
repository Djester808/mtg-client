import { expect, type Page } from '@playwright/test';
import { fixtureToken } from './session';

/** Fills the sign-in form and answers it. The password is not one: no server reads it. */
export async function submitLogin(page: Page, username: string): Promise<void> {
  const password = 'fixture-password';
  await page.route('**/api/auth/login', (r) => {
    expect(r.request().postDataJSON()).toEqual({ username, password, rememberMe: true });
    return r.fulfill({ json: { token: fixtureToken(username), username } });
  });
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('app-login button[type=submit]').click();
}
