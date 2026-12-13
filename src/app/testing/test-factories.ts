import { CardDto, CardType, ManaColor } from '../models/card.models';
import { SeatAccount } from '../models/life-counter.models';

export function makeCard(overrides: Partial<CardDto> = {}): CardDto {
  return {
    cardId: 'card-1',
    oracleId: 'oracle-1',
    name: 'Test Creature',
    manaCost: '1G',
    manaValue: 2,
    cardTypes: [CardType.Creature],
    subtypes: ['Beast'],
    supertypes: [],
    oracleText: '',
    power: 2,
    toughness: 2,
    startingLoyalty: null,
    keywords: [],
    imageUriNormal: null,
    imageUriLarge: null,
    imageUriNormalBack: null,
    imageUriSmall: null,
    imageUriArtCrop: null,
    colorIdentity: [ManaColor.Green],
    ownerId: 'p1',
    flavorText: null,
    artist: null,
    setCode: null,
    rarity: null,
    legalities: {},
    gameChanger: false,
    ...overrides,
  };
}

// ---- Game state, restored with the board ----------------

/** A life-counter seat sign-in, as `POST /api/auth/seat-token` returns it. */
export function makeSeatAccount(username: string, token = `seat-${username}`): SeatAccount {
  return {
    username,
    token,
    expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
    record: { played: 0, wins: 0, losses: 0, winRate: 0, recent: [] },
  };
}
