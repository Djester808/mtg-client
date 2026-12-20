import {
  CARD_FINISHES,
  FinishCounts,
  addableFinishes,
  finishInfo,
  finishQuantity,
  finishSplit,
  ownedFinishes,
  withFinishQuantity,
} from './card-finishes';

const row = (quantity: number, quantityFoil: number, quantityEtched?: number): FinishCounts => ({
  quantity,
  quantityFoil,
  quantityEtched,
});

describe('card finishes', () => {
  it('lists regular, foil and etched in that order, each with one label and glyph', () => {
    expect(CARD_FINISHES.map((f) => [f.value, f.label, f.short, f.glyph])).toEqual([
      ['nonfoil', 'Regular', 'regular', null],
      ['foil', 'Foil', 'foil', '✦'],
      ['etched', 'Etched', 'etched', '◆'],
    ]);
  });

  it('looks a finish up by its value', () => {
    expect(finishInfo('foil').label).toBe('Foil');
    expect(finishInfo('etched').glyph).toBe('◆');
    expect(finishInfo('nonfoil').label).toBe('Regular');
  });

  it('reads each finish from its own count', () => {
    const r = row(2, 3, 4);
    expect(CARD_FINISHES.map((f) => finishQuantity(r, f.value))).toEqual([2, 3, 4]);
  });

  it('reads a missing etched count as zero', () => {
    expect(finishQuantity(row(1, 1), 'etched')).toBe(0);
  });

  it('sets one finish on a copy and leaves the row it was given alone', () => {
    const r = row(1, 2, 3);
    const out = withFinishQuantity(r, 'foil', 7);
    expect(out).toEqual(row(1, 7, 3));
    expect(out).not.toBe(r);
    expect(r).toEqual(row(1, 2, 3));
  });

  it('sets regular and etched through their own keys', () => {
    expect(withFinishQuantity(row(1, 2, 3), 'nonfoil', 9)).toEqual(row(9, 2, 3));
    expect(withFinishQuantity(row(1, 2), 'etched', 5)).toEqual(row(1, 2, 5));
  });

  it('keeps the fields a row carries besides its counts', () => {
    const r = { id: 'a', ...row(1, 0) };
    expect(withFinishQuantity(r, 'foil', 1)).toEqual({ id: 'a', ...row(1, 1) });
  });

  it('lists only the finishes with copies, in registry order', () => {
    expect(ownedFinishes(row(0, 0, 0))).toEqual([]);
    expect(ownedFinishes(row(0, 1))).toEqual(['foil']);
    expect(ownedFinishes(row(0, 2, 1))).toEqual(['foil', 'etched']);
    expect(ownedFinishes(row(1, 0, 1))).toEqual(['nonfoil', 'etched']);
  });

  it('offers only the finishes the printing comes in that are not owned yet', () => {
    expect(addableFinishes(row(1, 0), { finishes: ['nonfoil', 'foil'] })).toEqual(['foil']);
    expect(addableFinishes(row(0, 0), { finishes: ['foil', 'nonfoil'] })).toEqual([
      'nonfoil',
      'foil',
    ]);
    expect(addableFinishes(row(1, 1), { finishes: ['nonfoil', 'foil'] })).toEqual([]);
  });

  it('offers every unowned finish while the printing does not say which it has', () => {
    expect(addableFinishes(row(0, 1), {})).toEqual(['nonfoil', 'etched']);
    expect(addableFinishes(row(0, 0), null)).toEqual(['nonfoil', 'foil', 'etched']);
  });

  it('spells the split of no copies as an empty string', () => {
    expect(finishSplit(row(0, 0, 0))).toBe('');
  });

  it('spells the split of one finish without a separator', () => {
    expect(finishSplit(row(0, 0, 2))).toBe('2 etched');
  });

  it('spells the split of three finishes in registry order', () => {
    expect(finishSplit(row(2, 1, 2))).toBe('2 regular · 1 foil · 2 etched');
  });
});
