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
  // #829 Selecting a colour, type or rarity chip widens the shared deck panel from 363 to 438 px.
  ...known(
    829,
    'shared deck filters',
    'scrollbar',
    [
      /^scrollbar button\.color-chip\.ng-star-inserted "(Blue|Colorless)" open div\.cgf-clusters\./,
      /^scrollbar button\.text-chip\.ng-star-inserted "(Creature|Land)" open div\.cgf-clusters\./,
      'button.rarity-badge.rarity-common.ng-star-inserted "Common" open div.cgf-clusters.',
    ],
    '1280',
  ),
  // #830 Opening Filters on a phone adds a scrollbar to the shared deck panel.
  ...known(
    830,
    'shared deck filters',
    'scrollbar',
    ['button.fx-toggle.is-collapsed "Filters" open div.cgf-clusters.'],
    '375',
  ),
  // #827 Build mode on a phone: detail-body clips the Sideboard and Maybeboard tabs.
  ...known(
    827,
    'deck filters',
    'cut',
    ['Sideboard', 'Maybeboard'].map(
      (board) =>
        'button.build-toggle "Build" open button.board-tab.ng-star-inserted "' +
        board +
        ' (0)" cut by div.detail-body',
    ),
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

  // #649 Commander list filter captions and dates.
  ...small(
    649,
    'commanders',
    ['button.clf-date-btn.is-active.ng-star-inserted', 'button.clf-date-btn.ng-star-inserted'],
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
