export const views = {
  bars: { name: 'Bars', icon: 'bi-bar-chart-fill bar-sideways', deck: 'Horizontal bars' },
  columns: { name: 'Columns', icon: 'bi-bar-chart-fill', deck: 'Vertical bars' },
  line: { name: 'Line', icon: 'bi-graph-up' },
  runningTotal: { name: 'Running total', icon: 'bi-graph-up' },
  donut: { name: 'Donut', icon: 'bi-pie-chart-fill', deck: 'Pie chart' },
  icons: { name: 'Icons', icon: 'bi-grid-3x3-gap-fill' },
  tiles: { name: 'Tiles', icon: 'bi-grid-fill' },
  splitBar: { name: 'Split bar', icon: 'bi-distribute-horizontal' },
  art: { name: 'Art', icon: 'bi-image' },
  gainsAndLosses: { name: 'Gains and losses', icon: 'bi-arrow-down-up' },
  table: { name: 'Table', icon: 'bi-table' },
};
export type View = keyof typeof views;
export const sections = {
  colorBalance: ['Color balance', 'donut', 'splitBar', 'table'],
  priceByGroup: ['Price by group', 'tiles', 'bars', 'table'],
  subtypes: ['Subtypes', 'bars', 'table'],
  deckRarity: ['Rarity', 'splitBar', 'bars', 'donut', 'table'],
  colors: ['Colors', 'donut', 'bars', 'table'],
  manaCurve: ['Mana curve', 'columns', 'table', 'line'],
  cardsAdded: ['Cards added', 'columns', 'table', 'runningTotal'],
  types: ['Types', 'bars', 'table', 'icons'],
  sets: ['Sets', 'tiles', 'bars', 'table'],
  rarityAndFinish: ['Rarity and finish', 'splitBar', 'bars', 'table', 'donut'],
  mostValuable: ['Most valuable', 'art', 'bars', 'table'],
  movers: ['Movers since added', 'gainsAndLosses', 'table', 'art'],
} as const;
export type Section = keyof typeof sections;
const keys = Object.keys(sections) as Section[];
export function sectionKey(title: string) {
  // A collection pairs Rarity with Finish even when only one chart is visible.
  if (title === 'Rarity') return 'rarityAndFinish';
  return keys.find((k) => sections[k][0] === title) ?? 'rarityAndFinish';
}
export function validViews(raw: unknown) {
  if (!raw || typeof raw !== 'object') return;
  const entries = Object.entries(raw).filter(([key, value]) =>
    keys.some((k) => k === key && sections[k].some((view, i) => i > 0 && view === value)),
  );
  return entries.length ? Object.fromEntries(entries) : undefined;
}
