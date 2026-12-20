import { CollectionCardDto, PrintingDto } from '../../models/card.models';
import { CollectionPrintingOptions } from './collection-printing-options';

function row(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'row-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...overrides,
  };
}

function withSet(setCode: string): CollectionCardDto['cardDetails'] {
  return { setCode } as CollectionCardDto['cardDetails'];
}

function printing(overrides: Partial<PrintingDto> = {}): PrintingDto {
  return {
    scryfallId: 'scry-1',
    setCode: 'neo',
    setName: 'Kamigawa: Neon Dynasty',
    collectorNumber: '12',
    imageUriSmall: null,
    imageUriNormal: null,
    imageUriLarge: null,
    imageUriNormalBack: null,
    oracleText: null,
    flavorText: null,
    artist: null,
    manaCost: null,
    ...overrides,
  };
}

describe('CollectionPrintingOptions', () => {
  let options: CollectionPrintingOptions;

  beforeEach(() => {
    options = new CollectionPrintingOptions();
  });

  describe('a card that is not grouped', () => {
    it('offers the owned printing, labelled with its set and collector number', () => {
      const card = row({ scryfallId: 'scry-b' });
      const printings = [
        printing({ scryfallId: 'scry-a', setCode: 'lea', collectorNumber: '1' }),
        printing({ scryfallId: 'scry-b', setCode: 'neo', collectorNumber: '12' }),
      ];

      expect(options.forTile(card, undefined, printings)).toEqual([
        { value: 'scry-b', label: 'NEO #12', title: 'Kamigawa: Neon Dynasty', iconCode: 'neo' },
      ]);
    });

    it('offers only the owned printing, not the other printings of the card', () => {
      const printings = [printing({ scryfallId: 'other' }), printing({ scryfallId: 'scry-1' })];

      expect(options.forTile(row(), undefined, printings).length).toBe(1);
    });

    it('falls back to the set code on the row while printings have not loaded', () => {
      const card = row({ cardDetails: withSet('lea') });

      expect(options.forTile(card, undefined, null)).toEqual([
        { value: 'scry-1', label: 'LEA', title: 'LEA', iconCode: 'lea' },
      ]);
    });

    it('falls back to the set code when the owned printing is not in the loaded list', () => {
      const card = row({ cardDetails: withSet('lea') });

      expect(options.forTile(card, undefined, [printing({ scryfallId: 'other' })])).toEqual([
        { value: 'scry-1', label: 'LEA', title: 'LEA', iconCode: 'lea' },
      ]);
    });

    it('keys a row that pins no printing by its own id', () => {
      const card = row({ id: 'unpinned', scryfallId: null, cardDetails: withSet('lea') });

      expect(options.forTile(card, undefined, [printing()])).toEqual([
        { value: 'unpinned', label: 'LEA', title: 'LEA', iconCode: 'lea' },
      ]);
    });

    it('offers nothing when neither a printing nor a set code is known', () => {
      expect(options.forTile(row(), undefined, null)).toEqual([]);
    });
  });

  describe('a grouped card', () => {
    const rows = [
      row({ id: 'r1', scryfallId: 'scry-a', quantity: 2, quantityFoil: 1, quantityEtched: 1 }),
      row({ id: 'r2', scryfallId: 'scry-b', quantity: 3 }),
    ];
    const printings = [
      printing({ scryfallId: 'scry-a', setCode: 'neo', collectorNumber: '12' }),
      printing({ scryfallId: 'scry-b', setCode: 'lea', collectorNumber: '1' }),
      printing({ scryfallId: 'unowned', setCode: 'khm', collectorNumber: '9' }),
    ];

    it('offers one choice per owned row, keyed by the row and showing its copy count', () => {
      const result = options.forTile(rows[0], rows, printings);

      expect(result.map((o) => o.value)).toEqual(['r1', 'r2']);
      expect(result.map((o) => o.label)).toEqual(['NEO #12 ×4', 'LEA #1 ×3']);
    });

    it('counts normal, foil and etched copies together and treats a missing etched count as zero', () => {
      const group = [
        row({ id: 'a', scryfallId: 'scry-a', quantity: 1, quantityFoil: 2 }),
        row({ id: 'b', scryfallId: 'scry-a', quantity: 5 }),
      ];

      const result = options.forTile(group[0], group, printings);

      expect(result.map((o) => o.label)).toEqual(['NEO #12 ×3', 'NEO #12 ×5']);
    });

    it('labels a row without a known printing from its set code, or a placeholder without one', () => {
      const result = options.forTile(
        rows[0],
        [
          row({ id: 'r1', scryfallId: null, cardDetails: withSet('lea'), quantity: 2 }),
          row({ id: 'r2', scryfallId: null, cardDetails: null, quantity: 1 }),
        ],
        null,
      );

      expect(result.map((o) => o.label)).toEqual(['LEA ×2', '··· ×1']);
      expect(result.map((o) => o.value)).toEqual(['r1', 'r2']);
    });

    it('shows no copy count when the group holds a single row', () => {
      const only = [row({ id: 'r1', scryfallId: 'scry-a', quantity: 4 })];

      expect(options.forTile(only[0], only, printings)[0]).toEqual({
        value: 'r1',
        label: 'NEO #12',
        title: 'Kamigawa: Neon Dynasty',
        iconCode: 'neo',
      });
    });
  });

  describe('repeated reads', () => {
    it('returns the same options while the rows and printings are unchanged', () => {
      const card = row();
      const printings = [printing()];

      const first = options.forTile(card, undefined, printings);

      expect(options.forTile(card, undefined, printings)).toBe(first);
    });

    it('returns the same options for a group while its rows and printings are unchanged', () => {
      const rows = [row({ id: 'r1' }), row({ id: 'r2', scryfallId: 'scry-2' })];
      const printings = [printing()];

      const first = options.forTile(rows[0], rows, printings);

      expect(options.forTile(rows[1], rows, printings)).toBe(first);
    });

    it('refreshes the options when the printings arrive', () => {
      const card = row({ cardDetails: withSet('neo') });

      const before = options.forTile(card, undefined, null);
      const after = options.forTile(card, undefined, [printing()]);

      expect(before[0].label).toBe('NEO');
      expect(after[0].label).toBe('NEO #12');
    });

    it('refreshes a group when the printings arrive, then keeps the refreshed options', () => {
      const rows = [row({ id: 'r1' }), row({ id: 'r2', scryfallId: null })];
      const loaded = [printing()];

      const before = options.forTile(rows[0], rows, null);
      const after = options.forTile(rows[0], rows, loaded);

      expect(before.map((o) => o.label)).toEqual(['··· ×1', '··· ×1']);
      expect(after.map((o) => o.label)).toEqual(['NEO #12 ×1', '··· ×1']);
      expect(options.forTile(rows[0], rows, loaded)).toBe(after);
    });

    it('does not reuse a single card’s options for the group that holds it', () => {
      const card = row({ cardDetails: withSet('neo') });
      const group = [card, row({ id: 'r2', scryfallId: null })];

      const single = options.forTile(card, undefined, null);
      const grouped = options.forTile(card, group, null);

      expect(single.length).toBe(1);
      expect(grouped.length).toBe(2);
    });
  });
});
