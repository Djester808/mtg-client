import { markText } from './chart-mark';

describe('Chart mark shares', () => {
  it('distinguishes partial shares from zero and the whole while keeping rounded legend values', () => {
    for (const [value, total, share, text] of [
      [0, 0, 0, '0%'],
      [0, 500, 0, '0%'],
      [1, 500, 0, '<1%'],
      [4, 500, 1, '<1%'],
      [5, 500, 1, '1%'],
      [497, 500, 99, '99%'],
      [199, 200, 100, '>99%'],
      [499, 500, 100, '>99%'],
      [500, 500, 100, '100%'],
    ] as const) {
      const mark = markText('Set', value, total);
      expect(mark.name)
        .withContext(value + ' of ' + total)
        .toBe('Set, ' + value + ', ' + text);
      expect(mark.share)
        .withContext(value + ' of ' + total)
        .toBe(share);
    }
  });
});
