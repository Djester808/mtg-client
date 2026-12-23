export type Size = '375' | '1280';
export type Check = 'small' | 'faint' | 'cut' | 'overlap' | 'sideways' | 'scrollbar' | 'samestate';
export interface Known {
  screen: string | string[];
  check: Check;
  match: string | RegExp;
  issue: number;
  sizes?: Size[];
  note?: string;
}

const guests = [
  'home',
  'login',
  'register',
  'settings',
  'kb',
  'forum',
  'commanders',
  'players',
  'tools',
  'life-counter',
  'commander-detail',
  'explore',
  'not-found',
];
const members = [
  'collection',
  'deck',
  'deck-detail',
  'forum-post',
  'account',
  'profile',
  'security',
  'builder',
  'binder',
];
const filters = ['home', 'Add cards'];
const rarity = ['common', 'uncommon', 'rare', 'mythic'].map(
  (name) => 'button.rarity-badge.rarity-' + name + '.ng-star-inserted',
);

// Each element kind must still fail independently, even on shared screens.
// Include the space before the label so a longer class name cannot match.
function known(
  issue: number,
  screen: Known['screen'],
  check: Check,
  matches: Known['match'][],
  size?: Size,
  panel?: string,
): Known[] {
  const screens = typeof screen === 'string' ? [screen] : screen;
  const changing = screens.filter((s) =>
    ['Add cards', 'explore', 'register', 'Insights'].includes(s),
  );
  if (panel) changing.push(panel);
  const note = changing.length
    ? 'An open branch changes ' + changing.join(' and ') + '. This entry may go away with it.'
    : undefined;
  return matches.map((match) => ({
    issue,
    screen,
    check,
    match,
    sizes: size ? [size] : undefined,
    note,
  }));
}

function small(issue: number, screen: Known['screen'], kinds: (string | RegExp)[], size?: Size) {
  return known(
    issue,
    screen,
    'small',
    kinds.map((k) => (typeof k === 'string' ? 'small ' + k + ' "' : k)),
    size,
  );
}

// Match the stable key only. Remove an entry as soon as its issue is fixed.
export const KNOWN: Known[] = [
  // #797 Desktop navigation links and account controls.
  ...small(
    797,
    [...guests, ...members],
    [
      /^small a\.nav-link\.py-1\.5\.\S+\.ng-star-inserted "(Home|Collection|Decks|Community|Tools|Rules|Sign In)"$/,
    ],
    '1280',
  ),
  ...small(
    797,
    [
      'home',
      'kb',
      'forum',
      'commanders',
      'players',
      'explore',
      'tools',
      'life-counter',
      'collection',
      'binder',
      'deck',
      'deck-detail',
      'builder',
    ],
    [
      /^small a\.nav-link\.py-1\.5\.\S+\.ng-star-inserted\.active "(Home|Collection|Decks|Community|Tools|Rules)"$/,
    ],
    '1280',
  ),
  ...small(797, guests, [/^small a\.nav-btn\.px-4\.\S+ "Create Account"$/], '1280'),
  ...small(
    797,
    members,
    [
      'span.ua-initial.ng-star-inserted',
      /^small span\.account-name\.font-display\.\S+ "Fixture Planeswalker"$/,
      /^small span\.account-caret\.text-parchment-faint\.\S+ "▼"$/,
    ],
    '1280',
  ),

  // #798 Inactive community tabs.
  ...known(798, ['forum', 'commanders', 'players', 'explore'], 'faint', ['text a.community-tab "']),
  ...known(
    798,
    ['commanders', 'players', 'explore'],
    'faint',
    ['text span.tab-word-optional "Community"'],
    '1280',
  ),

  // #799 Account navigation, profile hints, security form and settings.
  ...small(
    799,
    ['account', 'security', 'settings'],
    [
      /^small a "(Profile|Security|Settings)"$/,
      /^small a\.is-active "(Profile|Security|Settings)"$/,
    ],
  ),
  ...small(799, 'account', ['p.pe-hint', 'span.pe-note', 'span.pe-private-note']),
  ...small(799, 'security', [
    /^small a "Collection sharing →"$/,
    /^small label "(New username|Current password|New password|New email address|Type fixture-planeswalker to c)"$/,
    /^small button "(Check availability|Change username and sign out|Change password|Change email|Sign out everywhere|Delete my account)"$/,
    /^small span "Decks shown on profile — hide "$/,
  ]),
  ...small(799, 'settings', [
    /^small label "Search settings"$/,
    /^small span "→"$/,
    /^small button\.ng-star-inserted "(Account|Accessibility|Navigation|About)"$/,
  ]),
  ...small(799, 'settings', [/^small button "Reset accessibility"$/], '1280'),
  ...known(799, 'settings', 'faint', [
    'text input.ng-untouched.ng-pristine.ng-valid::placeholder "Text, motion, account…"',
  ]),

  // #800 Card modal community link, arrow, legality crosses and set separator.
  ...known(800, 'Card modal', 'faint', [
    'text a.community-open "Explore this card"',
    'text span "↗"',
    'icon i.bi.bi-x-lg ""',
    'text span.modal-set-sep.ng-star-inserted "·"',
  ]),

  // #801 Collection actions, tile counts and deck badges.
  ...small(801, 'collection', ['button.back-btn', 'button.create-btn']),
  ...small(801, ['collection', 'deck'], ['span.card-count.ng-star-inserted']),
  ...small(801, 'deck', ['span.format-badge.ng-star-inserted']),

  // #802 Deck group labels and header actions.
  ...small(802, 'deck-detail', [
    'span.group-label',
    'span.group-count',
    'button.back-btn',
    'input.deck-tag-input.ng-untouched.ng-pristine.ng-valid::placeholder',
    'button.export-btn',
    'button.publish-btn.ng-star-inserted',
  ]),
  ...small(802, 'deck-detail', ['span.header-label'], '1280'),

  // #785 The format button's own text.
  ...small(785, 'deck-detail', ['button.format-btn.has-format']),

  // #803 The open format menu and grid controls overflow the phone.
  ...known(
    803,
    'deck-detail',
    'cut',
    [
      'div.format-menu.ng-star-inserted',
      'button.format-menu-item',
      'button.format-menu-item.ng-star-inserted',
      'button.format-menu-item.is-active.ng-star-inserted',
    ].map((kind) => 'cut button.format-btn.has-format "PAU: Pauper format" open ' + kind + ' "'),
    '375',
  ),
  ...known(
    803,
    'deck-detail',
    'scrollbar',
    [
      /^scrollbar button\.cgf-menu-btn\.ng-star-inserted "Grid controls and filters" open div\.cgf-clusters\.ng-star-inserted\.is-open\.opens-up$/,
    ],
    '375',
  ),

  // #804 Search, sort and filter labels on Home and Add cards.
  ...small(804, 'home', [
    'span.filter-label',
    'button.sort-btn.is-active',
    'button.sort-btn',
    'button.sort-dir-btn',
    'p.search-hint',
  ]),
  ...small(
    804,
    'Add cards',
    ['span.filter-label', 'span.set-trigger-placeholder.ng-star-inserted'],
    '1280',
  ),
  ...small(804, filters, rarity, '1280'),
  ...known(
    804,
    filters,
    'faint',
    rarity.map((k) => 'text ' + k + ' "'),
    '1280',
  ),
  ...small(804, filters, ['span.fx-toggle-pill'], '375'),
  ...small(
    804,
    filters,
    [
      /^small span\.chip-row-label\.ng-star-inserted "CMC"$/,
      /^small button\.text-chip\.ng-star-inserted "(Creature|Instant|Sorcery|Enchantment|Artifact|Land|Planeswalker|Token|Other)"$/,
      /^small button\.text-chip\.is-narrow\.ng-star-inserted "([0-5]|6\+)"$/,
    ],
    '1280',
  ),
  ...small(804, 'Add cards', [
    /^small span\.chip-row-label\.ng-star-inserted "Sort"$/,
    'button.text-chip.is-active.ng-star-inserted',
    /^small button\.text-chip\.ng-star-inserted "CMC"$/,
    /^small button\.text-chip\.is-narrow\.ng-star-inserted "▲"$/,
  ]),

  // #805 Home set picker extends beyond the search shell.
  ...known(
    805,
    'home',
    'cut',
    ['cut button.set-trigger "All Sets" open div.set-dropdown.ng-star-inserted "'],
    '375',
  ),

  // #806 Expanding filters, Insights or selection adds a phone scrollbar.
  ...known(
    806,
    'Add cards',
    'scrollbar',
    [/^scrollbar button\.fx-toggle\.is-collapsed "FILTERS" open app-card-search-panel\.is-open$/],
    '375',
  ),
  ...known(
    806,
    'binder',
    'scrollbar',
    [/^scrollbar button\.insights-btn "Insights" open div\.detail-shell$/],
    '375',
    'Insights',
  ),
  ...known(
    806,
    'binder',
    'scrollbar',
    [/^scrollbar button\.collection-select "Select" open div\.detail-shell$/],
    '375',
  ),

  // #807 Binder suggestions open without a visible change to the search field.
  ...known(807, 'binder', 'samestate', [
    'samestate input.filter-input "Search this collection by name"',
  ]),

  // #808 Forum post metadata, filters, badges and detail counts.
  ...small(808, 'forum', [
    'p.post-author',
    'a.author-link',
    'span.post-meta-item',
    'span.post-meta-item.post-time',
    'div.post-format-badge.ng-star-inserted',
  ]),
  ...small(808, 'forum', ['span.ff-menu-label'], '375'),
  ...small(
    808,
    'forum',
    [
      'span.ff-label',
      'button.ff-chip.ng-star-inserted',
      'button.ff-sort-btn.is-active.ng-star-inserted',
      'button.ff-sort-btn.ng-star-inserted',
    ],
    '1280',
  ),
  ...known(
    808,
    'forum',
    'faint',
    ['text button.ff-sort-btn.is-active.ng-star-inserted "Newest"'],
    '1280',
  ),
  ...known(808, 'forum', 'faint', ['text div.post-format-badge.ng-star-inserted "']),
  ...small(808, 'forum-post', [
    'span.group-label',
    'span.group-count',
    'span.comment-count',
    'div.header-format.ng-star-inserted',
  ]),

  // #809 Explore links, prompts and clipped missing-art preview.
  ...known(809, 'explore', 'faint', [
    'text a.back-link "← Explore"',
    'text p.eyebrow "Discover your next deck"',
    `text a.ng-star-inserted "Atraxa, Praetors' Voice"`,
    /^faint text input\.ng-untouched\.ng-pristine\.ng-valid::placeholder "(Atraxa, Sol Ring…|Names or oracle IDs, separated)"$/,
  ]),
  ...known(809, 'explore', 'cut', [
    /^cut span\.ng-star-inserted "Atraxa, Praetors' Voice" cut by button\.card-preview\.ng-star-inserted$/,
    'cut input.ng-untouched.ng-pristine.ng-valid "Names or oracle IDs, separated"',
  ]),

  // #810 Deck builder steps and brief hints.
  ...small(810, 'builder', ['li.ab-step.is-active', 'li.ab-step', 'span.ab-note']),

  // #811 Life setup, missing page, rules and tools.
  ...small(811, 'life-counter', [
    'a.back-link',
    'legend.setup-legend',
    'p.setup-note',
    'p.setup-note.setup-privacy',
    'button.primary-btn',
  ]),
  ...small(811, 'not-found', ['a.nf-home']),
  ...small(811, 'kb', [
    /^small button\.back-btn\.bg-transparent\.\S+ "← Back"$/,
    /^small button\.active "Rules"$/,
    /^small button "(Keywords|Glossary)"$/,
    'div.group-label',
    'span.item-count',
  ]),
  ...small(811, 'kb', [/^small span\.kb-effective\.font-display\.\S+ "/], '1280'),
  ...small(811, 'tools', ['span.tool-tag.ng-star-inserted']),

  // #812 Public profile statistics and tab counts.
  ...small(812, 'profile', ['span.up-stat-label', 'span.up-tab-count']),

  // #727 Avatar initials on generated fills.
  ...known(727, 'players', 'faint', ['text span.ua-initial.ng-star-inserted "']),
  ...known(727, members, 'faint', ['text span.ua-initial.ng-star-inserted "F"'], '1280'),

  // #692 Commander charts, deck metadata and list summaries.
  ...small(692, 'commander-detail', [
    'span.chart-sub',
    /^small strong "3\.05"$/,
    'span.bar-value',
    'div.bar-label',
    'span.type-count',
    'span.type-pct',
    'div.history-label',
    'span.similar-shared',
    'span.cd-tag-count',
    'span.cd-deck-author',
    'span.cd-deck-date',
    'span.cd-deck-tag.ng-star-inserted',
    ...[1, 2, 3, 4].map((n) => 'span.cd-bracket-badge.bracket-' + n),
  ]),
  ...small(692, 'commanders', [/^small span "Filters"$/], '375'),
  ...small(692, 'commanders', ['span.clf-result-count']),

  // #694 Commander zoom and deck filter chips.
  ...small(694, 'commander-detail', [
    'span.cd-zoom-label',
    'span.deck-filter-label',
    'button.deck-chip.active',
    'button.deck-chip',
    'button.deck-chip.ng-star-inserted',
    ...[1, 2, 3, 4].map((n) => 'button.deck-chip.bracket-' + n),
  ]),

  // #649 Commander list filter captions and dates.
  ...small(
    649,
    'commanders',
    [
      'span.clf-label',
      'button.clf-date-btn.is-active.ng-star-inserted',
      'button.clf-date-btn.ng-star-inserted',
    ],
    '1280',
  ),
  ...known(
    649,
    'commanders',
    'faint',
    ['text button.clf-date-btn.is-active.ng-star-inserted "All"'],
    '1280',
  ),
];
