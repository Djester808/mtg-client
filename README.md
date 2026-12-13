# Compleat — Browser Client

Angular client for the Compleat API: card catalog, collections, decks, community, accounts, rules reference, and the life counter.

The playable game, lobby, game state, game settings and SignalR transport were removed on 2026-10-28. Gameplay starts from an empty implementation.

The original logo, sigil, wordmark and purple intro remain. Internal workspace names stay mtg-client and MtgEngine for compatibility.

## Development

Run npm install, then npm start. The client serves http://localhost:4200 and proxies /api to https://localhost:7001. Start the API for features requiring server data.

CardApiService and models/card.models.ts contain catalog contracts shared by the retained features. NgRx stores cover accounts, collections, decks and forum.

Run npm run verify for formatting, lint, static UI checks, browser unit tests, coverage and the production build. See CLAUDE.md for UI verification requirements.
