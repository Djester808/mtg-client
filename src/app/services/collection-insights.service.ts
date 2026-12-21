import { markText } from '../components/stats-chart/chart-mark';
import { COLOR_CHIPS } from '../components/filter-chips/filter-chip-sets';
import type { PieSlice } from '../components/stats-chart/pie-chart.component';
import { ManaLabelPipe } from '../components/collection-insights/mana-label.pipe';

export interface InsightPoint {
  label: string;
  value: number;
  oracleId?: string;
  scryfallId?: string | null;
  artUri?: string | null;
  copies?: number;
}

export interface CollectionInsight {
  title?: string;
  money?: boolean;
  points?: InsightPoint[];
  max?: number;
  tailLabels?: string[];
  lands?: number;
  buckets?: InsightPoint[];
  valueSeries?: InsightPoint[];
  gains?: InsightPoint[];
  losses?: InsightPoint[];
}

interface PresentedPoint extends InsightPoint {
  symbols?: string[];
  setCode?: string;
  name?: string;
}

export interface InsightChart extends CollectionInsight {
  title: string;
  points: PresentedPoint[];
  slices?: PieSlice[];
}

export function colorSlices(buckets: InsightPoint[]): PieSlice[] {
  return COLOR_CHIPS.map(({ code, title, symbol }) => ({
    label: title!,
    manaSymbol: symbol,
    color: 'var(--chart-' + code.toLowerCase() + ')',
    value: buckets.find((b) => b.label === code || b.label === title)?.value ?? 0,
  }));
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
  const set = answers.get('Sets');
  const words = [
    answers.get('Finish')?.toLowerCase(),
    rarity !== 'unknown' && rarity,
    type && type !== 'unknown' && (single ? type : type === 'sorcery' ? 'sorceries' : type + 's'),
    set && 'from ' + set,
  ]
    .filter(Boolean)
    .join(' ');
  const article =
    single && type && type !== 'unknown' ? (/^[aeiou]/.test(words) ? 'an ' : 'a ') : '';
  return article + words;
}

function describe(answers: Map<string, string>, copies: number): string {
  if (!answers.size) return '';
  const single = copies === 1;
  const rarity = answers.get('Rarity')?.toLowerCase();
  const type = answers.get('Types')?.toLowerCase();
  const identity = answers.get('Colors');
  const cost = answers.get('Mana curve');
  const added = answers.get('Cards added');
  const words = cardDescription(answers, single, rarity, type);
  const clauses = [
    words,
    rarity === 'unknown' && 'rarity unknown',
    type === 'unknown' && 'type unknown',
    identity &&
      (mana.transform(identity)?.name ?? identity).toLowerCase().replace(/, ([^,]+)$/, ' and $1'),
    cost && 'mana value ' + cost,
    added &&
      'added in ' +
        new Date(added + '-01T00:00:00Z').toLocaleString('en-US', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }),
  ].filter(Boolean);
  const subject = single ? 'This card' : 'All ' + copies.toLocaleString('en-US');
  if (added && clauses.length === 1)
    return subject + (single ? ' was ' : ' were ') + clauses[0] + '.';
  const verb =
    !words && !identity && !added ? (single ? ' has ' : ' have ') : single ? ' is ' : ' are ';
  return subject + verb + clauses.join(', ') + '.';
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function moneyMark(point: InsightPoint, copies?: number) {
  let name = point.label + ', ' + usd.format(point.value);
  if (point.copies != null) {
    name +=
      ', ' + point.copies.toLocaleString('en-US') + (point.copies === 1 ? ' copy' : ' copies');
    if (copies) name += ', ' + markText(point.label, point.copies, copies).share + '%';
  }
  return { ...point, name };
}

function chartPoints(title: string, points: InsightPoint[], copies?: number): PresentedPoint[] {
  switch (title) {
    case 'Colors':
      return points.map((p) => {
        const color = mana.transform(p.label);
        return color ? { ...p, label: color.name, symbols: color.symbols } : p;
      });
    case 'Sets':
      return points.map((p) =>
        ['Other', 'Unknown'].includes(p.label) ? p : { ...p, setCode: p.label },
      );
    case 'Types':
      return [...points].sort((a, b) => b.value - a.value);
    case 'Most valuable':
    case 'Movers since added':
      return points.map((p) => moneyMark(p, copies));
    default:
      return points;
  }
}

function normalizedPoints(title: string, points: InsightPoint[]) {
  return title === 'Mana curve' && points.length ? curve(points) : points;
}

function displayChart(
  title: string,
  section: CollectionInsight,
  points: InsightPoint[],
  copies?: number,
): InsightChart {
  const chart: InsightChart = { ...section, title, points };
  if (title === 'Colors' && section.buckets?.length) chart.slices = colorSlices(section.buckets);
  if (section.money && !chart.max) chart.max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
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
    const points = normalizedPoints(title, section.points ?? []);
    const positive = points.filter((p) => p.value > 0);
    const money = section.money || title === 'Most valuable' || title === 'Movers since added';
    const recent = title === 'Cards added' ? months(points, now) : undefined;
    if (!money && positive.length === 1 && positive[0].value === copies && recent?.length !== 0) {
      answers.set(title, positive[0].label);
      continue;
    }
    charts.push(displayChart(title, { ...section, money }, recent ?? points, copies));
  }
  return { sentence: describe(answers, copies ?? 0), charts };
}
