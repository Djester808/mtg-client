import { CollectionCardDto } from '../models/collection.models';
import { CollectionImportPrintingDto } from '../models/collection-import.models';
import { importPrinting, importRow } from './collection-import.spec';
import { addOwnedCounts, recountChoices } from './import-counts';

const none = { nonfoil: 0, foil: 0, etched: 0 };
const card = (scryfallId: string, quantity: number, over: object = {}) =>
  ({ id: scryfallId, scryfallId, quantity, quantityFoil: 0, ...over }) as CollectionCardDto;
const clb = importPrinting('clb', 'clb', '187'),
  m11 = importPrinting('m11', 'm11', '149');

describe('addOwnedCounts', () => {
  const owned = (cards: CollectionCardDto[], row = importRow({})) =>
    addOwnedCounts([clb, m11], row, cards).map((c) => c.owned);

  it('takes each printing’s counts from the row’s board and language, main and English by default', () => {
    expect(owned([card('clb', 2, { quantityFoil: 1 })])).toEqual([
      { nonfoil: 2, foil: 1, etched: 0 },
      none,
    ]);
    const elsewhere = [card('clb', 2, { board: 'side' }), card('m11', 3, { language: 'ja' })];
    expect(owned(elsewhere)).toEqual([none, none]);
    expect(owned(elsewhere, importRow({ board: 'side' }))[0]).toEqual({ ...none, nonfoil: 2 });
    expect(owned(elsewhere, importRow({ language: 'ja' }))[1]).toEqual({ ...none, nonfoil: 3 });
  });

  it('leaves the candidates without counts when the lookup failed', () => {
    expect(addOwnedCounts([clb], importRow({}), null)).toEqual([clb]);
  });
});

describe('recountChoices', () => {
  const fixOf = (...candidates: CollectionImportPrintingDto[]) => ({ name: 'kept', candidates });
  const counted = (p: CollectionImportPrintingDto, nonfoil: number) => ({
    ...p,
    owned: { ...none, nonfoil },
  });

  it('refreshes a fixed name’s printings from the rows, and keeps the rest of the fix', () => {
    const { fixes } = recountChoices(
      [importRow({ line: 4 })],
      new Map([
        [4, fixOf(clb)],
        [9, fixOf(m11)],
      ]),
      new Map(),
      [card('clb', 5), card('m11', 6)],
    );
    expect(fixes.get(4)).toEqual(fixOf(counted(clb, 5)));
    // Line 9 is not in the new preview: it keeps what it had.
    expect(fixes.get(9)).toEqual(fixOf(m11));
  });

  it('takes each choice from the preview’s candidates, else from the fix', () => {
    const { choices } = recountChoices(
      [importRow({ line: 3, candidates: [counted(m11, 8)] }), importRow({ line: 4 })],
      new Map([
        [3, fixOf(clb)],
        [4, fixOf(clb)],
      ]),
      new Map([
        [3, counted(m11, 1)],
        [4, clb],
      ]),
      [card('clb', 5)],
    );
    expect([...choices]).toEqual([
      [3, counted(m11, 8)],
      [4, counted(clb, 5)],
    ]);
  });

  it('drops a choice the new preview no longer offers, or whose line is gone', () => {
    const { choices } = recountChoices(
      [importRow({ line: 3, candidates: [clb] }), importRow({ line: 4 })],
      new Map(),
      new Map([
        [3, m11],
        [4, clb],
        [5, clb],
      ]),
      [],
    );
    expect(choices.size).toBe(0);
  });
});
