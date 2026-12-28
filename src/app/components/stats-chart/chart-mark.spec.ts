import { markText, openMark } from './chart-mark';

describe('Chart tooltip ownership', () => {
  it('lets the latest mark win even after a late close and a reopen', () => {
    const a = openMark<string>();
    const b = openMark<number>();
    a.set('Blue');
    expect(a()).toBe('Blue');
    b.set(0);
    expect(a()).toBeNull();
    a.set(null);
    expect(b()).toBe(0);
    a.set('Blue');
    expect(b()).toBeNull();
    expect(a()).toBe('Blue');
    a.set(null);
    expect(a()).toBeNull();
  });
});

describe('Chart mark shares', () => {
  it('distinguishes partial shares from zero and the whole', () => {
    for (const [value, total, text] of [
      [0, 0, '0%'],
      [0, 500, '0%'],
      [1, 500, '<1%'],
      [4, 500, '<1%'],
      [5, 500, '1%'],
      [497, 500, '99%'],
      [199, 200, '>99%'],
      [499, 500, '>99%'],
      [500, 500, '100%'],
    ] as const) {
      const mark = markText('Set', value, total);
      expect(mark.name)
        .withContext(value + ' of ' + total)
        .toBe('Set, ' + value + ', ' + text);
    }
  });
});
