import { CollectionCardDto } from '../../models/card.models';
import { groupPrice, slotCopy } from './deck-layout';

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
    expect(groupPrice([row({ usd: 1, usdFoil: 10, usdEtched: 100 }, 2, 1, 1)])).toBe('$112.00');
  });

  it('says how many copies have no price', () => {
    expect(groupPrice([row({ usd: 1.5 }, 1), row({}, 2)])).toBe('$1.50 · 2 without price');
  });

  it('says no price, never $0, when none is known', () => {
    expect(groupPrice([row({ usd: null }, 1)])).toBe('no price');
  });

  it('shows a price of zero that is known', () => {
    expect(groupPrice([row({ usd: 0 }, 1)])).toBe('$0.00');
  });
});

describe('slotCopy', () => {
  it("counts a row's copies regular first, then foil, then etched", () => {
    const card = row({ usd: 1, usdFoil: 10, usdEtched: 100 }, 1, 1, 1);
    expect([0, 1, 2].map((i) => groupPrice([slotCopy(card, i)]))).toEqual([
      '$1.00',
      '$10.00',
      '$100.00',
    ]);
  });
});
