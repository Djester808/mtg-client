import { CollectionDto } from '../../models/card.models';
import { CollectionState } from './collection.reducer';
import { selectCollectionListView, selectCollectionQueryNotice } from './collection.selectors';

// The list page shows exactly one of four states. The rule that matters: an error replaces
// the empty state only when nothing is on screen, and a retry keeps the error panel up
// instead of flashing back to a spinner or to "no collections".
describe('selectCollectionListView', () => {
  const col: CollectionDto = {
    id: 'a',
    name: 'a',
    description: null,
    coverUri: null,
    cardCount: 0,
    createdAt: '',
    updatedAt: '',
  };
  const view = (collections: CollectionDto[], loading: boolean, error: { status: number } | null) =>
    selectCollectionListView.projector(collections, loading, error);

  it('shows the spinner on a first load with nothing on screen', () => {
    expect(view([], true, null)).toBe('loading');
  });

  it('keeps the error panel up while a retry is in flight', () => {
    expect(view([], true, { status: 0 })).toBe('failed');
  });

  it('keeps the grid, not a spinner, while reloading after a failed refresh', () => {
    expect(view([col], true, { status: 0 })).toBe('ready');
  });

  it('keeps the grid while a refresh is in flight', () => {
    expect(view([col], true, null)).toBe('ready');
  });

  it('keeps the grid when a refresh fails with collections on screen', () => {
    expect(view([col], false, { status: 503 })).toBe('ready');
  });

  it('says empty only when a load succeeded with no collections', () => {
    expect(view([], false, null)).toBe('empty');
  });
});

describe('selectCollectionQueryNotice', () => {
  const notice = (id: string, queryNotice: { id: string; message: string } | null) =>
    selectCollectionQueryNotice(id).projector({ queryNotice } as CollectionState);

  it("gives this collection's refused-query reason", () => {
    expect(notice('col-1', { id: 'col-1', message: 'Wait 3 seconds.' })).toBe('Wait 3 seconds.');
  });

  it("gives nothing for another collection's", () => {
    expect(notice('col-2', { id: 'col-1', message: 'Wait 3 seconds.' })).toBe('');
  });

  it('gives nothing when no query was refused', () => {
    expect(notice('col-1', null)).toBe('');
  });
});
