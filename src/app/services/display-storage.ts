import { validViews } from './chart-views';
import type { UserPreferences } from './preferences-api.service';

const GROUP_MODES = [
  'none',
  'price',
  'month',
  'cmc',
  'type',
  'creature-split',
  'name',
  'subtype',
  'color',
  'color-identity',
  'rarity',
  'artist',
  'set',
];

function oneOf<T extends string>(value: unknown, choices: readonly T[]): T | undefined {
  return choices.includes(value as T) ? (value as T) : undefined;
}

/** The deck page's view (MtgEngine#847). Free arrange is kept per deck, not here. */
function validDeckView(raw: UserPreferences): UserPreferences {
  const view: UserPreferences = {
    deckLayout: oneOf(raw.deckLayout, ['list', 'grid', 'stacks', 'visual']),
    deckGroup: oneOf(raw.deckGroup, GROUP_MODES),
    deckSort: oneOf(raw.deckSort, ['cmc', 'name', 'price', 'rarity', 'added']),
    deckSortDir: oneOf(raw.deckSortDir, ['asc', 'desc']),
    deckDisplay: oneOf(raw.deckDisplay, ['full', 'half', 'name', 'text', 'thumbnail']),
    deckZoom:
      typeof raw.deckZoom === 'number' && raw.deckZoom >= 0.5 && raw.deckZoom <= 2
        ? raw.deckZoom
        : undefined,
    deckSwapMode: typeof raw.deckSwapMode === 'boolean' ? raw.deckSwapMode : undefined,
  };
  return Object.fromEntries(Object.entries(view).filter(([, value]) => value !== undefined));
}

/** Only recognized values enter local storage, the grid, or a replacement PUT. */
export function validPreferences(raw: UserPreferences): UserPreferences {
  const prefs: UserPreferences = {};
  const {
    forumLayout,
    forumSort,
    collectionLayout,
    collectionGroup,
    collectionZoom,
    collectionSwapMode,
  } = raw;
  Object.assign(prefs, validDeckView(raw));
  if (forumLayout === 'list' || forumLayout === 'visual' || forumLayout === 'text')
    prefs.forumLayout = forumLayout;
  if (forumSort && GROUP_MODES.includes(forumSort)) prefs.forumSort = forumSort;
  if (collectionLayout === 'list' || collectionLayout === 'visual')
    prefs.collectionLayout = collectionLayout;
  if (collectionGroup && (collectionGroup === 'location' || GROUP_MODES.includes(collectionGroup)))
    prefs.collectionGroup = collectionGroup;
  if (typeof collectionZoom === 'number' && collectionZoom >= 0.5 && collectionZoom <= 2)
    prefs.collectionZoom = collectionZoom;
  if (typeof collectionSwapMode === 'boolean') prefs.collectionSwapMode = collectionSwapMode;
  const views = validViews(raw.insightViews);
  if (views) prefs.insightViews = views;
  return prefs;
}

/**
 * Signed-out visitors keep their choices on the device under a key outside the per-owner
 * namespace, so no account name can collide with it and no account ever reads it.
 */
const key = (owner: string | null) =>
  owner === null ? 'pref.guest.display' : 'pref.display.' + owner;
export function saveDisplay(owner: string | null, prefs: UserPreferences) {
  localStorage.setItem(key(owner), JSON.stringify(prefs));
}

export function loadDisplay(owner: string | null): UserPreferences {
  const saved = localStorage.getItem(key(owner));
  if (saved !== null) {
    try {
      return validPreferences(JSON.parse(saved));
    } catch {
      return {};
    }
  }
  // Legacy keys belong to the first account that signs in, never to a visitor.
  if (owner === null) return {};

  // Old versions shared the same keys on the device. Claim them once, never on every login.
  const take = (name: string) => {
    const value = localStorage.getItem(name);
    localStorage.removeItem(name);
    return value;
  };
  const swap = take('collection-swap-mode');
  const prefs = validPreferences({
    deckLayout: take('pref.deckLayout'),
    forumLayout: take('pref.forumLayout'),
    forumSort: take('pref.forumSort'),
    collectionLayout: take('pref.collectionLayout'),
    collectionGroup: take('pref.collectionGroup'),
    collectionZoom: Number(take('collection-zoom')),
    collectionSwapMode: swap === '1' ? true : swap === '0' ? false : undefined,
  } as UserPreferences);
  saveDisplay(owner, prefs);
  return prefs;
}
