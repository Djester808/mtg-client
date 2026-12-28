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

// Match the stable key only. Remove an entry as soon as its issue is fixed.
export const KNOWN: Known[] = [
  // #806 Select adds a phone scrollbar.
  ...known(
    806,
    'binder',
    'scrollbar',
    [/^scrollbar button\.collection-select "Select" open div\.detail-shell$/],
    '375',
  ),
  // #1002 With Filters open on the home screen the idle line lies past the search shell.
  ...known(
    1002,
    'home',
    'cut',
    ['open p.idle-text "Search across thousands of Mag" cut by div.search-shell'],
    '375',
  ),
];
