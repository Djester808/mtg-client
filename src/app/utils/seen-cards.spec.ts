import { HttpErrorResponse } from '@angular/common/http';
import { CollectionCardDto } from '../models/collection.models';
import { isStaleSelection, moveFailure, seenCards } from './seen-cards';

const CHANGED = 'Some cards changed. Reload and try again.';
const GONE = 'One or more selected cards are no longer in this collection.';
const failed = (status: number, detail?: string) =>
  new HttpErrorResponse({ status, error: detail === undefined ? null : { detail } });

describe('seenCards', () => {
  const row = (id: string, over: object = {}) =>
    ({ id, quantity: 2, quantityFoil: 3, quantityEtched: 4, ...over }) as CollectionCardDto;

  it('sends each selected row’s board and counts, in the order of the ids', () => {
    const rows = [
      row('a', { board: 'side' }),
      row('b', { board: 'maybe' }),
      row('c', { board: 'commander' }),
      row('d'),
    ];
    expect(seenCards(['d', 'c', 'b', 'a'], rows).map((s) => s.board)).toEqual([
      'main',
      'main',
      'maybe',
      'side',
    ]);
    expect(seenCards(['a'], rows)).toEqual([
      { board: 'side', quantity: 2, quantityFoil: 3, quantityEtched: 4 },
    ]);
  });

  it('sends nothing seen for an id with no row', () => {
    expect(seenCards(['gone'], [])).toEqual([
      { board: 'main', quantity: 0, quantityFoil: 0, quantityEtched: 0 },
    ]);
  });
});

describe('a refused bulk change', () => {
  const stale: [number, string | undefined, boolean][] = [
    [409, CHANGED, true],
    [404, GONE, true],
    [409, GONE, false],
    [404, CHANGED, false],
    [400, CHANGED, false],
    [400, GONE, false],
    [409, 'Other.', false],
    [409, undefined, false],
  ];
  for (const [status, detail, expected] of stale) {
    it(`is ${expected ? '' : 'not '}out of date for ${status} “${detail}”`, () => {
      expect(isStaleSelection(failed(status, detail))).toBe(expected);
    });
  }

  it('is not out of date for an error that is not an answer', () => {
    expect(isStaleSelection({ status: 409, error: { detail: CHANGED } })).toBeFalse();
  });

  it('tells the store both binders, the reason, and stale only when it is', () => {
    expect(moveFailure('a', 'b', failed(409, CHANGED))).toEqual({
      collectionId: 'a',
      targetCollectionId: 'b',
      error: CHANGED,
      stale: true,
    });
    expect(moveFailure('a', 'b', failed(500, 'Broke.'))).toEqual({
      collectionId: 'a',
      targetCollectionId: 'b',
      error: 'Broke.',
    });
  });
});
