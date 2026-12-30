import { CardDto, CardType, CollectionCardDto } from '../models/card.models';
import { makeCard } from '../testing/test-factories';
import { LIMIT_REACHED, searchWarnings } from './card-rules';

/** What a search result says in a deck of `format` that already holds `held` copies of it. */
function words(format: string, details: Partial<CardDto>, held = 0): string[] {
  const card = makeCard({ name: 'Zed', colorIdentity: [], ...details });
  const cards = held
    ? [
        {
          oracleId: card.oracleId,
          board: 'main',
          quantity: held,
          quantityFoil: 0,
          cardDetails: card,
        } as CollectionCardDto,
      ]
    : [];
  return searchWarnings({ format, cards, commanderOracleId: null }, 'main')(card);
}

const LEGAL = { modern: 'legal', vintage: 'legal' };

describe('searchWarnings: the card pool', () => {
  const rows: [string, string, Record<string, string> | undefined, string[]][] = [
    ['a legal card', 'modern', { modern: 'legal' }, []],
    ['a banned card', 'modern', { modern: 'banned' }, ['Banned']],
    ['a card outside the format', 'modern', { modern: 'not_legal' }, ['Not legal']],
    ['a card with no status for the format', 'modern', {}, ['Not legal']],
    ['a catalogue card with no statuses at all', 'modern', undefined, []],
    ['a restricted card in a constructed format', 'vintage', { vintage: 'restricted' }, []],
    ['a restricted card in Commander', 'commander', { commander: 'restricted' }, ['Not legal']],
    [
      'a restricted card in Oathbreaker',
      'oathbreaker',
      { oathbreaker: 'restricted' },
      ['Not legal'],
    ],
  ];
  for (const [name, format, legalities, expected] of rows) {
    it('judges ' + name, () => {
      expect(words(format, { legalities } as Partial<CardDto>)).toEqual(expected);
    });
  }
});

describe('searchWarnings: copies', () => {
  const permits = (count: string) => ({
    legalities: LEGAL,
    oracleText: `A deck can have ${count} cards named Zed.`,
  });
  const rows: [string, Partial<CardDto>, number, string[]][] = [
    ['three of four', { legalities: LEGAL }, 3, []],
    ['four of four', { legalities: LEGAL }, 4, [LIMIT_REACHED]],
    ['five of four', { legalities: LEGAL }, 5, ['Too many']],
    ['four of a card allowed up to seven', permits('up to seven'), 4, []],
    ['seven of a card allowed up to seven', permits('up to seven'), 7, [LIMIT_REACHED]],
    ['twelve of a card allowed up to 12', permits('up to 12'), 12, [LIMIT_REACHED]],
    ['forty of a card allowed in any number', permits('any number of'), 40, []],
    [
      'four of a card whose permission names another',
      { legalities: LEGAL, oracleText: 'A deck can have any number of cards named Other.' },
      4,
      [LIMIT_REACHED],
    ],
    [
      'forty of a basic land',
      { legalities: LEGAL, supertypes: ['Basic'], cardTypes: [CardType.Land] },
      40,
      [],
    ],
    [
      'four of a basic card that is not a land',
      { legalities: LEGAL, supertypes: ['Basic'] },
      4,
      [LIMIT_REACHED],
    ],
  ];
  for (const [name, details, held, expected] of rows) {
    it('counts ' + name, () => expect(words('modern', details, held)).toEqual(expected));
  }

  it('allows one copy of a restricted card', () => {
    const card = { legalities: { vintage: 'restricted' } };
    expect(words('vintage', card, 1)).toEqual([LIMIT_REACHED]);
    expect(words('vintage', card, 2)).toEqual(['Restricted']);
  });
});
