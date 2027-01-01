import {
  insightRows,
  presentInsights,
  tileLayout,
  setBreakdown,
  setLayouts,
  splitSegments,
} from './collection-insights.service';
import { tileCaption } from './tile-caption';

const p = (label: string, value: number) => ({ label, value });

describe('insightRows shares', () => {
  it('groups the other sets in the chart and the accessible name', () => {
    const section = { title: 'Sets', tailLabels: 1234, points: [p('Other', 2345)] };
    const [tail] = setBreakdown(section).points;
    expect(tail.label).toBe('1,234 other sets');
    expect(tail.name).toBe('1,234 other sets, 2,345, 100%');
  });

  const points = [p('A', 1), p('B', 3)];
  it('uses collection copies for unsliced points', () => {
    expect(insightRows({ title: 'Types', points }, 10).map((row) => row.result)).toEqual([
      '10%',
      '30%',
    ]);
  });
  it('uses the slice total even when copies are supplied', () => {
    const slices = points.map((point) => ({ ...point, color: 'red' }));
    expect(
      insightRows({ title: 'Colors', points: [], slices }, 10).map((row) => row.result),
    ).toEqual(['25%', '75%']);
  });
});

describe('Insights finish sentence', () => {
  for (const [label, sentence] of [
    ['Nonfoil', 'All 3 are regular.'],
    ['Foil', 'All 3 are foil.'],
    ['Etched', 'All 3 are etched.'],
    ['Unlisted', 'All 3 are unlisted.'],
  ]) {
    it('names the shared finish for ' + label, () => {
      const summary = [{ title: 'Finish', points: [p(label, 3)] }];
      expect(presentInsights(summary, 3, new Date()).sentence).toBe(sentence);
    });
  }
});

describe('Insights set areas', () => {
  it('keeps the count, then its icon where possible, even if the name cannot fit', () => {
    const title = { width: 82, height: 36 };
    const count = { width: 61, height: 18 };
    for (const [width, height, withIcon, expected] of [
      [83, 54, 83, 'full'],
      [82, 54, 83, 'label'],
      [81, 54, 81, 'icon'],
      [81, 54, 82, 'count'],
      [83, 53, 83, 'icon'],
      [82, 53, 83, 'count'],
      [61, 18, 83, 'count'],
      [60, 54, 83, 'empty'],
      [83, 17, 83, 'empty'],
    ] as const) {
      expect(tileCaption({ width, height }, title, count, withIcon))
        .withContext(width + 'x' + height + ', with icon ' + withIcon)
        .toBe(expected);
    }
  });
  it('takes the short title only where the long one does not fit', () => {
    const area = { width: 60, height: 54 };
    const title = { width: 110, height: 18 };
    const count = { width: 40, height: 18 };
    expect(tileCaption(area, title, count, 0, { width: 30, height: 18 })).toBe('short');
    expect(tileCaption(area, title, count, 0, { width: 61, height: 18 })).toBe('icon');
    expect(tileCaption(area, { width: 60, height: 18 }, count, 0, count)).toBe('full');
  });

  it('gives up a money tile amount before its name, and a set tile neither', () => {
    const area = { width: 60, height: 40 };
    const title = { width: 50, height: 18 };
    const tall = { width: 40, height: 30 };
    const wide = { width: 70, height: 18 };
    expect(tileCaption(area, title, tall, 0, undefined, true)).toBe('name');
    expect(tileCaption(area, title, wide, 0, undefined, true)).toBe('name');
    expect(tileCaption(area, wide, tall, 0, title, true)).toBe('short-name');
    expect(tileCaption(area, wide, wide, 0, undefined, true)).toBe('empty');
    expect(tileCaption(area, title, tall, 0)).toBe('icon');
  });

  for (const [size, lengths] of [
    [1, [1]],
    [2, [2, 2]],
    // The last of each is the stacked map: four rows at most.
    [3, [3, 3]],
    [4, [4, 4]],
    [5, [5, 4, 4]],
    [9, [9, 8, 7, 6, 5, 4, 4]],
    [30, [9, 8, 7, 6, 5, 4, 4]],
  ] as const) {
    it('folds ' + size + ' money groups, never to fewer than three beside the rest', () => {
      const points = Array.from({ length: size }, (_, i) => ({
        ...p('G' + i, size - i),
        key: 'G' + i,
        tail: false,
        name: 'G' + i,
      }));
      const rest = (folded: typeof points) => ({
        ...p('Rest', folded.length),
        key: 'Rest',
        tail: true,
        name: 'Rest',
      });
      const model = { bars: false, total: 1, tailCount: 0, points, rest };
      const layouts = setLayouts(model, 1);
      expect(layouts.map((l) => l.length)).toEqual([...lengths]);
      // Up to four groups have nothing to fold: their maps hold the groups themselves.
      for (const layout of size > 4 ? layouts.slice(points.length > 9 ? 0 : 1) : []) {
        const last = layout[layout.length - 1];
        expect(last.label).toBe('Rest');
        expect(last.value).toBe(size - layout.length + 1);
      }
    });
  }

  it('never folds three money groups into a rest', () => {
    const points = [54, 40, 6].map((value, i) => ({
      ...p('G' + i, value),
      key: 'G' + i,
      tail: false,
      name: 'G' + i,
    }));
    const rest = () => ({ ...p('Rest', 46), key: 'Rest', tail: true, name: '' });
    const layouts = setLayouts({ bars: false, total: 100, tailCount: 0, points, rest }, 1);
    expect(layouts.map((l) => l.map((t) => t.label))).toEqual([
      ['G0', 'G1', 'G2'],
      ['G0', 'G1', 'G2'],
    ]);
  });

  it('stacks three money groups, each across the whole width, as the last map', () => {
    const points = [97, 2, 1].map((value, i) => ({
      ...p('G' + i, value),
      key: 'G' + i,
      tail: false,
      name: 'G' + i,
    }));
    const rest = () => ({ ...p('Rest', 3), key: 'Rest', tail: true, name: '' });
    const layouts = setLayouts({ bars: false, total: 100, tailCount: 0, points, rest }, 1);
    const stacked = layouts[layouts.length - 1];
    expect(stacked.map((t) => [t.label, t.w])).toEqual([
      ['G0', 100],
      ['G1', 100],
      ['G2', 100],
    ]);
    // The small ones keep the height the lower tile of two has: room for a name and its amount.
    for (const lower of stacked.slice(1)) expect(lower.h / stacked[0].h).toBeCloseTo(0.45, 9);
  });

  it('offers a last money map of three groups and the rest, each across the whole width', () => {
    const points = [69, 11, 7, 7, 6].map((value, i) => ({
      ...p('G' + i, value),
      key: 'G' + i,
      tail: false,
      name: 'G' + i,
    }));
    const rest = () => ({ ...p('Rest', 13), key: 'Rest', tail: true, name: '' });
    const layouts = setLayouts({ bars: false, total: 100, tailCount: 0, points, rest }, 1);
    const rows = layouts[layouts.length - 1];
    expect(rows.map((t) => [t.label, t.w])).toEqual([
      ['G0', 100],
      ['G1', 100],
      ['G2', 100],
      ['Rest', 100],
    ]);
    // Four rows are thinner than two: at 0.75 of the leader's each holds a name and its amount.
    for (const row of rows.slice(1)) expect(row.h / rows[0].h).toBeCloseTo(0.75, 9);
  });

  it('keeps a large rest no taller than the leader, so that it does not squeeze the rows', () => {
    const points = [40, 13, 12, 11, 10].map((value, i) => ({
      ...p('G' + i, value),
      key: 'G' + i,
      tail: false,
      name: 'G' + i,
    }));
    const rest = () => ({ ...p('Rest', 63), key: 'Rest', tail: true, name: '' });
    const layouts = setLayouts({ bars: false, total: 100, tailCount: 0, points, rest }, 1);
    const rows = layouts[layouts.length - 1];
    expect(rows[3].label).toBe('Rest');
    expect(rows[3].h).toBeCloseTo(rows[0].h, 9);
  });

  it('stacks two money groups with the lower one high enough for its words', () => {
    const points = [95, 5].map((value, i) => ({
      ...p('G' + i, value),
      key: 'G' + i,
      tail: false,
      name: 'G' + i,
    }));
    const rest = () => ({ ...p('Rest', 5), key: 'Rest', tail: true, name: '' });
    const layouts = setLayouts({ bars: false, total: 100, tailCount: 0, points, rest }, 1);
    const [leader, lower] = layouts[layouts.length - 1];
    expect([leader.label, leader.w, lower.label, lower.w]).toEqual(['G0', 100, 'G1', 100]);
    // Of a 300px map, 93px: a name with its amount takes 83px at 200% text.
    expect(lower.h / leader.h).toBeCloseTo(0.45, 9);
  });

  it('gives a tile its floor area in place of its value', () => {
    const [dear, cheap] = tileLayout([
      { ...p('Dear', 92), area: 92 },
      { ...p('Cheap', 1), area: 8 },
    ]);
    expect((dear.w * dear.h) / 10000).toBeCloseTo(0.92, 9);
    expect((cheap.w * cheap.h) / 10000).toBeCloseTo(0.08, 9);
  });

  it('leaves caption room for the large sets at the measured chart aspect ratio', () => {
    const five = [164, 98, 71, 66, 12];
    const mixed = [74, 57, 51, 46, 44, 35, 31, 28, 22, 18, 56];
    function sizes(values: number[], width: number, height: number, count: number) {
      const points = values.map((value, i) => p(String(i), value));
      return tileLayout(points, width / height)
        .slice(0, count)
        .map(({ w, h }) => [Math.floor((w * width) / 100), Math.floor((h * height) / 100)]);
    }
    // The old landscape split left only 73px for Bloomburrow on a phone.
    expect(sizes(five, 309, 300, 3)).toEqual([
      [196, 187],
      [196, 112],
      [112, 142],
    ]);
    expect(sizes(five, 470, 300, 4)).toEqual([
      [187, 300],
      [163, 205],
      [118, 205],
      [239, 94],
    ]);
    expect(sizes(mixed, 470, 300, 6)).toEqual([
      [133, 169],
      [133, 130],
      [143, 108],
      [143, 97],
      [143, 93],
      [102, 104],
    ]);
  });
  for (const size of [1, 5, 150]) {
    it('partitions the whole rectangle in input order for ' + size + ' entries', () => {
      const points = Array.from({ length: size }, (_, i) => p(String(i), size - i));
      const boxes = tileLayout(points);
      expect(boxes.map((b) => b.label)).toEqual(points.map((b) => b.label));
      const total = (size * (size + 1)) / 2;
      boxes.forEach(({ x, y, w, h }, i) => {
        expect((w * h) / 10000).toBeCloseTo(points[i].value / total, 9);
        expect(Math.min(x, y, w, h)).toBeGreaterThanOrEqual(0);
        expect(Math.max(x + w, y + h)).toBeLessThanOrEqual(100.000001);
        expect(
          boxes
            .slice(0, i)
            .some(
              (b) => Math.min(x + w - b.x, b.x + b.w - x, y + h - b.y, b.y + b.h - y) > 0.000001,
            ),
        ).toBeFalse();
      });
    });
  }
  it('returns no rectangles without entries', () => {
    expect(tileLayout([])).toEqual([]);
  });

  for (const [last, label] of [
    ['D', '3 other sets'],
    ['Unknown', '2 other sets'],
  ]) {
    it('folds just ' + last + ' into an existing tail as ' + label, () => {
      const points = [p('A', 9), p('B', 8), p('C', 7), p(last, 2), p('Other', 4)];
      const layouts = setLayouts(setBreakdown({ title: 'Sets', tailLabels: 2, points }), 1);
      expect(layouts.map((l) => l.length)).toEqual([5, 4]);
      expect(layouts[1]?.[3]).toEqual(jasmine.objectContaining({ label, value: 6 }));
    });
  }

  it('counts only the known set when starting a tail with Unknown', () => {
    const points = [p('A', 9), p('B', 8), p('C', 7), p('D', 2), p('Unknown', 1)];
    const layouts = setLayouts(setBreakdown({ title: 'Sets', points }), 1);
    expect(layouts.map((l) => l.length)).toEqual([5, 4]);
    expect(layouts[1][3]).toEqual(jasmine.objectContaining({ label: '1 other set', value: 3 }));
  });

  for (const [tailLabels, value, label, bars] of [
    [19, 400, '19 other sets', false],
    [1, 401, '1 other set', true],
    [undefined, 401, 'Other sets', true],
  ] as const) {
    it('names ' + label + ' at ' + value + ' copies and switches above 40%', () => {
      const result = setBreakdown(
        {
          title: 'Sets',
          tailLabels,
          points: [p('Unknown', 100), p('Other', value), p('MH3', 900 - value)],
        },
        1000,
        () => 'Modern Horizons 3',
      );
      expect(result.bars).toBe(bars);
      expect(result.points.map((b) => [b.label, b.setCode])).toEqual([
        ['Modern Horizons 3', 'MH3'],
        ['Unknown', undefined],
        [label, undefined],
      ]);
      expect(result.points[2].name).toBe(label + ', ' + value + ', 40%');
    });
  }
  it('uses the point sum without copies, leaves codes readable and skips incomplete points', () => {
    const result = setBreakdown(
      { title: 'Sets', points: [p('ABC', 2), p('Other', 3), p('BAD', 0)] },
      undefined,
    );
    expect(result.bars).toBeTrue();
    expect(result.points[1]).toEqual(jasmine.objectContaining({ color: 'var(--chart-neutral)' }));
    expect(result.points.map((b) => b.name)).toEqual(['ABC, 2, 40%', 'Other sets, 3, 60%']);
    expect(setBreakdown({}, undefined).points).toEqual([]);
  });
});

describe('Insights split bars', () => {
  it('looks up finishes in registry order, distinguishing below 1% from exactly 1%', () => {
    const result = splitSegments(
      { title: 'Finish', points: [p('Etched', 9), p('Foil', 10), p('Nonfoil', 981)] },
      1000,
    );
    expect(result.map((s) => [s.name, s.color])).toEqual([
      ['Regular, 981, 98%', 'var(--chart-common)'],
      ['Foil, 10, 1%', 'var(--chart-foil)'],
      ['Etched, 9, <1%', 'var(--chart-etched)'],
    ]);
  });
  it('orders every rarity, recognizes older title case and uses the sum without copies', () => {
    const labels = ['Common', 'Uncommon', 'Rare', 'Mythic', 'Special', 'Bonus', 'Unknown'];
    const result = splitSegments(
      {
        title: 'Rarity',
        points: ['Unknown', 'bonus', 'special', 'mythic', 'Rare', 'uncommon', 'common'].map((l) =>
          p(l, 2),
        ),
      },
      undefined,
    );
    expect(result.map((s) => s.name)).toEqual(labels.map((l) => l + ', 2, 14%'));
    expect(result.map((s) => s.color)).toEqual(
      labels.map((label) => 'var(--chart-' + label.toLowerCase() + ')'),
    );
    expect(splitSegments({ title: 'Rarity' }, undefined)).toEqual([]);
  });
});

describe('Insights money rankings', () => {
  const title = 'Movers since added';
  const gains = [10, 8, 7, 5, 3, 1].map((n) => p('G' + n, n));
  const losses = [12, 9, 6, 4, 2, 1].map((n) => p('L' + n, -n));
  it('returns empty rankings when the server omits points, gains and losses', () => {
    const { charts } = presentInsights([{ title }, { title: 'Most valuable' }], 2, new Date());
    expect(charts.map((chart) => [chart.title, chart.points])).toEqual([
      ['Movers since added', []],
      ['Most valuable', []],
    ]);
  });

  for (const [source, input, expected] of [
    [
      'legacy points with room on both sides',
      { points: [p('up', 1), p('flat', 0), p('down', -1)] },
      [1, -1],
    ],
    [
      'legacy points',
      { points: [...losses, p('unchanged', 0), ...gains].reverse() },
      [10, 8, 7, 5, 3, -2, -4, -6, -9, -12],
    ],
    [
      'both rankings',
      { gains, losses, points: [p('ignore', 500)] },
      [10, 8, 7, 5, 3, -2, -4, -6, -9, -12],
    ],
    ['gains alone', { gains, points: losses }, [10, 8, 7, 5, 3]],
    ['losses alone', { losses: [...losses].reverse(), points: gains }, [-12, -9, -6, -4, -2]],
    ['empty rankings', { gains: [], losses: [], points: gains }, []],
  ] satisfies [
    string,
    { points: ReturnType<typeof p>[]; gains?: typeof gains; losses?: typeof losses },
    number[],
  ][]) {
    it('keeps the five largest changes of each sign from ' + source, () => {
      const section = { title, ...input };
      const before = structuredClone(section);
      const [chart] = presentInsights([section], 10, new Date()).charts;
      expect(chart.points.map((point) => point.value)).toEqual([...expected]);
      expect(chart.max).toBe(Math.max(1, ...expected.map(Math.abs)));
      expect(section).toEqual(before);
    });
  }
});
