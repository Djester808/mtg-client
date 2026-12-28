import { CollectionCardDto } from '../../models/card.models';
import { movedSince, priceWhenAdded, startingFinish } from './card-modal-price.pipe';

describe('startingFinish', () => {
  it('takes a finish the printing comes in when nothing is held or priced', () => {
    expect(startingFinish(null, ['etched'], null, null)).toBe('etched');
    expect(startingFinish('foil', ['etched'], null, null)).toBe('etched');
    expect(startingFinish(null, [], null, null)).toBe('nonfoil');
    expect(startingFinish(null, null, null, null)).toBe('nonfoil');
  });
});

describe('priceWhenAdded', () => {
  it('prefers the price recorded for the finish over the row-wide one', () => {
    const entry = {
      finishData: { foil: { priceAtAdd: 9 } },
      priceUsdFoilAtAdd: 3,
      priceUsdAtAdd: 2,
    } as unknown as CollectionCardDto;
    expect(priceWhenAdded(entry, 'foil')).toBe(9);
    expect(priceWhenAdded(entry, 'nonfoil')).toBe(2);
    expect(priceWhenAdded(entry, 'etched')).toBeNull();
  });
});

describe('movedSince', () => {
  it('says which way the price went, with no percentage from a zero price', () => {
    expect(movedSince(2, 3)).toEqual({ then: 2, now: 3, diff: 1, percent: 50, direction: 'up' });
    expect(movedSince(2, 1)?.direction).toBe('down');
    expect(movedSince(2, 2)?.direction).toBe('flat');
    expect(movedSince(0, 3)?.percent).toBeNull();
    expect(movedSince(null, 3)).toBeNull();
    expect(movedSince(2, null)).toBeNull();
  });
});
