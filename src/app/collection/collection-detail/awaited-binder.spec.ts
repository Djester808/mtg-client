import { awaitedBinder } from './awaited-binder';

const row = {
  id: 'c-1',
  name: 'Trades',
  description: 'Ask first.',
  coverUri: 'cover.jpg',
  cardCount: 480,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

describe('A binder on its way (MtgEngine#1194)', () => {
  it('carries what the list row says, so the header keeps its room', () => {
    const binder = awaitedBinder('c-1', row);

    expect([binder.name, binder.description, binder.coverUri]).toEqual([
      'Trades',
      'Ask first.',
      'cover.jpg',
    ]);
    // Every copy counts as priced: a second meta line would be a guess.
    expect(binder.pageData!.valuation).toEqual({ copies: 480, priced: 480, value: 0 });
    expect(binder.pageData!.totalRows).toBe(480);
  });

  it('keeps the usual room with no row: "Loading…", no description, no cards', () => {
    const binder = awaitedBinder('c-2');

    expect([binder.id, binder.name, binder.description, binder.coverUri]).toEqual([
      'c-2',
      'Loading…',
      null,
      null,
    ]);
    expect(binder.pageData!.valuation.copies).toBe(0);
  });
});
