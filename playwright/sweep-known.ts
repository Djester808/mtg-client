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
  // #800 Card modal community link, arrow, legality crosses and set separator.
  ...known(800, 'Card modal', 'faint', [
    'text a.community-open "Explore this card"',
    'text span "↗"',
    'icon i.bi.bi-x-lg ""',
    'text span.modal-set-sep.ng-star-inserted "·"',
  ]),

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
      /^small button\.text-chip\.is-narrow\.ng-star-inserted "([0-6]|7\+)"$/,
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

  // #806 Select adds a phone scrollbar.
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
