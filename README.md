# Compleat — Browser Client

Angular client for the Compleat API: card catalog, collections, decks, community, accounts, rules reference, and the life counter.

The playable game, lobby, game state, game settings and SignalR transport were removed on 2026-10-28. Gameplay starts from an empty implementation.

The original logo, sigil, wordmark and purple intro remain. Internal workspace names stay mtg-client and MtgEngine for compatibility.

## Development

Run npm install, then npm start. The client serves http://localhost:4200 and proxies /api to https://localhost:7001. Start the API for features requiring server data.

CardApiService and models/card.models.ts contain catalog contracts shared by the retained features. NgRx stores cover accounts, collections, decks and forum.

Run npm run verify for formatting, lint, static UI checks, browser unit tests, coverage and the production build. See CLAUDE.md for UI verification requirements.

## Security headers

The content security policy lives in one place: the `Content-Security-Policy` meta tag in
`src/index.html`. It ships in every build, so the dev server, a static host and a packaged
app all enforce it.

| Directive                               | Value                                                                   | Why                                                                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src`                           | `'self'`                                                                | Everything else (fonts, the intro video, workers, the manifest) comes from the app itself.                                                                                       |
| `script-src`                            | `'self'`                                                                | No inline script and no `eval`. This is the guard against an injected `onerror=` or `<script>` in user text.                                                                     |
| `style-src`                             | `'self' 'unsafe-inline'`                                                | Angular writes component styles as `<style>` elements and templates carry `style` attributes. A nonce needs a server that rewrites the page per request; a static host has none. |
| `img-src`                               | `'self' data: blob: https://cards.scryfall.io https://svgs.scryfall.io` | Card images and set symbols. `data:` is a stored life-counter backdrop; `blob:` is an avatar being resized before upload.                                                        |
| `connect-src`                           | `'self'`                                                                | Every call, the AI streams included, goes to `/api` on the same origin.                                                                                                          |
| `object-src`, `base-uri`, `form-action` | `'none'`, `'self'`, `'self'`                                            | No plugins, no `<base>` hijack, no form posting elsewhere.                                                                                                                       |

A meta tag cannot carry `frame-ancestors`, `report-uri` or `Permissions-Policy`. The host that
serves the built app adds them as response headers on every page:

```
Content-Security-Policy: <the policy from src/index.html>; frame-ancestors 'none'; report-uri /api/csp-reports
Permissions-Policy: camera=(self), microphone=(), geolocation=()
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

`camera=(self)` is what lets the card scanner open the camera; nothing else may. The API logs
each report posted to `/api/csp-reports` as a warning. `ng serve` sends the same headers apart
from the policy and the report address (`angular.json`, `serve.options.headers`).

The production build sets `optimization.styles.inlineCritical: false` (`angular.json`). Critical-CSS
inlining loads the global stylesheet with an inline `onload="this.media='all'"` handler, which
`script-src 'self'` blocks: the stylesheet then stays `media="print"` and every page renders unstyled.
`tools/check-csp-build.js` runs after the production build (in `npm run verify` and CI) and fails on
any inline handler, inline `<script>` or `javascript:` URL in the built `index.html`.

**Changing the policy.** Add a source only for something the app really loads, and name the
host, never a wildcard. Before you enforce a change, serve it as
`Content-Security-Policy-Report-Only` with the report address and walk the main routes:
every violation lands in the API log. `playwright/csp.spec.ts` fails on any violation on the
snapshotted routes.
