import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { CollectionCardDto } from '../../models/card.models';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionCopiesService } from './collection-copies.service';

function row(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'r1',
    oracleId: 'o1',
    scryfallId: 's1',
    quantity: 2,
    quantityFoil: 1,
    quantityEtched: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...overrides,
  };
}

describe('CollectionCopiesService', () => {
  let service: CollectionCopiesService;
  let dispatch: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideMockStore()] });
    service = TestBed.inject(CollectionCopiesService);
    dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
  });

  type UpdateRequest = Parameters<typeof CollectionActions.updateCard>[0]['request'];
  const update = (request: UpdateRequest, before: Partial<CollectionCardDto> = {}) =>
    CollectionActions.updateCard({
      row: row(before),
      collectionId: 'c1',
      cardId: 'r1',
      request,
    });
  const remove = (quantity: number) =>
    CollectionActions.removeCard({
      row: row({ quantity, quantityFoil: 0, quantityEtched: 1 - quantity }),
      collectionId: 'c1',
      cardId: 'r1',
    });

  it('adds a normal copy and leaves etched out of the request', () => {
    service.adjustCopies('c1', row({ quantityEtched: 3 }), 'normal', 1);
    expect(dispatch).toHaveBeenCalledOnceWith(
      update({ quantity: 3, quantityFoil: 1 }, { quantityEtched: 3 }),
    );
  });

  it('takes away a foil copy and keeps the normal count', () => {
    service.adjustCopies('c1', row(), 'foil', -1);
    expect(dispatch).toHaveBeenCalledOnceWith(update({ quantity: 2, quantityFoil: 0 }));
  });

  it('sends every count when the etched count changes', () => {
    service.adjustCopies('c1', row({ quantityEtched: 1 }), 'etched', 1);
    expect(dispatch).toHaveBeenCalledOnceWith(
      update({ quantity: 2, quantityFoil: 1, quantityEtched: 2 }, { quantityEtched: 1 }),
    );
  });

  it('counts a row with no etched field as holding no etched copies', () => {
    service.adjustCopies('c1', row({ quantityEtched: undefined }), 'etched', 1);
    expect(dispatch).toHaveBeenCalledOnceWith(
      update({ quantity: 2, quantityFoil: 1, quantityEtched: 1 }, { quantityEtched: undefined }),
    );
  });

  it('removes the row when its last copy of any finish goes', () => {
    service.adjustCopies(
      'c1',
      row({ quantity: 0, quantityFoil: 0, quantityEtched: 1 }),
      'etched',
      -1,
    );
    service.adjustCopies('c1', row({ quantity: 1, quantityFoil: 0 }), 'normal', -1);
    expect(dispatch.calls.allArgs()).toEqual([[remove(0)], [remove(1)]]);
  });

  it('keeps the row while an etched copy is left', () => {
    service.adjustCopies(
      'c1',
      row({ quantity: 1, quantityFoil: 0, quantityEtched: 1 }),
      'normal',
      -1,
    );
    expect(dispatch).toHaveBeenCalledOnceWith(
      update({ quantity: 0, quantityFoil: 0 }, { quantity: 1, quantityFoil: 0, quantityEtched: 1 }),
    );
  });

  it('keeps the row while copies of other finishes outnumber the etched ones', () => {
    service.adjustCopies(
      'c1',
      row({ quantity: 2, quantityFoil: 0, quantityEtched: 1 }),
      'normal',
      -1,
    );
    expect(dispatch).toHaveBeenCalledOnceWith(
      update({ quantity: 1, quantityFoil: 0 }, { quantity: 2, quantityFoil: 0, quantityEtched: 1 }),
    );
  });

  it('does nothing when the finish has no copy to take away', () => {
    service.adjustCopies('c1', row({ quantityFoil: 0 }), 'foil', -1);
    service.adjustCopies('c1', row({ quantityEtched: undefined }), 'etched', -1);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
