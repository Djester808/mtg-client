import type { BrowserContext } from '@playwright/test';

/** The account every signed-in fixture belongs to. It exists nowhere but here. */
export const FIXTURE_USER = 'fixture-planeswalker';

const base64url = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * A JWT-shaped token: the client never decodes it, but anything that later starts to
 * will find a sane subject and an expiry far past any test run. It is never sent
 * anywhere, because every /api call is answered by the fixtures.
 */
export function fixtureToken(username: string): string {
  const header = base64url({ alg: 'none', typ: 'JWT' });
  const claims = base64url({ sub: username, unique_name: username, exp: 4102444800 });
  return `${header}.${claims}.fixture`;
}

/** Signs in the way the app restores a session: from storage, before it boots. */
export async function signIn(context: BrowserContext, username: string): Promise<void> {
  await context.addInitScript(
    ([token, name]) => {
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_username', name);
    },
    [fixtureToken(username), username] as const,
  );
}
