import { formatCount } from './format-count';
import { PricePointDto } from '../models/card.models';

/**
 * Pure geometry for the price-history line chart. Kept out of the component so the
 * maths is testable on its own and the component stays a renderer.
 *
 * Colours are validated categorical slots for this app's dark chart surface (#1c1c20):
 * blue for non-foil, yellow for foil, magenta for etched. The three pass the dataviz
 * validator all-pairs (lines cross, so every pair can touch). Every series is USD, so
 * they share one y-axis — never plot tix or EUR here, that would be a second scale.
 */

export const SERIES_USD_COLOR = '#3987e5';
export const SERIES_FOIL_COLOR = '#c98500';
export const SERIES_ETCHED_COLOR = '#e24d8b';

/** The USD finishes a printing is charted in. */
export type SeriesKey = 'usd' | 'usdFoil' | 'usdEtched';

export interface ChartPoint {
  x: number;
  y: number;
  value: number;
  date: string;
}

export interface ChartSeries {
  key: SeriesKey;
  label: string;
  color: string;
  /** SVG path for the 2px line. */
  path: string;
  /** Closed path for the ~10% wash under the line; null for the secondary series. */
  areaPath: string | null;
  points: ChartPoint[];
  end: ChartPoint | null;
  /** Where the latest value is written; null when there is no end point. */
  endLabel: EndLabel | null;
}

/**
 * The latest value's label: right of the end dot when it fits in the chart, else inside it,
 * using the right gutter and clearing the line above or below the dot.
 */
export interface EndLabel {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  text: string;
}

export interface AxisTick {
  anchor?: 'start' | 'end';
  pos: number;
  label: string;
}

/** One hover column: the x to snap the crosshair to, and the value of each series there. */
export interface HoverSlot {
  x: number;
  date: string;
  values: { key: SeriesKey; label: string; color: string; value: number; y: number }[];
}

export interface ChartModel {
  width: number;
  height: number;
  plot: { x: number; y: number; w: number; h: number };
  yTicks: AxisTick[];
  xTicks: AxisTick[];
  series: ChartSeries[];
  hoverSlots: HoverSlot[];
  /** True when there are no priced days, even for the table. */
  empty: boolean;
  /** Replaces the plot for a single priced day. The table still lists that day. */
  oneDayMessage: string | null;
}

/**
 * The viewBox is sized to the host in CSS px (the component measures it), so one SVG unit
 * is one CSS pixel and axis text renders at its stylesheet size on a phone. A fixed
 * viewBox scaled to fit shrank 9px labels to about 4px at 375 (#336).
 */
export const DEFAULT_CHART_WIDTH = 620;
/** Narrower than this and the plot is too thin to read; the svg scales down instead. */
const MIN_CHART_WIDTH = 240;
const HEIGHT = 190;
const PAD = { top: 14, right: 58, bottom: 26, left: 52 };
/** Room one date needs at normal text plus a gap, so neighbours never touch. */
const MIN_X_LABEL_GAP = 72;
/** The chart's text size at 100% text: the type floor (`--type-min`). */
const LABEL_PX = 12;
/**
 * A label's width per character, in em, at its widest: DejaVu Sans digits and "$" are 0.636em,
 * the widest face the app draws in (CI's Linux font). An overestimate only moves a label
 * inside sooner; an underestimate lets it run past the chart's edge.
 */
const LABEL_EM_PER_CHAR = 0.64;
/** The same for the end label, which is bold. */
const BOLD_EM_PER_CHAR = 0.7;
/** Space between the end dot and its label. */
const END_LABEL_GAP = 8;

export function formatUsd(value: number): string {
  return formatMoney('$', value);
}

/** Cardmarket prices, for the table only: the chart's axis is USD. */
export function formatEur(value: number): string {
  return formatMoney('€', value);
}

function formatMoney(sign: string, value: number): string {
  return value >= 100
    ? `${sign}${formatCount(Math.round(value))}`
    : `${sign}${value.toFixed(2)}`;
}

/**
 * Labels a price snapshot's day.
 *
 * Rendered in UTC on purpose. A snapshot is not an instant — it is "the price on this UTC
 * day", stamped at UTC midnight. Formatting it in local time would move every point west
 * of UTC onto the previous day's label, so a chart read one day behind the data it plots.
 * Timestamps that really are instants (when a card was added, when a post went up) should
 * be shown in local time; these should not.
 *
 * `withYear` identifies the start date and table rows: over a year "Dec 15" names two days.
 */
export function formatDay(iso: string, withYear = false): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}

/** With no recording yet, the host supplies its own empty message. */
function oneDayRangeMessage(day?: PricePointDto): string | null {
  if (!day) return null;
  return `Only ${formatDay(day.date, true)} is recorded in this range. The chart needs two days.`;
}

/** A round step (1/2/5 × 10ⁿ) so the axis reads 0.50 / 1.00 / 1.50, never 0.37. */
function niceStep(range: number, targetTicks: number): number {
  if (range <= 0) return 1;
  const raw = range / targetTicks;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  const stepped = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return stepped * magnitude;
}

function buildPriceTicks(
  axisMin: number,
  axisMax: number,
  step: number,
): { ticks: number[]; labels: string[] } {
  const ticks: number[] = [];
  for (let v = axisMin; v <= axisMax + step / 2; v += step) ticks.push(v);
  const digits = ticks.some((v) => Math.round(v * 100) % 100 !== 0) ? 2 : 0;
  const dollars = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const labels = ticks.map((v) => '$' + dollars.format(v));
  return { ticks, labels };
}

function dateTicks(
  usable: PricePointDto[],
  xAt: (date: string) => number,
  plot: ChartModel['plot'],
  textScale: number,
  collection: boolean,
): AxisTick[] {
  // First / middle / last — enough to orient. The middle label goes when the plot is too
  // narrow to hold three without them touching.
  const xTicks: AxisTick[] = [];
  const gap = MIN_X_LABEL_GAP * textScale;
  const middle = Math.floor((usable.length - 1) / 2);
  // Four em covers a short month and two digits, with a gap between dates.
  const dateWidth = 4 * LABEL_PX * textScale;
  const middleX = xAt(usable[middle].date);
  // mutation-gate equivalent `true`: With two days the middle is the first date, so its zero edge gap fails the date-width check.
  // mutation-gate equivalent `middle >= 0`: Only index zero differs, and the first date has no clearance from the plot edge.
  const roomForMiddle =
    middle > 0 &&
    !collection &&
    plot.w >= 2 * gap &&
    Math.min(middleX - plot.x, plot.x + plot.w - middleX) >= dateWidth;
  const tickIdx = roomForMiddle ? [0, middle, usable.length - 1] : [0, usable.length - 1];
  for (const i of tickIdx) {
    const tick: AxisTick = { pos: xAt(usable[i].date), label: formatDay(usable[i].date) };
    if (collection) {
      tick.anchor = i === 0 ? 'start' : 'end';
      // At large text the dates can use the gutter under the price labels too.
      if (i === 0 && plot.w < 2 * gap) tick.pos = 2;
      // mutation-gate equivalent `plot.w <= dateWidth`: At equality the shifted position is plot.x, already the first date's position.
    } else if (i === 0 && plot.w < dateWidth) {
      // Keep both endpoints, borrowing space under the price column.
      tick.pos = plot.x + plot.w - dateWidth;
    }
    xTicks.push(tick);
  }
  return xTicks;
}

/**
 * `usdLabel` names the primary series: "Non-foil" for a printing, "Value" when the
 * collection value chart plots its daily totals through the same `usd` slot.
 */
export function buildPriceChart(
  points: PricePointDto[],
  usdLabel = 'Non-foil',
  width = DEFAULT_CHART_WIDTH,
  textScale = 1,
  collectionHeight?: number,
): ChartModel {
  // Floor, not round: a viewBox wider than the box scales text below its css size.
  const collection = collectionHeight != null;
  // Scale the date offset below the plot so enlarged dates clear the lowest price.
  let height = collectionHeight ?? HEIGHT + 16 * (textScale - 1);
  const WIDTH = Math.max(MIN_CHART_WIDTH, Math.floor(width));
  const plot = {
    x: PAD.left,
    y: PAD.top,
    w: WIDTH - PAD.left - PAD.right,
    h: HEIGHT - PAD.top - PAD.bottom,
  };
  const keys: SeriesKey[] = ['usd', 'usdFoil', 'usdEtched'];
  const usable = points.filter((p) => keys.some((k) => p[k] != null));
  if (usable.length < 2) {
    return {
      width: WIDTH,
      height,
      plot,
      yTicks: [],
      xTicks: [],
      series: [],
      hoverSlots: [],
      empty: usable.length === 0,
      oneDayMessage: oneDayRangeMessage(usable[0]),
    };
  }

  const values: number[] = [];
  for (const p of usable) {
    for (const k of keys) {
      const v = p[k];
      if (v != null) values.push(v);
    }
  }

  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    // A perfectly flat series would collapse to a zero-height domain; give it room so
    // the line sits mid-plot instead of on the axis.
    const pad = Math.max(min * 0.1, 0.5);
    min -= pad;
    max += pad;
  }
  min = Math.max(0, min);

  const step = Math.max(0.01, niceStep(max - min, 4));
  const axisMin = Math.max(0, Math.floor(min / step) * step);
  const axisMax = Math.ceil(max / step) * step;
  const span = axisMax - axisMin || 1;
  const fontPx = LABEL_PX * textScale;
  const { ticks, labels } = buildPriceTicks(axisMin, axisMax, step);
  const longest = Math.max(...labels.map((label) => label.length));
  const gutter = Math.ceil(longest * LABEL_EM_PER_CHAR * fontPx) + 8;
  plot.x = collection ? gutter : Math.max(PAD.left, gutter);
  plot.w = WIDTH - plot.x - (collection ? 8 : PAD.right);
  // The collection's latest value is above the plot. Give that right gutter back
  // to the line, and leave a separate line below the last tick for the dates.
  if (collection) {
    plot.y = fontPx;
    plot.h = height - plot.y - 2 * fontPx;
  } else if (textScale > 1) {
    // Keep the full plot height. Leave room above even the highest dot for a
    // baseline, descenders and the gap to the marker.
    plot.y = fontPx * 1.25 + END_LABEL_GAP;
    height += plot.y - PAD.top;
  }

  // Time-based x so a gap in the daily snapshots reads as a gap, not as even spacing.
  const times = usable.map((p) => new Date(p.date).getTime());
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const tSpan = tMax - tMin;

  const xAt = (iso: string): number => plot.x + ((new Date(iso).getTime() - tMin) / tSpan) * plot.w;
  const yAt = (value: number): number => plot.y + plot.h - ((value - axisMin) / span) * plot.h;

  const buildSeries = (
    key: SeriesKey,
    label: string,
    color: string,
    withArea: boolean,
  ): ChartSeries | null => {
    const seriesPoints: ChartPoint[] = usable
      .filter((p) => p[key] != null)
      .map((p) => ({
        x: xAt(p.date),
        y: yAt(p[key] as number),
        value: p[key] as number,
        date: p.date,
      }));
    if (seriesPoints.length === 0) return null;

    const path = seriesPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
      .join(' ');
    const areaPath = withArea
      ? `${path} L${seriesPoints[seriesPoints.length - 1].x.toFixed(2)},${(plot.y + plot.h).toFixed(2)} ` +
        `L${seriesPoints[0].x.toFixed(2)},${(plot.y + plot.h).toFixed(2)} Z`
      : null;

    const end = seriesPoints[seriesPoints.length - 1];
    return {
      key,
      label,
      color,
      path,
      areaPath,
      points: seriesPoints,
      end,
      endLabel: collection ? null : endLabel(seriesPoints),
    };
  };

  const endLabel = (points: ChartPoint[]): EndLabel => {
    const end = points[points.length - 1];
    const text = formatUsd(end.value);
    const right = end.x + END_LABEL_GAP;
    if (right + text.length * LABEL_EM_PER_CHAR * fontPx <= WIDTH)
      return { x: right, y: end.y + fontPx / 4, anchor: 'start', text };

    // Use the remaining gutter, then check the line under the whole bold label.
    // A turn just before the last segment can put it on either side of the dot.
    const x = WIDTH - 2;
    const left = x - text.length * BOLD_EM_PER_CHAR * fontPx;
    let top = end.y;
    let bottom = end.y;
    for (let i = points.length - 1; i > 0 && points[i].x > left; i--) {
      const a = points[i - 1];
      const b = points[i];
      const y = a.y + ((b.y - a.y) * Math.max(0, left - a.x)) / (b.x - a.x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (left < plot.x) {
      // Even the price column is under the label. Clear the whole axis.
      top = plot.y - fontPx;
      bottom = plot.y + plot.h + fontPx / 2;
    }
    const above = top - END_LABEL_GAP - fontPx / 4;
    const below = bottom + END_LABEL_GAP + fontPx;
    const over = above >= fontPx && end.y - top <= bottom - end.y;
    const label: EndLabel = { x, y: over ? above : below, anchor: 'end', text };
    underLine.set(label, below);
    if (!over) fitBelow(below);
    return label;
  };

  /** The baseline at which a gutter label clears its own line from below. */
  const underLine = new Map<EndLabel, number>();
  /** Keeps the dates under a label at this baseline. */
  const fitBelow = (y: number) => {
    height = Math.max(height, y + 1.5 * fontPx + 10);
  };

  const extent = (l: EndLabel): [number, number] => {
    const length = l.text.length * BOLD_EM_PER_CHAR * fontPx;
    return l.anchor === 'start' ? [l.x, l.x + length] : [l.x - length, l.x];
  };
  const covers = (a: EndLabel, b: EndLabel): boolean => {
    const [aLeft, aRight] = extent(a);
    const [bLeft, bRight] = extent(b);
    return aLeft < bRight && bLeft < aRight && Math.abs(a.y - b.y) < 1.2 * fontPx;
  };

  /**
   * Finishes can end close together. Taking the highest dot first, a label that would be
   * written over an earlier one moves a line under it, so the values keep the dots' order.
   */
  const separate = (series: ChartSeries[]): void => {
    const placed: EndLabel[] = [];
    for (const { endLabel: label } of [...series].sort((a, b) => a.end!.y - b.end!.y)) {
      if (!label) continue;
      let other: EndLabel | undefined;
      while ((other = placed.find((p) => covers(p, label)))) {
        label.y = Math.max(other.y + 1.25 * fontPx, underLine.get(label) ?? 0);
        fitBelow(label.y);
      }
      placed.push(label);
    }
  };

  // A finish with no price on any day returns null and draws nothing: no empty line.
  const series = [
    buildSeries('usd', usdLabel, collection ? 'var(--accent)' : SERIES_USD_COLOR, !collection),
    buildSeries('usdFoil', 'Foil', SERIES_FOIL_COLOR, false),
    buildSeries('usdEtched', 'Etched', SERIES_ETCHED_COLOR, false),
  ].filter((s): s is ChartSeries => s !== null);
  separate(series);

  const yTicks: AxisTick[] = ticks.map((v, i) => ({ pos: yAt(v), label: labels[i] }));

  const xTicks = dateTicks(usable, xAt, plot, textScale, collection);

  const hoverSlots: HoverSlot[] = usable.map((p) => ({
    x: xAt(p.date),
    date: p.date,
    values: series
      .filter((s) => p[s.key] != null)
      .map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        value: p[s.key] as number,
        y: yAt(p[s.key] as number),
      })),
  }));

  return {
    width: WIDTH,
    height,
    plot,
    yTicks,
    xTicks,
    series,
    hoverSlots,
    empty: false,
    oneDayMessage: null,
  };
}
