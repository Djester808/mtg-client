import {
  buildPriceChart,
  formatDay,
  formatEur,
  formatUsd,
  SERIES_FOIL_COLOR,
  SERIES_USD_COLOR,
} from './price-chart';
import { PricePointDto } from '../models/card.models';

function point(
  date: string,
  usd: number | null,
  usdFoil: number | null = null,
  usdEtched: number | null = null,
): PricePointDto {
  return { date, usd, usdFoil, usdEtched, eur: null, eurFoil: null, tix: null };
}

describe('price-chart', () => {
  for (const [low, high, labels] of [
    [99, 101, ['$99.00', '$99.50', '$100.00', '$100.50', '$101.00']],
    [0.7, 0.73, ['$0.70', '$0.71', '$0.72', '$0.73']],
    [1700, 2100, ['$1,700', '$1,800', '$1,900', '$2,000', '$2,100']],
    [0.7, 0.7, ['$0.00', '$0.50', '$1.00', '$1.50']],
    [100, 100, ['$90', '$95', '$100', '$105', '$110']],
    [4.5, 6.5, ['$4.50', '$5.00', '$5.50', '$6.00', '$6.50']],
    [9.5, 11, ['$9.50', '$10.00', '$10.50', '$11.00']],
  ] as const) {
    it(`aligns card and collection decimals and reserves the longest label for ${low} to ${high}`, () => {
      const days = [point('2026-09-23', low), point('2026-11-06', high)];
      const longest = Math.max(...labels.map((label) => label.length));
      for (const scale of [1, 2]) {
        for (const height of [310, undefined]) {
          const chart = buildPriceChart(days, 'Value', 375, scale, height);
          expect(chart.yTicks.map((tick) => tick.label)).toEqual([...labels]);
          const gutter = Math.ceil(longest * 0.64 * 12 * scale) + 8;
          expect(chart.plot.x).toBe(height ? gutter : Math.max(52, gutter));
          expect(chart.plot.x + chart.plot.w).toBe(375 - (height ? 8 : 58));
        }
      }
    });
  }

  it('fits the collection plot and separates the enlarged price and date axes', () => {
    const days = [point('2026-09-23', 1760), point('2026-11-06', 1890), point('2026-12-21', 2063)];
    for (const width of [254, 780]) {
      const chart = buildPriceChart(days, 'Value', width, 2, 310);
      expect(chart.xTicks.map((t) => t.label)).toEqual([
        formatDay(days[0].date),
        formatDay(days[2].date),
      ]);
      expect(chart.plot.x).toBeGreaterThanOrEqual(8 + 6 * 0.64 * 24);
      expect(chart.height - chart.plot.y - chart.plot.h).toBeGreaterThanOrEqual(2 * 24);
      expect(chart.height).toBe(310);
      expect(chart.yTicks[0].label).toBe('$1,700');
      expect(chart.series[0].areaPath).toBeNull();
      expect(chart.series[0].endLabel).toBeNull();
    }
  });

  it('marks an empty series as empty rather than drawing an axis', () => {
    expect(buildPriceChart([]).empty).toBeTrue();
    expect(buildPriceChart([point('2026-08-01', null)]).empty).toBeTrue();
  });

  it('builds one non-foil series with an area wash and an end point', () => {
    const model = buildPriceChart([
      point('2026-08-01', 1),
      point('2026-08-02', 2),
      point('2026-08-03', 3),
    ]);

    expect(model.empty).toBeFalse();
    expect(model.series.length).toBe(1);
    const series = model.series[0];
    expect(series.key).toBe('usd');
    expect(series.color).toBe(SERIES_USD_COLOR);
    expect(series.areaPath).toContain('Z');
    expect(series.points.length).toBe(3);
    expect(series.end!.value).toBe(3);
  });

  it('adds a foil series only when foil prices exist', () => {
    const withoutFoil = buildPriceChart([point('2026-08-01', 1), point('2026-08-02', 2)]);
    expect(withoutFoil.series.map((s) => s.key)).toEqual(['usd']);

    const withFoil = buildPriceChart([point('2026-08-01', 1, 8), point('2026-08-02', 2, 9)]);
    expect(withFoil.series.map((s) => s.key)).toEqual(['usd', 'usdFoil']);
    expect(withFoil.series[1].color).toBe(SERIES_FOIL_COLOR);
    // Only the primary series carries a wash; two stacked fills would muddy the plot.
    expect(withFoil.series[1].areaPath).toBeNull();
  });

  it('adds an etched series on the same axis only when etched prices exist', () => {
    const plain = buildPriceChart([point('2026-08-01', 1, 2), point('2026-08-02', 2, 3)]);
    expect(plain.series.map((s) => s.key)).toEqual(['usd', 'usdFoil']);

    const etched = buildPriceChart([
      point('2026-08-01', 1, null, 20),
      point('2026-08-02', 2, null, 40),
    ]);
    expect(etched.series.map((s) => s.key)).toEqual(['usd', 'usdEtched']);
    const series = etched.series[1];
    expect(series.label).toBe('Etched');
    // The validated magenta, distinct from the blue and yellow lines it can cross.
    expect(series.color).toBe('#e24d8b');
    expect(series.areaPath).toBeNull();
    // One y-axis: the etched $40 sets the top of the domain.
    expect(etched.yTicks[etched.yTicks.length - 1].label).toBe('$40');
    expect(etched.hoverSlots[1].values.map((v) => [v.key, v.value])).toEqual([
      ['usd', 2],
      ['usdEtched', 40],
    ]);
  });

  it('charts an etched-only printing without an empty non-foil line', () => {
    const model = buildPriceChart([
      point('2026-08-01', null, null, 5),
      point('2026-08-02', null, null, 6),
    ]);
    expect(model.empty).toBeFalse();
    expect(model.series.map((s) => s.key)).toEqual(['usdEtched']);
    expect(model.series[0].points.length).toBe(2);
  });

  it('puts higher prices higher on the canvas', () => {
    const model = buildPriceChart([point('2026-08-01', 1), point('2026-08-02', 10)]);
    const [low, high] = model.series[0].points;
    expect(high.y).toBeLessThan(low.y); // SVG y grows downward
  });

  it('gives a flat series a padded domain instead of a zero-height plot', () => {
    const model = buildPriceChart([point('2026-08-01', 5), point('2026-08-02', 5)]);
    const ys = model.series[0].points.map((p) => p.y);
    expect(ys[0]).toBe(ys[1]);
    // Sits inside the plot, not pinned to an edge.
    expect(ys[0]).toBeGreaterThan(model.plot.y);
    expect(ys[0]).toBeLessThan(model.plot.y + model.plot.h);
  });

  it('describes the only priced day without building a plot and keeps the table available', () => {
    const day = point('2026-12-01T00:00:00Z', 1, 2);
    const model = buildPriceChart([point('2026-11-30', null), day]);
    expect(model.empty).toBeFalse();
    expect(model.oneDayMessage).toBe(
      `Only ${formatDay(day.date, true)} is recorded in this range. The chart needs two days.`,
    );
    expect(model.series).toEqual([]);
    expect(model.xTicks).toEqual([]);
    expect(model.yTicks).toEqual([]);
    expect(model.hoverSlots).toEqual([]);
    expect(buildPriceChart([]).oneDayMessage).toBeNull();
  });

  it('draws a line with two distinct date ticks and no message at two days', () => {
    const days = [point('2026-12-01', 1), point('2026-12-02', 2)];
    const model = buildPriceChart(days);
    expect(model.oneDayMessage).toBeNull();
    expect(model.series[0].path).toContain('L');
    expect(model.xTicks.map((t) => t.label)).toEqual(days.map((d) => formatDay(d.date)));
  });

  it('spaces points by date so a gap in snapshots reads as a gap', () => {
    const model = buildPriceChart([
      point('2026-08-01', 1),
      point('2026-08-02', 2),
      point('2026-08-10', 3),
    ]);
    const [a, b, c] = model.series[0].points;
    expect(b.x - a.x).toBeLessThan(c.x - b.x);
  });

  it('builds one hover slot per day listing every series at that day', () => {
    const model = buildPriceChart([point('2026-08-01', 1, 8), point('2026-08-02', 2, 9)]);
    expect(model.hoverSlots.length).toBe(2);
    expect(model.hoverSlots[1].values.map((v) => v.value)).toEqual([2, 9]);
  });

  it('rounds y-axis ticks to clean values', () => {
    const model = buildPriceChart([point('2026-08-01', 0.37), point('2026-08-02', 1.83)]);
    for (const tick of model.yTicks) {
      expect(tick.label).toMatch(/^\$\d+(\.\d{2})?$/);
    }
  });

  it('names the primary series with the label it is given, in the legend and the tooltip', () => {
    const days = [point('2026-12-01', 10), point('2026-12-02', 11)];
    const model = buildPriceChart(days, 'Value');
    expect(model.series[0].label).toBe('Value');
    expect(model.hoverSlots[0].values[0].label).toBe('Value');
    expect(buildPriceChart(days).series[0].label).toBe('Non-foil');
  });

  it('formats whole dollars without cents above $100', () => {
    expect(formatUsd(3.5)).toBe('$3.50');
    expect(formatUsd(250)).toBe('$250');
    expect(formatUsd(100)).toBe('$100');
  });

  it('charts a foil-only printing on a domain set by its own prices', () => {
    const model = buildPriceChart([point('2026-08-01', null, 50), point('2026-08-02', null, 60)]);
    expect(model.empty).toBeFalse();
    expect(model.series.map((s) => [s.key, s.label])).toEqual([['usdFoil', 'Foil']]);
    // A missing non-foil price must not drag the axis to $0.
    expect(model.yTicks[0].label).toBe('$50');
  });

  it('formats euros the same way, with the euro sign', () => {
    expect(formatEur(3.5)).toBe('€3.50');
    expect(formatEur(250)).toBe('€250');
  });

  it('adds the UTC year to a day only when asked', () => {
    // 1 Jan 00:00 UTC is still 31 Dec west of UTC; the label must not slip a year.
    expect(formatDay('2026-01-01T00:00:00Z', true)).toContain('2026');
    expect(formatDay('2026-01-01T00:00:00Z')).not.toContain('2026');
  });

  // MtgEngine#556 review: at 200% text the latest value ran past the chart's right edge on a
  // phone. It stays right of the end dot only while it fits there, else it goes inside.
  describe('end label', () => {
    // The last step rises (or falls) into an end that sits mid-plot, with room on both sides.
    const rising = [point('2026-11-01', 0.25), point('2026-11-15', 0.2), point('2026-11-30', 0.22)];
    const falling = [
      point('2026-11-01', 0.2),
      point('2026-11-15', 0.25),
      point('2026-11-30', 0.22),
    ];

    it('sits right of the end dot, on its line, while it fits', () => {
      const s = buildPriceChart(rising, 'Non-foil', 276).series[0];
      expect(s.endLabel).toEqual({
        x: s.end!.x + 8,
        y: s.end!.y + 3,
        anchor: 'start',
        text: '$0.22',
      });
      // At 1.30208…x text "$0.22" is exactly the 50px between the dot's gap and the edge.
      const edge = buildPriceChart(rising, 'Non-foil', 276, 1.3020833333333333).series[0];
      expect(edge.end!.x + 8 + 5 * 0.64 * 12 * 1.3020833333333333).toBe(276);
      expect(edge.endLabel!.anchor).toBe('start');
    });

    it('goes inside, ending at the dot above a rising line, when it would pass the edge', () => {
      expect(buildPriceChart(rising, 'Non-foil', 276, 1.31).series[0].endLabel!.anchor).toBe('end');
      const s = buildPriceChart(rising, 'Non-foil', 276, 2).series[0];
      expect(s.endLabel).toEqual({ x: s.end!.x, y: s.end!.y - 8, anchor: 'end', text: '$0.22' });
    });

    it('goes below the dot when the line falls into it', () => {
      const s = buildPriceChart(falling, 'Non-foil', 276, 2).series[0];
      expect(s.endLabel).toEqual({
        x: s.end!.x,
        y: s.end!.y + 8 + 24,
        anchor: 'end',
        text: '$0.22',
      });
    });

    it('goes below the dot when there is no room above it', () => {
      const s = buildPriceChart(
        [point('2026-11-01', 1), point('2026-11-30', 2)],
        'Non-foil',
        276,
        2,
      ).series[0];
      expect(s.end!.y).toBe(14);
      expect(s.endLabel!.y).toBe(14 + 8 + 24);
    });

    it('goes above the dot when the gap and one line of text fit exactly, and not 3px less', () => {
      const at = (end: number) =>
        buildPriceChart(
          [point('2026-11-01', 100), point('2026-11-15', 0), point('2026-11-30', end)],
          'Non-foil',
          276,
          2,
        ).series[0];
      const fits = at(88);
      expect(fits.end!.y).toBe(8 + 24);
      expect(fits.endLabel!.y).toBe(fits.end!.y - 8);
      const short = at(90);
      expect(short.end!.y).toBe(29);
      expect(short.endLabel!.y).toBe(29 + 8 + 24);
    });

    it('goes above the dot when the line runs flat into it', () => {
      const s = buildPriceChart(
        [point('2026-11-01', 0.25), point('2026-11-15', 0.22), point('2026-11-30', 0.22)],
        'Non-foil',
        276,
        2,
      ).series[0];
      expect(s.endLabel!.y).toBe(s.end!.y - 8);
    });
  });

  describe('width (#336)', () => {
    const month = Array.from({ length: 30 }, (_, i) =>
      point(`2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z`, 1 + i),
    );

    it('takes the caller width as the viewBox width, floored so text never scales below 1:1', () => {
      expect(buildPriceChart(month, 'Non-foil', 300.6).width).toBe(300);
      const model = buildPriceChart(month, 'Non-foil', 300.4);
      expect(model.width).toBe(300);
      expect(model.plot.x + model.plot.w).toBeLessThan(300);
      expect(model.series[0].end!.x).toBe(model.plot.x + model.plot.w);
    });

    it('keeps the 620 default for callers that pass no width', () => {
      expect(buildPriceChart(month).width).toBe(620);
      expect(buildPriceChart([]).width).toBe(620);
    });

    it('never builds narrower than the 240px floor', () => {
      expect(buildPriceChart(month, 'Non-foil', 100).width).toBe(240);
      expect(buildPriceChart(month, 'Non-foil', 241).width).toBe(241);
    });

    it('keeps first, middle and last dates while the plot has room for three', () => {
      const model = buildPriceChart(month, 'Non-foil', 254);
      expect(model.plot.w).toBe(144);
      expect(model.xTicks.map((t) => t.label)).toEqual([
        formatDay(month[0].date),
        formatDay(month[14].date),
        formatDay(month[29].date),
      ]);
    });

    it('drops the middle date when three would touch', () => {
      const model = buildPriceChart(month, 'Non-foil', 253);
      expect(model.xTicks.map((t) => t.label)).toEqual([
        formatDay(month[0].date),
        formatDay(month[29].date),
      ]);
    });
  });
});
