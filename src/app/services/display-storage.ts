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

function validViews(views: unknown): views is Record<string, string> {
  return (
    views !== null &&
    typeof views === 'object' &&
    !Array.isArray(views) &&
    Object.values(views).every((v) => typeof v === 'string')
  );
}

/** Only recognized values enter local storage, the grid, or a replacement PUT. */
export function validPreferences(raw: UserPreferences): UserPreferences {
  const prefs: UserPreferences = {};
  const {
    deckLayout,
    forumLayout,
    forumSort,
    collectionLayout,
    collectionGroup,
    collectionZoom,
    collectionSwapMode,
  } = raw;
  if (deckLayout === 'list' || deckLayout === 'visual') prefs.deckLayout = deckLayout;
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
  if (validViews(raw.insightViews)) prefs.insightViews = raw.insightViews;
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
