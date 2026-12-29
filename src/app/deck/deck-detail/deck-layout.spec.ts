import { CollectionCardDto } from '../../models/card.models';
import { groupPrice, listDropGap, slotCopy } from './deck-layout';

function row(
  prices: { usd?: number | null; usdFoil?: number | null; usdEtched?: number | null },
  quantity: number,
  quantityFoil = 0,
  quantityEtched = 0,
): CollectionCardDto {
  return {
    quantity,
    quantityFoil,
    quantityEtched,
    cardDetails: { prices },
  } as unknown as CollectionCardDto;
}

describe('groupPrice', () => {
  it('prices each copy at its own finish', () => {
    expect(groupPrice([row({ usd: 1, usdFoil: 10, usdEtched: 100 }, 2, 1, 1)])).toEqual({
      price: '$112.00',
      note: '',
    });
  });

  it('marks a price that leaves copies out, and says how many in the note', () => {
    expect(groupPrice([row({ usd: 1.5 }, 1), row({}, 2)])).toEqual({
      price: '$1.50+',
      note: '2 without price',
    });
  });

  it('shows no price, never $0, when none is known', () => {
    expect(groupPrice([row({ usd: null }, 1)])).toEqual({ price: '', note: '1 without price' });
  });

  it('shows a price of zero that is known', () => {
    expect(groupPrice([row({ usd: 0 }, 1)]).price).toBe('$0.00');
  });
});

describe('listDropGap', () => {
  /** `count` rows of 100 x 40 in `columns` equal columns, row by row. */
  const boxes = (count: number, columns: number) =>
    Array.from({ length: count }, (_, i) => {
      const left = (i % columns) * 110;
      const top = Math.floor(i / columns) * 50;
      return { left, top, width: 100, height: 40 };
    });

  it('splits a row of one column by its height', () => {
    const rows = boxes(3, 1);
    expect(listDropGap(rows, 90, 69)).toBe(1);
    expect(listDropGap(rows, 10, 71)).toBe(2);
    expect(listDropGap(rows, 50, 139)).toBe(3);
  });

  it('splits a row of several columns by its width', () => {
    const rows = boxes(7, 3);
    expect(listDropGap(rows, 159, 39)).toBe(1);
    expect(listDropGap(rows, 161, 1)).toBe(2);
  });

  it('keeps to the visual row under the pointer, its end included', () => {
    const rows = boxes(7, 3);
    expect(listDropGap(rows, 300, 20)).toBe(3);
    expect(listDropGap(rows, 10, 70)).toBe(3);
    expect(listDropGap(rows, 300, 70)).toBe(6);
  });

  it('gives the end for the empty place after the last card and below the list', () => {
    const rows = boxes(7, 3);
    expect(listDropGap(rows, 270, 120)).toBe(7);
    expect(listDropGap(rows, 10, 400)).toBe(7);
  });

  it('is not misled by the few pixels a hovered row moves', () => {
    const rows = boxes(3, 1);
    rows[1] = { ...rows[1], left: 3 };
    expect(listDropGap(rows, 90, 60)).toBe(1);
  });

  it('keeps a row still sliding a few pixels low in its visual row', () => {
    const rows = boxes(7, 3);
    rows[1] = { ...rows[1], top: 3 };
    expect(listDropGap(rows, 300, 20)).toBe(3);
  });
});

describe('slotCopy', () => {
  it("counts a row's copies regular first, then foil, then etched", () => {
    const card = row({ usd: 1, usdFoil: 10, usdEtched: 100 }, 1, 1, 1);
    expect([0, 1, 2].map((i) => groupPrice([slotCopy(card, i)]).price)).toEqual([
      '$1.00',
      '$10.00',
      '$100.00',
    ]);
  });
});
