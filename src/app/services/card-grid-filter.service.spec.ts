import { CollectionQueryState } from './collection-query-state';
import { CardGridFilterService, CardGroupMode } from './card-grid-filter.service';
import { CardFilters, CardFilterState, EMPTY_FILTER } from '../models/card-filters';
import { CollectionCardDto, CardType, ManaColor } from '../models/card.models';

function card(over: Partial<CollectionCardDto> = {}, details: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    oracleId: 'o1',
    scryfallId: 's1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    ...over,
    cardDetails:
      details === null
        ? null
        : ({
            name: 'Card',
            colorIdentity: [],
            cardTypes: [],
            manaValue: 0,
            setCode: 'aaa',
            ...details,
          } as never),
  } as CollectionCardDto;
}

function state(over: Partial<CardFilterState> = {}): CardFilterState {
  return { ...EMPTY_FILTER, ...over };
}

/** Section labels in order — what a grid's headings read as. */
function labels(svc: CardGridFilterService, cards: CollectionCardDto[], mode: CardGroupMode) {
  return svc.sections(cards, mode).map((s) => s.label);
}

describe('CardGridFilterService', () => {
  let svc: CardGridFilterService;
  beforeEach(() => (svc = new CardGridFilterService()));

  it('changes deck results and the binder request when just the mode changes', () => {
    const f = new CardFilters();
    const queries = new CollectionQueryState();
    const rows = [card({}, { name: 'The Chief Warg', colorIdentity: ['B', 'G'] })];
    f.toggleColor('G');
    const request = () => queries.from(f.toState(), false);
    expect(svc.apply(rows, f.toState())).toEqual(rows);
    expect(request()).toEqual(jasmine.objectContaining({ colors: ['G'], colorMode: 'includes' }));
    f.colorMode = 'only';
    expect(svc.apply(rows, f.toState())).toEqual([]);
    f.toggleColor('R');
    f.toggleColor('B');
    expect(svc.apply(rows, f.toState())).toEqual(rows);
    f.colorMode = 'exactly';
    expect(svc.apply(rows, f.toState())).toEqual([]);
    expect(request()).toEqual(jasmine.objectContaining({ colorMode: 'exactly' }));
    f.clearFilters();
    expect(JSON.stringify(request())).not.toContain('colorMode');
    f.toggleColor('B');
    expect(svc.apply(rows, f.toState())).toEqual(rows);
  });

  it('treats a missing color identity as colorless', () => {
    const row = card({}, { colorIdentity: undefined });
    expect(svc.matches(row, state({ colorMode: 'only', colors: new Set(['C']) }))).toBeTrue();
    expect(svc.matches(row, state({ colorMode: 'includes', colors: new Set(['G']) }))).toBeFalse();
  });

  it('sorts and groups etched-only rows by the etched price', () => {
    const etched = card(
      { id: 'etched', quantity: 0, quantityEtched: 1 },
      { prices: { usd: 50, usdFoil: 30, usdEtched: 2 } },
    );
    const normal = card({ id: 'normal' }, { prices: { usd: 10 } });
    expect(svc.apply([normal, etched], state({ sort: 'price' })).map((r) => r.id)).toEqual([
      'etched',
      'normal',
    ]);
    expect(svc.sections([etched], 'price')[0].label).not.toBe('Unpriced');
    expect(svc.sections([etched], 'price')[0].label).toBe(
      svc.sections([card({}, { prices: { usd: 2 } })], 'price')[0].label,
    );
  });

  it('filters independent finish conditions and tags on the same owned finish', () => {
    const rows = [
      card({
        condition: 'NM',
        tags: ['Normal'],
        quantity: 1,
        quantityEtched: 2,
        finishData: {
          nonfoil: { condition: 'NM', tags: ['Normal'], addedAt: null, priceAtAdd: null },
          etched: { condition: 'LP', tags: ['Etched'], addedAt: null, priceAtAdd: null },
        },
      }),
    ];
    expect(svc.apply(rows, state({ finish: 'etched', condition: 'LP', tag: 'Etched' }))).toEqual(
      rows,
    );
    expect(svc.apply(rows, state({ condition: 'NM', tag: 'Etched' }))).toEqual([]);
  });
  it('matches a condition on any finish the row owns, and never on a finish it has none of', () => {
    const row = card({
      quantity: 1,
      quantityFoil: 0,
      finishData: {
        nonfoil: { condition: 'NM', tags: [], addedAt: null, priceAtAdd: null },
        foil: { condition: 'LP', tags: [], addedAt: null, priceAtAdd: null },
      },
    });
    expect(svc.matches(row, state({ condition: 'NM' }))).toBeTrue();
    // The foil finish's data is left from copies since removed: no foil copy, no LP match.
    expect(svc.matches(row, state({ condition: 'LP' }))).toBeFalse();
  });
  it('supports anchored regular expressions and leaves malformed patterns visible as no matches', () => {
    const rows = [card({}, { name: 'Sol Ring' }), card({ id: 'second' }, { name: 'Solar Ring' })];
    expect(svc.apply(rows, state({ query: '^Sol Ring$', regex: true })).map((c) => c.id)).toEqual([
      'r1',
    ]);
    expect(svc.apply(rows, state({ query: '[', regex: true }))).toEqual([]);
  });
  it('filters owned metadata and invalidates its memo when metadata filters change', () => {
    const rows = [
      card({ id: 'a', quantity: 2, language: 'ja', condition: 'NM', tags: ['Trade'] }),
      card({ id: 'b', quantity: 1, quantityFoil: 1, language: 'en', condition: 'LP', tags: [] }),
    ];
    expect(
      svc
        .apply(
          rows,
          state({
            language: 'ja',
            condition: 'NM',
            tag: 'trade',
            finish: 'nonfoil',
            duplicatesOnly: true,
          }),
        )
        .map((c) => c.id),
    ).toEqual(['a']);
    expect(svc.apply(rows, state({ finish: 'foil' })).map((c) => c.id)).toEqual(['b']);
    expect(
      svc.matches(card({}, { name: 'Sol Ring' }), state({ query: 'sol', matchCase: true })),
    ).toBeFalse();
    expect(
      svc.matches(card({}, { name: 'Sol Ring' }), state({ query: 'Ring', matchWord: true })),
    ).toBeTrue();
    expect(
      svc.matches(card({}, { name: 'Sol Ring' }), state({ query: 'Rin', matchWord: true })),
    ).toBeFalse();
  });
  it('sorts quantity and addition date, and offers price and acquisition-month groups', () => {
    const rows = [
      card({ id: 'a', quantity: 1, addedAt: '2026-10-01' }, { name: 'Alpha', prices: { usd: 12 } }),
      card({ id: 'b', quantity: 3, addedAt: '2026-09-01' }, { name: 'Beta', prices: { usd: 2 } }),
    ];
    expect(svc.apply(rows, state({ sort: 'quantity', sortDir: 'desc' })).map((c) => c.id)).toEqual([
      'b',
      'a',
    ]);
    expect(svc.apply(rows, state({ sort: 'added' })).map((c) => c.id)).toEqual(['b', 'a']);
    expect(svc.sections(rows, 'month').length).toBe(2);
    expect(svc.sections(rows, 'price').length).toBe(2);
  });
  it('matches everything when no filter is set', () => {
    expect(svc.matches(card(), state())).toBeTrue();
  });

  it('filters by name and by oracle id', () => {
    const c = card({ oracleId: 'abc-123' }, { name: 'Llanowar Elves' });
    expect(svc.matches(c, state({ query: 'llanowar' }))).toBeTrue();
    expect(svc.matches(c, state({ query: 'ABC-1' }))).toBeTrue();
    expect(svc.matches(c, state({ query: 'goblin' }))).toBeFalse();
  });

  it('treats multicolor as a cardinality question, not a membership one', () => {
    const mono = card({}, { colorIdentity: ['G'] });
    const gold = card({}, { colorIdentity: ['G', 'W'] });
    const s = state({ colors: new Set(['M']) });
    expect(svc.matches(mono, s)).toBeFalse();
    expect(svc.matches(gold, s)).toBeTrue();
  });

  it('treats colorless as identity-empty', () => {
    const s = state({ colors: new Set(['C']) });
    expect(svc.matches(card({}, { colorIdentity: [] }), s)).toBeTrue();
    expect(svc.matches(card({}, { colorIdentity: ['U'] }), s)).toBeFalse();
  });

  // Replaces an earlier test named "matches any selected color, not all of them", which
  // pinned the behaviour this filter was reported for: picking Red listed every Boros,
  // Grixis and five-colour card that merely contained red. The rule is now "within these
  // colours" — see utils/color-filter.ts, which owns it for every screen.
  it('matches only cards whose whole identity fits inside the selection', () => {
    const s = state({ colors: new Set(['R', 'G']) });
    expect(svc.matches(card({}, { colorIdentity: ['G'] }), s)).toBeTrue();
    expect(svc.matches(card({}, { colorIdentity: ['R', 'G'] }), s)).toBeTrue();
    // The regression: red *and something you did not ask for*.
    expect(svc.matches(card({}, { colorIdentity: ['R', 'U'] }), s)).toBeFalse();
    expect(svc.matches(card({}, { colorIdentity: ['U'] }), s)).toBeFalse();
  });

  it('a single colour means mono-coloured, not "contains that colour"', () => {
    const s = state({ colors: new Set(['R']) });
    expect(svc.matches(card({}, { colorIdentity: ['R'] }), s)).toBeTrue();
    expect(svc.matches(card({}, { colorIdentity: ['R', 'W'] }), s)).toBeFalse();
    expect(svc.matches(card({}, { colorIdentity: ['W', 'U', 'B', 'R', 'G'] }), s)).toBeFalse();
    // Colourless is its own pip, so it does not ride along with a colour selection.
    expect(svc.matches(card({}, { colorIdentity: [] }), s)).toBeFalse();
  });

  it('matches any selected type', () => {
    const s = state({ types: new Set(['Creature']) });
    expect(svc.matches(card({}, { cardTypes: ['Creature'] }), s)).toBeTrue();
    expect(svc.matches(card({}, { cardTypes: ['Instant'] }), s)).toBeFalse();
  });

  it('matches any selected rarity, and never a printing with none recorded', () => {
    const s = state({ rarities: new Set(['rare', 'mythic']) });
    expect(svc.matches(card({}, { rarity: 'mythic' }), s)).toBeTrue();
    expect(svc.matches(card({}, { rarity: 'common' }), s)).toBeFalse();
    expect(svc.matches(card({}, { rarity: null }), s)).toBeFalse();
  });

  it('re-runs the filter when only the rarity changes', () => {
    const cards = [card({}, { rarity: 'rare' })];
    const first = svc.apply(cards, state());
    expect(svc.apply(cards, state({ rarities: new Set(['rare']) }))).not.toBe(first);
  });

  for (const [cmc, expected] of Object.entries({ '6': [6], '7+': [7, 14], '6+': [6, 7, 14] })) {
    it('matches mana value ' + cmc, () =>
      expect(
        [5, 6, 7, 14].filter((manaValue) => svc.matches(card({}, { manaValue }), state({ cmc }))),
      ).toEqual(expected),
    );
  }
  it('treats 6+ as an open-ended CMC band', () => {
    expect(svc.matches(card({}, { manaValue: 7 }), state({ cmc: '6+' }))).toBeTrue();
    expect(svc.matches(card({}, { manaValue: 5 }), state({ cmc: '6+' }))).toBeFalse();
    expect(svc.matches(card({}, { manaValue: 0 }), state({ cmc: '0' }))).toBeTrue();
  });

  it('leaves a land out of mana value 0 only when asked to, and out of no other value', () => {
    const rows = [
      card({ id: 'land' }, { cardTypes: [CardType.Land] }),
      card({ id: 'rock' }, { cardTypes: [CardType.Artifact] }),
    ];
    const ids = (over: Partial<CardFilterState>) => svc.apply(rows, state(over)).map((c) => c.id);
    expect(ids({ cmc: '0' })).toEqual(['land', 'rock']);
    expect(ids({ cmc: '0', landsOffCurve: true })).toEqual(['rock']);
    expect(ids({ landsOffCurve: true })).toEqual(['land', 'rock']);
    const costly = card({}, { cardTypes: [CardType.Land], manaValue: 2 });
    expect(svc.matches(costly, state({ cmc: '2', landsOffCurve: true }))).toBeTrue();
  });

  it('filters by set, case-insensitively', () => {
    const c = card({}, { setCode: 'DBL' });
    expect(svc.matches(c, state({ set: 'dbl' }))).toBeTrue();
    expect(svc.matches(c, state({ set: 'vow' }))).toBeFalse();
  });

  // ---- apply -----------------------------------------------------

  it('sorts by name, and honours direction', () => {
    const cards = [card({ id: 'b' }, { name: 'Beta' }), card({ id: 'a' }, { name: 'Alpha' })];
    expect(svc.apply(cards, state()).map((c) => c.id)).toEqual(['a', 'b']);
    expect(svc.apply(cards, state({ sortDir: 'desc' })).map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('sorts by cmc and falls back to name within a cost', () => {
    const cards = [
      card({ id: 'x' }, { name: 'Zed', manaValue: 1 }),
      card({ id: 'y' }, { name: 'Ann', manaValue: 1 }),
      card({ id: 'z' }, { name: 'Mid', manaValue: 0 }),
    ];
    expect(svc.apply(cards, state({ sort: 'cmc' })).map((c) => c.id)).toEqual(['z', 'y', 'x']);
  });

  it('memoizes on cards identity and state, and rebuilds when either changes', () => {
    const cards = [card()];
    const first = svc.apply(cards, state());
    expect(svc.apply(cards, state())).toBe(first);
    expect(svc.apply(cards, state({ sortDir: 'desc' }))).not.toBe(first);
  });

  it("does not mutate the caller's array while sorting", () => {
    const cards = [card({ id: 'b' }, { name: 'Beta' }), card({ id: 'a' }, { name: 'Alpha' })];
    svc.apply(cards, state());
    expect(cards.map((c) => c.id)).toEqual(['b', 'a']);
  });

  // ---- group -----------------------------------------------------

  it('folds copies of one card across sets into a single row with summed totals', () => {
    const cards = [
      card({ id: 'r1', scryfallId: 'a', quantity: 1 }),
      card({ id: 'r2', scryfallId: 'b', quantity: 2, quantityFoil: 1 }),
    ];
    const { rows, members } = svc.group(cards, new Map());
    expect(rows.length).toBe(1);
    expect(rows[0].quantity).toBe(3);
    expect(rows[0].quantityFoil).toBe(1);
    expect(members.get('o1')!.length).toBe(2);
  });

  it('keeps the original row object when a card has only one printing', () => {
    // Identity matters: trackBy keys on it, so a copy would churn the tile's DOM.
    const only = card();
    expect(svc.group([only], new Map()).rows[0]).toBe(only);
  });

  it('displays the chosen member without changing the totals', () => {
    const cards = [
      card({ id: 'r1', scryfallId: 'a', quantity: 1 }),
      card({ id: 'r2', scryfallId: 'b', quantity: 2 }),
    ];
    const picked = svc.group(cards, new Map([['o1', 'r2']])).rows[0];
    expect(picked.id).toBe('r2');
    expect(picked.quantity).toBe(3);
  });

  it('groups unrelated cards separately', () => {
    const cards = [card({ id: 'r1' }), card({ id: 'r2', oracleId: 'o2' })];
    expect(svc.group(cards, new Map()).rows.length).toBe(2);
  });

  it('rebuilds when the display choice changes', () => {
    const cards = [card({ id: 'r1', scryfallId: 'a' }), card({ id: 'r2', scryfallId: 'b' })];
    const first = svc.group(cards, new Map());
    expect(svc.group(cards, new Map())).toBe(first);
    expect(svc.group(cards, new Map([['o1', 'r2']]))).not.toBe(first);
  });

  // ---- totals ----------------------------------------------------

  it('reports totals only for cards that are actually grouped', () => {
    const cards = [
      card({ id: 'r1', scryfallId: 'a', quantity: 1, quantityEtched: 2 }),
      card({ id: 'r2', scryfallId: 'b', quantity: 2, quantityFoil: 3, quantityEtched: 4 }),
    ];
    const { members } = svc.group(cards, new Map());
    expect(svc.totals(members, 'o1')).toEqual({ quantity: 3, quantityFoil: 3, quantityEtched: 6 });

    const single = svc.group([card()], new Map());
    expect(svc.totals(single.members, 'o1')).toBeNull();
  });

  // ---- sections --------------------------------------------------

  const creature = (over: Partial<CollectionCardDto>, details: Record<string, unknown> = {}) =>
    card(over, { cardTypes: [CardType.Creature], ...details });
  const land = (over: Partial<CollectionCardDto>, details: Record<string, unknown> = {}) =>
    card(over, { cardTypes: [CardType.Land], ...details });

  it('buckets by mana value, keeps 7+ open-ended, and puts lands last', () => {
    const cards = [
      land({ id: 'l' }, { name: 'Forest' }),
      creature({ id: 'a' }, { name: 'Big', manaValue: 9 }),
      creature({ id: 'b' }, { name: 'Small', manaValue: 1 }),
      creature({ id: 'c' }, { name: 'Also six', manaValue: 6 }),
    ];
    expect(labels(svc, cards, 'cmc')).toEqual([
      'Mana value 1',
      'Mana value 6',
      'Mana value 7+',
      'Lands',
    ]);
    // A land's mana value never puts it in a CMC bucket, even though it has one.
    expect(
      svc
        .sections(cards, 'cmc')
        .slice(1, 3)
        .map((g) => [g.key, g.cards[0].id]),
    ).toEqual([
      ['cmc-6', 'c'],
      ['cmc-7+', 'a'],
    ]);
    expect(svc.sections(cards, 'cmc')[3].cards.map((c) => c.id)).toEqual(['l']);
  });

  it('sorts within a CMC bucket by cost then name', () => {
    const cards = [
      creature({ id: 'z' }, { name: 'Zed', manaValue: 1 }),
      creature({ id: 'a' }, { name: 'Ann', manaValue: 1 }),
    ];
    expect(svc.sections(cards, 'cmc')[0].cards.map((c) => c.id)).toEqual(['a', 'z']);
  });

  it('totals a section by copies owned, not by rows', () => {
    const cards = [creature({ id: 'a', quantity: 2, quantityFoil: 1 }, { manaValue: 1 })];
    expect(svc.sections(cards, 'cmc')[0].totalCount).toBe(3);
  });

  it('puts every card under one heading in name mode, sorted', () => {
    const cards = [card({ id: 'b' }, { name: 'Beta' }), card({ id: 'a' }, { name: 'Alpha' })];
    const [only] = svc.sections(cards, 'name');
    expect(only.label).toBe('All Cards');
    expect(only.cards.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('orders type sections by the deck-list convention and sweeps the rest into Other', () => {
    const cards = [
      land({ id: 'l' }),
      creature({ id: 'c' }),
      card({ id: 'x' }, { cardTypes: [] }),
      card({ id: 'i' }, { cardTypes: [CardType.Instant] }),
    ];
    expect(labels(svc, cards, 'type')).toEqual(['Creatures', 'Instants', 'Lands', 'Other']);
  });

  it('pluralises a type ending in -y correctly', () => {
    // Every other type pluralises with a bare 's', which is why "Sorcerys" survived.
    const cards = [card({ id: 's' }, { cardTypes: [CardType.Sorcery] })];
    expect(labels(svc, cards, 'type')).toEqual(['Sorceries']);
  });

  it('splits creatures, non-creatures and lands, and a land creature counts as a land', () => {
    const cards = [
      card({ id: 'dryad' }, { cardTypes: [CardType.Land, CardType.Creature] }),
      creature({ id: 'c' }),
      card({ id: 'i' }, { cardTypes: [CardType.Instant] }),
    ];
    const sections = svc.sections(cards, 'creature-split');
    expect(sections.map((s) => s.label)).toEqual(['Creatures', 'Non-Creatures', 'Lands']);
    expect(sections[0].cards.map((c) => c.id)).toEqual(['c']);
    expect(sections[2].cards.map((c) => c.id)).toEqual(['dryad']);
  });

  it('groups by the first subtype and sorts Other last', () => {
    const cards = [
      card({ id: 'a' }, { subtypes: ['Zombie'] }),
      card({ id: 'b' }, { subtypes: [] }),
      card({ id: 'c' }, { subtypes: ['Elf', 'Druid'] }),
    ];
    expect(labels(svc, cards, 'subtype')).toEqual(['Elf', 'Zombie', 'Other']);
  });

  it('groups by cast colour from the mana cost, in WUBRG order', () => {
    const cards = [
      card({ id: 'g' }, { manaCost: '{G}' }),
      card({ id: 'w' }, { manaCost: '{W}{W}' }),
      card({ id: 'gold' }, { manaCost: '{W}{U}' }),
      card({ id: 'c' }, { manaCost: '{2}' }),
    ];
    expect(labels(svc, cards, 'color')).toEqual(['White', 'Green', 'Multicolor', 'Colorless']);
  });

  it('groups by colour identity, which differs from cast colour', () => {
    // No coloured pips, but a green identity — the two modes disagree on purpose.
    const cards = [card({ id: 'a' }, { manaCost: '{2}', colorIdentity: [ManaColor.Green] })];
    expect(labels(svc, cards, 'color')).toEqual(['Colorless']);
    expect(labels(svc, cards, 'color-identity')).toEqual(['Green']);
  });

  it('orders rarity by scarcity and appends anything unrecognised', () => {
    const cards = [
      card({ id: 'a' }, { rarity: 'common' }),
      card({ id: 'b' }, { rarity: 'mythic' }),
      card({ id: 'c' }, { rarity: 'promo' }),
    ];
    expect(labels(svc, cards, 'rarity')).toEqual(['Mythic Rare', 'Common', 'promo']);
  });

  it('groups by artist and by set, alphabetically', () => {
    const cards = [
      card({ id: 'a' }, { artist: 'Rebecca Guay', setCode: 'zen' }),
      card({ id: 'b' }, { artist: 'John Avon', setCode: 'ala' }),
    ];
    expect(labels(svc, cards, 'artist')).toEqual(['John Avon', 'Rebecca Guay']);
    expect(labels(svc, cards, 'set')).toEqual(['ALA', 'ZEN']);
  });

  it('memoizes sections on cards identity and mode', () => {
    const cards = [creature({ id: 'a' }, { manaValue: 1 })];
    const first = svc.sections(cards, 'cmc');
    expect(svc.sections(cards, 'cmc')).toBe(first);
    expect(svc.sections(cards, 'type')).not.toBe(first);
    expect(svc.sections([...cards], 'cmc')).not.toBe(first);
  });

  it("does not mutate the caller's array while sectioning", () => {
    const cards = [card({ id: 'b' }, { name: 'Beta' }), card({ id: 'a' }, { name: 'Alpha' })];
    svc.sections(cards, 'name');
    expect(cards.map((c) => c.id)).toEqual(['b', 'a']);
  });
  // ---- facetsPresent -------------------------------------------------

  describe('facetsPresent', () => {
    it('reports a colour when any card identity includes it, not only mono cards', () => {
      // 'Within these colours' means neither pip matches a Boros-only pool on its own.
      // Testing that way would hide both and leave the R+W combination unreachable.
      const f = svc.facetsPresent([card({}, { colorIdentity: [ManaColor.Red, ManaColor.White] })]);
      expect(f.colors.has('R')).toBeTrue();
      expect(f.colors.has('W')).toBeTrue();
      expect(f.colors.has('U')).toBeFalse();
    });

    it('counts the pseudo-pips by cardinality', () => {
      const mono = svc.facetsPresent([card({}, { colorIdentity: [ManaColor.Red] })]);
      expect(mono.colors.has('M')).toBeFalse();
      expect(mono.colors.has('C')).toBeFalse();

      const gold = svc.facetsPresent([
        card({}, { colorIdentity: [ManaColor.Red, ManaColor.White] }),
      ]);
      expect(gold.colors.has('M')).toBeTrue();

      const artifact = svc.facetsPresent([card({}, { colorIdentity: [] })]);
      expect(artifact.colors.has('C')).toBeTrue();
    });

    it('reports the types and rarities present', () => {
      const f = svc.facetsPresent([
        card({ id: 'a' }, { cardTypes: [CardType.Creature], rarity: 'rare' }),
        card({ id: 'b' }, { cardTypes: [CardType.Land], rarity: 'common' }),
      ]);
      expect([...f.types].sort()).toEqual(
        [String(CardType.Creature), String(CardType.Land)].sort(),
      );
      expect([...f.rarities].sort()).toEqual(['common', 'rare']);
    });

    it('buckets mana value the way the CMC filter does', () => {
      const f = svc.facetsPresent([
        card({ id: 'a' }, { manaValue: 0 }),
        card({ id: 'b' }, { manaValue: 3 }),
        card({ id: 'c' }, { manaValue: 9 }),
      ]);
      expect([...f.cmc].sort()).toEqual(['0', '3', '7+']);
    });

    it('ignores cards with no details rather than inventing facets', () => {
      const f = svc.facetsPresent([card({}, null as never)]);
      expect(f.colors.size).toBe(0);
      expect(f.types.size).toBe(0);
    });

    it('memoizes on the cards identity', () => {
      const cards = [card({}, { colorIdentity: [ManaColor.Red] })];
      expect(svc.facetsPresent(cards)).toBe(svc.facetsPresent(cards));
      expect(svc.facetsPresent([...cards])).not.toBe(svc.facetsPresent(cards));
    });
  });
});
