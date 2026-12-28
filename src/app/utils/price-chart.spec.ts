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
    // The first date borrows the price gutter until the plot reaches 288px at double text.
    for (const [width, start, end] of [
      [254, 2, 246],
      [396, 2, 388],
      [397, 101, 389],
      [398, 101, 390],
      [780, 101, 772],
    ]) {
      const chart = buildPriceChart(days, 'Value', width, 2, 310);
      expect(chart.xTicks)
        .withContext(`${width}px`)
        .toEqual([
          { pos: start, anchor: 'start', label: formatDay(days[0].date) },
          { pos: end, anchor: 'end', label: formatDay(days[2].date) },
        ]);
      expect(chart.plot.x).toBe(101);
      expect(chart.plot.y).toBe(24);
      expect(chart.plot.h).toBe(238);
      expect(chart.height).toBe(310);
      expect(chart.yTicks[0].label).toBe('$1,700');
      expect(chart.series[0].areaPath).toBeNull();
      expect(chart.series[0].endLabel).toBeNull();
    }
  });

  it('leaves every line unlabelled in collection mode even when two finishes coincide', () => {
    const days = [point('2026-11-01', 1, 3), point('2026-11-02', 2, 2)];
    const chart = buildPriceChart(days, 'Value', 375, 1, 300);
    expect(chart.series.map((s) => [s.path, s.endLabel])).toEqual([
      ['M47.00,276.00 L367.00,144.00', null],
      ['M47.00,12.00 L367.00,144.00', null],
    ]);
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

  it('groups thousands, as the axis beside the chart does', () => {
    expect(formatUsd(999.4)).toBe('$999');
    expect(formatUsd(12480.5)).toBe('$12,481');
    expect(formatEur(1943)).toBe('€1,943');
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

    it('uses the gutter above a rising line or below a falling line when the label no longer fits', () => {
      expect(buildPriceChart(rising, 'Non-foil', 276, 1.31).series[0].endLabel!.anchor).toBe('end');
      for (const days of [rising, falling]) {
        const { end, endLabel } = buildPriceChart(days, 'Non-foil', 276, 2).series[0];
        expect(endLabel).toEqual({
          x: 274,
          y: end!.y + (days === rising ? -14 : 32),
          anchor: 'end',
          text: '$0.22',
        });
      }
    });

    it('keeps the full card plot without reserving space below a label drawn above it', () => {
      const days = [point('2026-11-01', 2), point('2026-11-02', 1), point('2026-11-03', 1)];
      const normal = buildPriceChart(days, 'Non-foil', 375);
      expect(normal.height).toBe(190);
      expect(normal.series[0].path).toBe('M52.00,14.00 L184.50,164.00 L317.00,164.00');

      const large = buildPriceChart(days, 'Non-foil', 375, 2);
      expect(large.height).toBe(230);
      expect(large.series[0].path).toBe('M85.00,38.00 L201.00,188.00 L317.00,188.00');
      expect(large.series[0].endLabel?.y).toBe(174);
    });

    it('keeps the label above a plateau when the preceding rise ends at its left edge', () => {
      const days = [
        point('2026-11-01', 1),
        point('2026-11-02', 1.63),
        point('2026-11-09', 2),
        point('2026-11-10', 2),
      ];
      // At 395px the rise ends at x=309. Recomputing that endpoint can round it above the plot.
      for (const width of [394, 395, 396]) {
        const { endLabel } = buildPriceChart(days, 'Non-foil', width, 2).series[0];
        expect(endLabel?.y).withContext(`${width}px`).toBe(24);
      }
    });

    it('clears the entire price axis only when the bold value reaches into its gutter', () => {
      const days = [point('2026-11-01', 99999), point('2026-11-02', 100000)];
      // At 295px the left edge of "$100,000" just touches the plot edge at x=167.
      for (const [width, y, height] of [
        [294, 227.875, 271.625],
        [295, 22.5, 226.125],
        [296, 22.5, 226.125],
      ]) {
        const chart = buildPriceChart(days, 'Non-foil', width, 1.875);
        expect(chart.series[0].endLabel?.y).withContext(`${width}px`).toBe(y);
        expect(chart.height).withContext(`${width}px`).toBe(height);
      }
    });

    it('clears an earlier peak under the label even when the final step rises', () => {
      const days = [
        point('2026-11-01', 1),
        point('2026-11-28', 3),
        point('2026-11-29', 1),
        point('2026-11-30', 2),
      ];
      const { endLabel, points } = buildPriceChart(days, 'Non-foil', 276, 2).series[0];
      expect(endLabel!.y + 6).toBeLessThan(points[1].y);
    });
  });

  it('keeps both end dates apart and drops only a crowded middle date', () => {
    const days = [28, 29, 30].map((d, i) => point('2026-11-' + d, 12479.5 + i / 2));
    for (const width of [240, 276, 331, 370, 548]) {
      const { xTicks } = buildPriceChart(days, 'Non-foil', width, 2);
      expect(xTicks.map((t) => t.label)).toEqual(
        (width === 548 ? days : [days[0], days[2]]).map((d) => formatDay(d.date)),
      );
      // DejaVu Sans at 24px measures 85px for Nov 28 through Nov 30.
      const left = xTicks.map(
        (t) => t.pos - (t.anchor === 'start' ? 0 : t.anchor === 'end' ? 85 : 42.5),
      );
      expect(left[0]).toBeGreaterThanOrEqual(0);
      for (let i = 1; i < left.length; i++) expect(left[i]).toBeGreaterThan(left[i - 1] + 85);
      expect(left[left.length - 1] + 85).toBeLessThanOrEqual(width);
    }
  });

  it('shifts the first card date only while the plot is narrower than one enlarged date', () => {
    const days = [point('2026-11-01', 1760), point('2026-11-02', 2063)];
    for (const [width, first, last] of [
      [254, 100, 196],
      [255, 101, 197],
      [256, 101, 198],
    ]) {
      const { xTicks } = buildPriceChart(days, 'Non-foil', width, 2);
      expect(xTicks.map((t) => t.pos))
        .withContext(`${width}px`)
        .toEqual([first, last]);
    }
  });

  it('keeps a middle date only when it clears the last date by at least 48px', () => {
    const days = [point('2026-11-01', 1), point('2026-11-04', 2), point('2026-11-05', 3)];
    for (const [width, positions] of [
      [298, [52, 240]], // 47px
      [302, [52, 196, 244]], // 48px
      [306, [52, 199, 248]], // 49px
    ] as const) {
      const { xTicks } = buildPriceChart(days, 'Non-foil', width);
      expect(xTicks.map((t) => t.pos))
        .withContext(`${width}px`)
        .toEqual([...positions]);
    }
  });

  it('uses actual date positions for a missing run of days', () => {
    const days = [1, 2, 30].map((d) => point('2026-11-' + String(d).padStart(2, '0'), 100));
    const { xTicks } = buildPriceChart(days, 'Non-foil', 548, 2);
    expect(xTicks.map((t) => t.label)).toEqual([formatDay(days[0].date), formatDay(days[2].date)]);
  });

  for (const [start, last, text, width] of [
    [99, 101, '$101', 67],
    [101, 99, '$99.00', 93],
    [0.2, 0.2, '$0.20', 76],
    [12479.5, 12480.5, '$12,481', 110],
  ] as const) {
    it(`keeps ${text} clear of the line, dot and axes at double text from ${start}`, () => {
      const days = [point('2026-11-29', start), point('2026-11-30', last)];
      for (const size of [240, 276, 331, 548]) {
        const chart = buildPriceChart(days, 'Non-foil', size, 2);
        const {
          points: [a, b],
          endLabel,
        } = chart.series[0];
        const label = endLabel!;
        expect(label.text).toBe(text);
        // DejaVu Sans bold at 24px, including the descenders below the baseline.
        const left = label.anchor === 'start' ? label.x : label.x - width;
        const right = left + width,
          top = label.y - 22,
          bottom = label.y + 6;
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(size);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(bottom).toBeLessThanOrEqual(chart.height - 32);
        expect(
          chart.yTicks.some(
            (t) => left < chart.plot.x - 8 && top < t.pos + 9 && bottom > t.pos - 19,
          ),
        ).toBeFalse();
        expect(left > b.x + 5 || bottom < b.y - 5 || top > b.y + 5).toBeTrue();
        if (left <= b.x) {
          const y = a.y + ((b.y - a.y) * Math.max(0, left - a.x)) / (b.x - a.x);
          expect(bottom < Math.min(y, b.y) || top > Math.max(y, b.y)).toBeTrue();
        }
      }
    });
  }

  it('stacks all three finishes at the low point and leaves room for dates below the last', () => {
    const days = [point('2026-11-01', 1, 3, 2), point('2026-11-02', 1, 1, 1)];
    const chart = buildPriceChart(days, 'Non-foil', 375);
    expect(chart.series.map((s) => s.endLabel?.y)).toEqual([167, 182, 197]);
    expect(chart.height).toBe(225);
  });

  describe('two finishes (#774)', () => {
    const pair = (usd: number[], foil: number[]) =>
      usd.map((value, i) => point('2026-11-0' + (1 + i), value, foil[i]));

    for (const [name, days] of [
      ['end at one price', pair([1, 2], [1.5, 2])],
      ['end close together', pair([2.9, 8.73], [1, 9.21])],
      ['both end low', pair([9, 1], [8, 1.05])],
    ] as const) {
      it(`writes both values apart, the higher one on top, when they ${name}`, () => {
        for (const width of [276, 331, 608])
          for (const scale of [1, 1.6, 2]) {
            const chart = buildPriceChart(days, 'Non-foil', width, scale);
            const [upper, lower] = [...chart.series]
              .sort((a, b) => a.end!.y - b.end!.y)
              .map((s) => s.endLabel!);
            const where = `${width} at ${scale}`;
            // One line of the label, ascender to descender.
            expect(lower.y - upper.y)
              .withContext(where)
              .toBeGreaterThanOrEqual(14.4 * scale);
            // Above the dates, whose caps reach one font size over their baseline.
            expect(lower.y + 3 * scale)
              .withContext(where)
              .toBeLessThan(chart.height - 10 - 12 * scale + 0.01);
          }
      });
    }

    it('moves only overlapping labels when one finish stops a day early, in either order', () => {
      const first = point('2026-11-01', 1, 3);
      const early = point('2026-11-04', 2);
      const late = point('2026-11-05', null, 2);
      const days = [first, early, late];
      const reversed = [first, point(early.date, null, 2), point(late.date, 2)];
      // At 623px the right edge of the start label and left edge of the end label meet at x=537.
      for (const [width, foilLast, plainLast] of [
        [619, [119, 149], [99, 129]], // 1px overlap
        [623, [119, 145], [99, 119]],
        [627, [119, 145], [99, 119]], // 1px gap
      ] as const) {
        const baselines = (points: PricePointDto[]) =>
          buildPriceChart(points, 'Non-foil', width, 2).series.map((s) => s.endLabel!.y);
        expect(baselines(days))
          .withContext(`foil last, ${width}px`)
          .toEqual([...foilLast]);
        expect(baselines(reversed))
          .withContext(`plain last, ${width}px`)
          .toEqual([...plainLast]);
      }
    });

    it('moves a lower label only when the baselines are less than 18px apart at 125%', () => {
      for (const [foil, y] of [
        [6.19, 106.4],
        [6.2, 105.5],
        [6.21, 105.5],
      ]) {
        const chart = buildPriceChart(pair([1, 5], [9, foil]), 'Non-foil', 375, 1.25);
        expect(chart.series[0].endLabel?.y).withContext(`foil $${foil}`).toBe(y);
      }
    });

    it('keeps a label it moved down under its own line', () => {
      const days = pair([2.9, 8.73], [1, 9.21]);
      const { endLabel, points } = buildPriceChart(days, 'Non-foil', 331, 2).series[0];
      // The lower value moved under the foil label, so its top has to clear the line's end too.
      expect(endLabel!.y - 22).toBeGreaterThan(points[1].y);
    });

    it('leaves the first finish where it was when the second makes the chart taller', () => {
      const days = pair([1, 9, 9], [9, 9, 1]);
      const alone = buildPriceChart(
        days.map((d) => ({ ...d, usdFoil: null })),
        'Non-foil',
        276,
        2,
      );
      const both = buildPriceChart(days, 'Non-foil', 276, 2);
      expect(both.height).toBeGreaterThan(alone.height);
      expect(both.series[0].path).toBe(alone.series[0].path);
      expect(both.series[0].endLabel).toEqual(alone.series[0].endLabel);
      // The gridlines and the hover dots are placed afterwards, and must still sit on the line.
      expect(both.yTicks).toEqual(alone.yTicks);
      expect(both.hoverSlots.map((s) => s.values[0].y)).toEqual(
        both.series[0].points.map((p) => p.y),
      );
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
