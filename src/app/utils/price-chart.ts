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
 * ending at the dot on the side the line does not come from.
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
/** Room one x label needs ("Dec 15" at 11px) plus a gap, so neighbours never touch. */
const MIN_X_LABEL_GAP = 72;
/** The chart's text size at 100% text: the type floor (`--type-min`). */
const LABEL_PX = 12;
/**
 * A label's width per character, in em, at its widest: DejaVu Sans digits and "$" are 0.636em,
 * the widest face the app draws in (CI's Linux font). An overestimate only moves a label
 * inside sooner; an underestimate lets it run past the chart's edge.
 */
const LABEL_EM_PER_CHAR = 0.64;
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
  return value >= 100 ? `${sign}${Math.round(value)}` : `${sign}${value.toFixed(2)}`;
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
  // Keep the plot and end dot in place. Scale the 16px date offset below it
  // so enlarged dates clear the lowest price.
  const height = collectionHeight ?? HEIGHT + 16 * (textScale - 1);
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
    const before = seriesPoints[seriesPoints.length - 2] ?? end;
    return {
      key,
      label,
      color,
      path,
      areaPath,
      points: seriesPoints,
      end,
      endLabel: collection ? null : endLabel(end, before),
    };
  };

  const endLabel = (end: ChartPoint, before: ChartPoint): EndLabel => {
    const text = formatUsd(end.value);
    const right = end.x + END_LABEL_GAP;
    if (right + text.length * LABEL_EM_PER_CHAR * fontPx <= WIDTH)
      return { x: right, y: end.y + fontPx / 4, anchor: 'start', text };
    // Inside, ending at the dot: above it when the line rises into the dot (or is flat),
    // below it when it falls, so the text sits where the line is not.
    const above = before.y >= end.y && end.y - END_LABEL_GAP - fontPx >= 0;
    return {
      x: end.x,
      y: above ? end.y - END_LABEL_GAP : end.y + END_LABEL_GAP + fontPx,
      anchor: 'end',
      text,
    };
  };

  // A finish with no price on any day returns null and draws nothing: no empty line.
  const series = [
    buildSeries('usd', usdLabel, collection ? 'var(--accent)' : SERIES_USD_COLOR, !collection),
    buildSeries('usdFoil', 'Foil', SERIES_FOIL_COLOR, false),
    buildSeries('usdEtched', 'Etched', SERIES_ETCHED_COLOR, false),
  ].filter((s): s is ChartSeries => s !== null);

  const yTicks: AxisTick[] = ticks.map((v, i) => ({ pos: yAt(v), label: labels[i] }));

  // First / middle / last — enough to orient. The middle label goes when the plot is too
  // narrow to hold three without them touching.
  const xTicks: AxisTick[] = [];
  const roomForMiddle = !collection && plot.w >= 2 * MIN_X_LABEL_GAP;
  // With two days the middle index repeats the first, so draw each index only once.
  const tickIdx = roomForMiddle
    ? [0, Math.floor((usable.length - 1) / 2), usable.length - 1]
    : [0, usable.length - 1];
  for (const i of [...new Set(tickIdx)]) {
    const tick: AxisTick = { pos: xAt(usable[i].date), label: formatDay(usable[i].date) };
    if (collection) {
      tick.anchor = i === 0 ? 'start' : 'end';
      // At large text the dates can use the gutter under the price labels too.
      if (i === 0 && plot.w < 2 * MIN_X_LABEL_GAP * textScale) tick.pos = 2;
    }
    xTicks.push(tick);
  }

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
