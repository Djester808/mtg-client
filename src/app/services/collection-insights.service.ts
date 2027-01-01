import { markText } from '../components/stats-chart/chart-mark';
import { CARD_FINISHES } from '../models/card-finishes';
import { CARD_TYPES, COLOR_CHIPS, RARITY_CHIPS } from '../components/filter-chips/filter-chip-sets';
import type { PieSlice } from '../components/stats-chart/pie-chart.component';
import { ManaLabelPipe } from '../components/collection-insights/mana-label.pipe';

export interface InsightPoint {
  label: string;
  value: number;
  copies?: number;
  oracleId?: string;
  scryfallId?: string;
  artUri?: string;
  /** The board filter a group of cards stands for, named as the chart that offers it. */
  group?: { title: string; label: string };
}

export interface TilePoint extends InsightPoint {
  key: string;
  setCode?: string;
  tail: boolean;
  color?: string;
  name: string;
  /** The value in words, where it is not a count of copies. */
  text?: string;
  /** A shorter label for a tile too narrow for the whole one. */
  short?: string;
  /** What the tile's size is drawn from, where it is not the value. */
  area?: number;
}

export interface TileModel {
  bars: boolean;
  total: number;
  tailCount: number;
  points: TilePoint[];
  /** Joins the smallest tiles into one. Without it the tiles are sets. */
  rest?: (folded: TilePoint[]) => TilePoint;
}

export interface CollectionInsight {
  tailLabels?: number;
  title?: string;
  money?: boolean;
  points?: InsightPoint[];
  gains?: InsightPoint[];
  losses?: InsightPoint[];
  max?: number;
  lands?: number;
  buckets?: InsightPoint[];
}

interface PresentedPoint extends InsightPoint {
  symbols?: string[];
  setCode?: string;
  name?: string;
  amount?: string;
  copiesText?: string;
}

export interface InsightChart extends CollectionInsight {
  /** Already covered by the sentence unless the reader saved a view. */
  answered?: boolean;
  title: string;
  points: PresentedPoint[];
  slices?: PieSlice[];
  /** The table's first heading, where the title does not say it. */
  column?: string;
  /** What to say when there are no points. */
  empty?: string;
}

export function colorSlices(buckets: InsightPoint[]): PieSlice[] {
  return COLOR_CHIPS.map(({ code, title, symbol }) => ({
    label: title!,
    manaSymbol: symbol,
    color: 'var(--chart-' + code.toLowerCase() + ')',
    value: buckets.find((b) => b.label === code || b.label === title)?.value ?? 0,
  }));
}

function sum(points: InsightPoint[]) {
  return points.reduce((total, p) => total + p.value, 0);
}

/** Squarify in the chart's actual aspect ratio, keeping the ranked order and tail last. */
export function tileLayout<T extends InsightPoint>(points: T[], aspect = 1) {
  const boxes: (T & { x: number; y: number; w: number; h: number })[] = [];
  const size = (p: InsightPoint & { area?: number }) => p.area ?? p.value;
  let x = 0;
  let y = 0;
  let total = points.reduce((n, p) => n + size(p), 0);
  while (boxes.length < points.length) {
    const width = (100 - x) * aspect;
    const height = 100 - y;
    const column = width >= height;
    const ratio = column ? width / height : height / width;
    // Grow a strip along the short edge until its worst rectangle gets less square.
    let worst = Infinity;
    let weight = 0;
    let end = boxes.length;
    let largest = 0;
    let smallest = Infinity;
    for (; end < points.length; end++) {
      const value = size(points[end]);
      largest = Math.max(largest, value);
      smallest = Math.min(smallest, value);
      const square = (ratio * (weight + value) ** 2) / total;
      const score = Math.max(largest / square, square / smallest);
      if (score > worst) break;
      worst = score;
      weight += value;
    }
    const dx = ((100 - x) * weight) / total;
    const dy = ((100 - y) * weight) / total;
    let offset = 0;
    while (boxes.length < end) {
      const point = points[boxes.length];
      const length = ((column ? 100 - y : 100 - x) * size(point)) / weight;
      boxes.push(
        column
          ? { ...point, x, y: y + offset, w: dx, h: length }
          : { ...point, x: x + offset, y, w: length, h: dy },
      );
      offset += length;
    }
    if (column) x += dx;
    else y += dy;
    total -= weight;
  }
  return boxes;
}

type Size = Pick<DOMRect, 'width' | 'height'>;

/**
 * The symbol shares the count line so it can never displace a word of the name. With `nameFirst`
 * (a money tile) a tile with room for one line gives it to the name, not to the amount.
 */
export function tileCaption(
  area: Size,
  title: Size,
  count: Size,
  withIcon: number,
  short?: Size,
  nameFirst = false,
) {
  const counted = count.width <= area.width && count.height <= area.height;
  if (!counted && !nameFirst) return 'empty';
  const fitsIcon = withIcon <= area.width;
  const fits = (words: Size, below: number) =>
    words.width <= area.width && words.height + below <= area.height;
  if (counted && fits(title, count.height)) return fitsIcon ? 'full' : 'label';
  if (counted && short && fits(short, count.height)) return 'short';
  if (nameFirst && fits(title, 0)) return 'name';
  if (nameFirst && short && fits(short, 0)) return 'short-name';
  if (!counted) return 'empty';
  return fitsIcon ? 'icon' : 'count';
}

function otherSets(n?: number) {
  return n ? n + (n === 1 ? ' other set' : ' other sets') : 'Other sets';
}

export function setBreakdown(
  section: CollectionInsight,
  copies?: number,
  name?: (code: string) => string,
): TileModel {
  const entries = (section.points ?? []).filter((p) => p.value > 0);
  const total = copies || sum(entries);
  const tail = entries.find((p) => p.label === 'Other');
  const n = section.tailLabels;
  const other = otherSets(n);
  const points = entries.filter((p) => p !== tail).sort((a, b) => b.value - a.value);
  if (tail) points.push(tail);
  return {
    bars: !!tail && tail.value > total * 0.4,
    total,
    tailCount: tail ? (n ?? 0) : 0,
    points: points.map((p) => {
      const key = p.label || 'Unknown';
      const setCode = p === tail || key === 'Unknown' ? undefined : key;
      const label = p === tail ? other : setCode && name ? name(setCode) : key;
      return {
        key,
        label,
        setCode,
        value: p.value,
        tail: p === tail,
        color: p === tail ? 'var(--chart-neutral)' : undefined,
        name: markText(label, p.value, total).name,
      };
    }),
  };
}

/** No more tiles than this are drawn where there is a rest to join: the others are in it. */
const MOST_TILES = 9;
/** The lower tile of the stacked map, against the leader: 93px of 300, a name and its amount. */
const STACKED = 0.45;

/** Try the original ranking first, then fold into an existing or new tail while retaining three leaders. */
export function setLayouts({ bars, points, total, tailCount, rest }: TileModel, aspect: number) {
  if (bars) return [];
  if (rest) {
    // A rest of one would only rename it, so at least two are folded.
    const tries = points.length > MOST_TILES ? [] : [points];
    for (let keep = Math.min(points.length - 2, MOST_TILES - 1); keep >= 1; keep--)
      tries.push([...points.slice(0, keep), rest(points.slice(keep))]);
    const maps = tries.map((tiles) => tileLayout(tiles, aspect));
    // Last, for a name that no side by side map has room for: a tall aspect stacks the leader over
    // the other group, or over the rest of them, each across the whole width.
    if (points.length > 1) {
      const [leader, ...others] = points;
      const lower = others.length > 1 ? rest(others) : others[0];
      const size = (p: TilePoint) => p.area ?? p.value;
      const area = Math.max(size(lower), STACKED * size(leader));
      maps.push(tileLayout([leader, { ...lower, area }], 0.1));
    }
    return maps;
  }
  const layouts = [tileLayout(points, aspect)];
  const named = points.filter((p) => !p.tail);
  const tail = points.find((p) => p.tail);
  for (let keep = named.length - (tail ? 1 : 2); keep >= 3; keep--) {
    const folded = named.slice(keep);
    const value = sum(folded) + (tail?.value ?? 0);
    const count = folded.filter((p) => p.setCode).length + tailCount;
    const label = tail && !tailCount ? 'Other sets' : otherSets(count);
    const more = tailCount ? ` and ${tailCount} more set${tailCount === 1 ? '' : 's'}` : '';
    const names = folded.map((p) => p.label).join(', ');
    const name = markText(label, value, total).name + ` (${names}${more})`;
    layouts.push(
      tileLayout(
        [
          ...named.slice(0, keep),
          {
            key: 'Other',
            label,
            value,
            name,
            tail: true,
            setCode: undefined,
            color: 'var(--chart-neutral)',
          },
        ],
        aspect,
      ),
    );
  }
  return layouts;
}

const rarities = [
  ...RARITY_CHIPS.map((r) => ({ label: r.title!, token: r.code })),
  { label: 'Special', token: 'special' },
  { label: 'Bonus', token: 'bonus' },
  { label: 'Unknown', token: 'unknown' },
];

export function splitSegments(section: CollectionInsight, copies?: number) {
  const entries = (section.points ?? []).filter((p) => p.value > 0);
  const total = copies || sum(entries);
  const kinds =
    section.title === 'Finish'
      ? CARD_FINISHES.map((f) => ({
          key: f.value,
          label: f.label,
          token: f.value === 'nonfoil' ? 'common' : f.value,
        }))
      : rarities.map((r) => ({ ...r, key: r.label.toLowerCase() }));
  return kinds.flatMap(({ key, label, token }) => {
    const point = entries.find((p) => (p.label || 'Unknown').toLowerCase() === key);
    return point
      ? [
          {
            label,
            value: point.value,
            color: 'var(--chart-' + token + ')',
            name: markText(label, point.value, total).name,
          },
        ]
      : [];
  });
}

function monthKey(date: Date) {
  return date.toISOString().slice(0, 7);
}

export function months(points: InsightPoint[], now: Date): InsightPoint[] {
  const byMonth = new Map(points.map((p) => [p.label, p.value]));
  const series: InsightPoint[] = [];
  for (let i = 11; i >= 0; i--) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i));
    const value = byMonth.get(monthKey(date)) ?? 0;
    if (value > 0 || series.length)
      series.push({
        label: date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
        value,
      });
  }
  return series;
}

function curve(points: InsightPoint[]) {
  const bins = Array.from({ length: 8 }, (_, i) => ({
    label: i === 7 ? '7+' : String(i),
    value: 0,
  }));
  const unknown = [];
  for (const point of points) {
    const bin = bins[Math.min(7, parseInt(point.label, 10))];
    if (bin) bin.value += point.value;
    else unknown.push(point);
  }
  return [...bins, ...unknown];
}

const mana = new ManaLabelPipe();
const order = [
  'Movers since added',
  'Colors',
  'Mana curve',
  'Types',
  'Sets',
  'Rarity',
  'Finish',
  'Most valuable',
  'Cards added',
];

function cardDescription(
  answers: Map<string, string>,
  single: boolean,
  rarity?: string,
  type?: string,
) {
  const finish = answers.get('Finish')?.toLowerCase();
  const words = [
    CARD_FINISHES.find((f) => f.value === finish)?.short ?? finish,
    rarity !== 'unknown' && rarity,
    type && type !== 'unknown' && (single ? type : type === 'sorcery' ? 'sorceries' : type + 's'),
  ]
    .filter(Boolean)
    .join(' ');
  const article =
    single && type && type !== 'unknown' ? (/^[aeiou]/.test(words) ? 'an ' : 'a ') : '';
  return { article, words };
}

function describe(answers: Map<string, string>, copies: number) {
  if (!answers.size) return [];
  const single = copies === 1;
  const rarity = answers.get('Rarity')?.toLowerCase();
  const type = answers.get('Types')?.toLowerCase();
  const identity = answers.get('Colors');
  const cost = answers.get('Mana curve');
  const added = answers.get('Cards added');
  const set = answers.get('Sets');
  const { article, words } = cardDescription(answers, single, rarity, type);
  const clauses: { prefix: string; answer: string }[] = [];
  if (words) clauses.push({ prefix: article, answer: words });
  if (set) clauses.push({ prefix: words ? ' from ' : 'from ', answer: set });
  if (rarity === 'unknown') clauses.push({ prefix: 'rarity ', answer: 'unknown' });
  if (type === 'unknown') clauses.push({ prefix: 'type ', answer: 'unknown' });
  if (identity)
    clauses.push({
      prefix: '',
      answer: (mana.transform(identity)?.name ?? identity)
        .toLowerCase()
        .replace(/, ([^,]+)$/, ' and $1'),
    });
  if (cost) clauses.push({ prefix: 'mana value ', answer: cost });
  if (added)
    clauses.push({
      prefix: 'added in ',
      answer: new Date(added + '-01T00:00:00Z').toLocaleString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    });
  const subject = single ? 'This card' : 'All ' + copies.toLocaleString('en-US');
  const verb =
    added && clauses.length === 1
      ? single
        ? ' was '
        : ' were '
      : !words && !set && !identity
        ? single
          ? ' has '
          : ' have '
        : single
          ? ' is '
          : ' are ';
  return clauses.map(({ prefix, answer }, i) => ({
    prefix: (i === 0 ? subject + verb : prefix === ' from ' ? '' : ', ') + prefix,
    answer,
  }));
}

export const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function moneyMark(point: InsightPoint, mover: boolean, copies?: number) {
  const amount = (mover && point.value > 0 ? '+' : '') + usd.format(point.value).replace('-', '−');
  let name = point.label + ', ' + amount;
  let copiesText;
  if (point.copies != null) {
    copiesText = point.copies.toLocaleString('en-US') + (point.copies === 1 ? ' copy' : ' copies');
    name += ', ' + copiesText;
    if (!mover && copies) name += ', ' + markText(point.label, point.copies, copies).shareText;
  }
  return { ...point, name, amount, copiesText };
}

// Only Mana's card-type glyphs. A label such as Other must not pick an unrelated symbol.
const typeGlyphs = new Set<string>([
  ...CARD_TYPES,
  'Token',
  'Battle',
  'Conspiracy',
  'Dungeon',
  'Phenomenon',
  'Plane',
  'Scheme',
  'Tribal',
  'Vanguard',
]);

function chartPoints(title: string, points: InsightPoint[], copies?: number): PresentedPoint[] {
  switch (title) {
    case 'Colors':
      return points.map((p) => {
        const color = mana.transform(p.label);
        return color ? { ...p, label: color.name, symbols: color.symbols } : p;
      });
    case 'Rarity':
      return points.map((p) => ({
        ...p,
        label: RARITY_CHIPS.find((r) => r.code === p.label)?.title ?? p.label,
      }));
    case 'Types':
      return [...points].sort((a, b) => b.value - a.value);
    case 'Most valuable':
    case 'Movers since added':
      return points.map((p) => moneyMark(p, title === 'Movers since added', copies));
    default:
      return points;
  }
}

function normalizedPoints(title: string, section: CollectionInsight) {
  const points = section.points ?? [];
  if (title === 'Most valuable') return points.slice(0, 5);
  if (title === 'Movers since added') {
    // Offline summaries used a single list. A supplied ranking supersedes it, even if empty.
    // mutation-gate equivalent `["Stryker was here"]`: the string has no value, so both sign filters discard it.
    const legacy = section.gains == null && section.losses == null ? points : [];
    const gains = (section.gains ?? legacy)
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value);
    const losses = (section.losses ?? legacy)
      .filter((p) => p.value < 0)
      .sort((a, b) => a.value - b.value);
    const largestLosses = losses.slice(0, 5);
    return gains.length ? [...gains.slice(0, 5), ...largestLosses.reverse()] : largestLosses;
  }
  return title === 'Mana curve' && points.length ? curve(points) : points;
}

export function displayChart(
  title: string,
  section: CollectionInsight,
  points: InsightPoint[],
  copies?: number,
): InsightChart {
  const chart: InsightChart = { ...section, title, points };
  if (title === 'Colors' && section.buckets?.length) chart.slices = colorSlices(section.buckets);
  // The server floors max at a dollar, even for penny changes.
  if (section.money) chart.max = Math.max(0, ...points.map((p) => Math.abs(p.value))) || 1;
  if (!chart.slices) chart.points = chartPoints(title, points, copies);
  return chart;
}

/** Only the server knows the whole binder. Never infer shared answers from a page of rows. */
export function presentInsights(
  summary: CollectionInsight[],
  copies: number | undefined,
  now: Date,
) {
  const sections = new Map(summary.map((s) => [s.title, s]));
  const identity = sections.get('Color identity');
  if (identity) sections.set('Colors', identity);
  const acquisitions = sections.get('Acquisitions');
  if (acquisitions) sections.set('Cards added', acquisitions);
  const answers = new Map<string, string>();
  const charts: InsightChart[] = [];
  for (const title of order) {
    const section = sections.get(title);
    if (!section) continue;
    const points = normalizedPoints(title, section);
    const positive = points.filter((p) => p.value > 0);
    const money = section.money || title === 'Most valuable' || title === 'Movers since added';
    const recent = title === 'Cards added' ? months(points, now) : undefined;
    if (!money && positive.length === 1 && positive[0].value === copies && recent?.length !== 0) {
      answers.set(title, positive[0].label);
      if (title === 'Mana curve') charts.push(displayChart(title, section, positive, copies));
      else if (['Colors', 'Types', 'Sets', 'Rarity', 'Finish'].includes(title))
        charts.push({ ...displayChart(title, section, positive, copies), answered: true });
      if (!recent) continue;
    }
    charts.push(displayChart(title, { ...section, money }, recent ?? points, copies));
  }
  const parts = describe(answers, copies ?? 0);
  const sentence = parts.length ? parts.map((p) => p.prefix + p.answer).join('') + '.' : '';
  return { sentence, parts, charts };
}

/** Project the same bins as Columns. Only the plotted totals accumulate, never the source rows. */
export function linePoints(section: InsightChart, running: boolean, copies?: number) {
  let total = 0;
  const points = section.points.map((p) => {
    total += p.value;
    return { ...p, value: running ? total : p.value };
  });
  const max = Math.max(1, ...points.map((p) => p.value));
  return points.map((p, i) => {
    const count = p.value.toLocaleString('en-US');
    return {
      ...p,
      count,
      name: running
        ? p.label + ', running total ' + count
        : markText(p.label, p.value, copies ?? total, true).name,
      x: (100 * (i + 0.5)) / points.length,
      y: 100 - (100 * p.value) / max,
    };
  });
}

export function insightRows(
  section: InsightChart,
  copies?: number,
  setName?: (code: string) => string,
) {
  const title = section.title;
  const points: InsightChart['points'] =
    title === 'Sets'
      ? setBreakdown(section, copies, setName).points
      : title === 'Rarity' || title === 'Finish'
        ? splitSegments(section, copies)
        : (section.slices ?? section.points);
  const total = (!section.slices && copies) || points.reduce((sum, p) => sum + p.value, 0);
  return points.map((p, i) => {
    const text = markText(p.label, p.value, total, title === 'Mana curve');
    return {
      ...p,
      typeSymbol: typeGlyphs.has(p.label) ? p.label.toLowerCase() : 'multiple',
      key: p.oracleId ?? p.scryfallId ?? p.setCode ?? p.label,
      slice: section.slices?.[i],
      name: p.name ?? text.name,
      count: (section.money ? p.copies : p.value)?.toLocaleString('en-US') ?? '\u2014',
      result: p.amount ?? text.shareText,
    };
  });
}
