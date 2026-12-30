import { ChangeDetectorRef } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DeckSuggestionsPanelComponent } from './deck-suggestions-panel.component';
import { DeckApiService, DeckDetailDto } from '../../services/deck-api.service';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';

/**
 * The empty state is the whole panel until Generate has run, and Generate itself lives on
 * the commander bar — which only a deck with a commander has. Told to "click Generate", a
 * commanderless deck pointed at a button that was not on screen, with no way out of the
 * panel; these cover what each case now offers instead.
 */
function makeDeck(overrides: Partial<DeckDetailDto> = {}): DeckDetailDto {
  return {
    id: 'deck-1',
    name: 'Chief of the Wilds',
    coverUri: null,
    format: 'commander',
    commanderOracleId: null,
    tags: [],
    notes: null,
    isPublished: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    cards: [],
    ...overrides,
  };
}

describe('DeckSuggestionsPanelComponent — empty state', () => {
  let fixture: ComponentFixture<DeckSuggestionsPanelComponent>;
  let component: DeckSuggestionsPanelComponent;

  const text = () =>
    (fixture.nativeElement.querySelector('.sugg-empty') as HTMLElement).textContent?.replace(
      /\s+/g,
      ' ',
    ) ?? '';
  const emptyButton = () =>
    fixture.nativeElement.querySelector('.sugg-empty .sugg-empty-btn') as HTMLButtonElement | null;

  /** The button wears the page's primary-action class, not a look of its own. */
  const emptyButtonIsPagePrimary = () => emptyButton()?.classList.contains('add-btn-primary');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DeckSuggestionsPanelComponent],
      providers: [
        // The full list staggers its rows in; the dialog test renders it.
        provideNoopAnimations(),
        {
          provide: DeckApiService,
          useValue: jasmine.createSpyObj<DeckApiService>('DeckApiService', [
            'getSuggestionsStream',
            'analyzeSynergyBatch',
          ]),
        },
        {
          provide: CardApiService,
          useValue: jasmine.createSpyObj<CardApiService>('CardApiService', [
            'searchCards',
            'getCandidates',
          ]),
        },
        {
          provide: PrintingsService,
          useValue: jasmine.createSpyObj<PrintingsService>('PrintingsService', ['get']),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DeckSuggestionsPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('leaves the visible name to identify the commander, suggestions and more cards', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const card = makeCard({ name: 'Sol Ring', imageUriArtCrop: 'sol.jpg' });
    const pick = { card, name: card.name, scryfallId: null, score: 80 };
    api.getCandidates.and.returnValue(
      of({ cards: [{ ...pick, setCode: null, setName: null }], total: 1 }),
    );
    component.deck = makeDeck();
    component.commanderCard = makeCard({ name: 'Atraxa', imageUriArtCrop: 'atraxa.jpg' });
    component.suggestions = {
      latestSet: [{ ...pick, reason: 'Ramp' }],
      topSynergy: [],
      gameChangers: [],
    };
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    fixture.detectChanges();
    for (const [selector, name] of [
      ['.sugg-commander', 'Atraxa'],
      ['.sugg-results', 'Sol Ring'],
      ['.sugg-more-list', 'Sol Ring'],
    ]) {
      const row = document.querySelector(selector)!;
      expect(row.querySelector('.sugg-cmdr-name, .sugg-card-name')?.textContent).toBe(name);
      expect(row.querySelector('app-tile-art.sugg-card-art img')?.getAttribute('alt'))
        .withContext(selector)
        .toBe('');
    }
    component.closeMore();
  });

  it('retries the same suggestion page even after repeated failures', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const fail = throwError(
      () =>
        new HttpErrorResponse({
          status: 429,
          error: { detail: 'Too many requests. Try again in 37 seconds.' },
        }),
    );
    api.getCandidates.and.returnValues(fail, fail, fail, of({ cards: [], total: 0 }));
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    jasmine.clock().install();
    component.openMore(component.categories[0]);
    fixture.detectChanges();
    const modal = document.querySelector('.sugg-more-modal')!;
    for (let i = 0; i < 3; i++) {
      // Each 429 holds Try again for its 37 seconds (MtgEngine#982).
      jasmine.clock().tick(37000);
      fixture.detectChanges();
      expect(modal.querySelector('.empty-sub')?.textContent).toBe(
        'Too many requests. You can try again now.',
      );
      expect(modal.textContent).toContain("Cards didn't load");
      expect(modal.textContent).not.toContain('No cards match those filters.');
      modal.querySelector<HTMLButtonElement>('app-load-error button')!.click();
      fixture.detectChanges();
    }
    jasmine.clock().uninstall();
    expect(api.getCandidates.calls.allArgs()).toEqual(
      Array(4).fill(api.getCandidates.calls.first().args),
    );
    expect(modal.textContent).toContain('No cards match those filters.');
    component.closeMore();
  });

  it('blames the AI service when a page ranked by synergy gets a bare 504', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    api.getCandidates.and.returnValue(throwError(() => new HttpErrorResponse({ status: 504 })));
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    component.setMoreSort('synergy');
    fixture.detectChanges();
    expect(api.getCandidates.calls.mostRecent().args[3]!.rank).toBe('synergy');
    expect(document.querySelector('.sugg-more-modal .empty-sub')!.textContent).toBe(
      'The AI service timed out — please retry',
    );
    component.closeMore();
  });

  for (const [kind, why] of [
    ['a 500', 'The server had a fault. Try again in a moment.'],
    ['offline', 'You are offline. Reconnect, then try again.'],
  ] as const) {
    it(`says why the scores are missing after ${kind}`, () => {
      const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
      const decks = TestBed.inject(DeckApiService) as jasmine.SpyObj<DeckApiService>;
      const offline = kind === 'offline';
      if (offline) spyOnProperty(navigator, 'onLine').and.returnValue(false);
      decks.analyzeSynergyBatch.and.returnValue(
        throwError(() => new HttpErrorResponse({ status: offline ? 0 : 500, error: {} })),
      );
      const card = makeCard({ oracleId: 'pick', name: 'Sol Ring' });
      const row = { card, scryfallId: null, setCode: null, setName: null, score: null };
      api.getCandidates.and.returnValue(of({ cards: [row], total: 1 }));
      component.deck = makeDeck();
      component.commanderCard = makeCard();
      fixture.detectChanges();
      component.openMore(component.categories[0]);
      fixture.detectChanges();
      expect(document.querySelector('.sugg-more-status')?.textContent?.trim()).toBe(
        `Scores didn't load. ${why}`,
      );
      component.closeMore();
    });
  }

  it('keeps the page visible and explains why the synergy scores are missing', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const decks = TestBed.inject(DeckApiService) as jasmine.SpyObj<DeckApiService>;
    decks.analyzeSynergyBatch.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 504 })),
    );
    const cards = [
      {
        card: makeCard({ oracleId: 'pick', name: 'Sol Ring' }),
        scryfallId: null,
        setCode: null,
        setName: null,
        score: null,
      },
    ];
    api.getCandidates.and.returnValue(of({ cards, total: 1 }));
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    fixture.detectChanges();
    const list = document.querySelector('.sugg-more-list')!;
    expect(list.textContent).toContain('Sol Ring');
    expect(list.textContent).toContain("Scores didn't load.");
    expect(list.textContent).not.toContain('Try again');
    expect(list.querySelector('.sugg-score--pending')).toBeNull();
    component.closeMore();
  });

  it('keeps the missing-scores line while any shown card has no score', async () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const decks = TestBed.inject(DeckApiService) as jasmine.SpyObj<DeckApiService>;
    decks.analyzeSynergyBatch.and.returnValues(
      throwError(() => new HttpErrorResponse({ status: 504 })),
      of([{ oracleId: 'second', name: 'second', score: 70, reason: '' }]),
    );
    const page = (id: string) => ({
      cards: [
        {
          card: makeCard({ oracleId: id, name: id }),
          scryfallId: null,
          setCode: null,
          setName: null,
          score: null,
        },
      ],
      total: 2,
    });
    api.getCandidates.and.returnValues(of(page('first')), of(page('second')));
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    fixture.detectChanges();
    const list = document.querySelector('.sugg-more-list')!;
    expect(list.textContent).toContain("Scores didn't load.");
    component.loadMore();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(list.textContent).toContain('70%');
    expect(list.textContent).toContain("Scores didn't load.");
    component.moreScores.set('first', 40);
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(list.textContent).not.toContain("Scores didn't load.");
    component.closeMore();
  });

  it('names a failed second page and focuses its first new suggestion on retry', async () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const cards = Array.from({ length: 31 }, (_, i) => ({
      card: makeCard({ oracleId: 'oracle-' + i, name: 'Pick ' + i }),
      scryfallId: null,
      setCode: null,
      setName: null,
      score: 50,
    }));
    api.getCandidates.and.returnValues(
      of({ cards: cards.slice(0, 30), total: 31 }),
      throwError(() => new Error('offline')),
      of({ cards: cards.slice(30), total: 31 }),
    );
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    fixture.detectChanges();
    component.loadMore();
    fixture.detectChanges();
    const list = document.querySelector('.sugg-more-list')!;
    expect(list.querySelector('.empty-title')?.textContent).toBe("More cards didn't load");
    const button = list.querySelector<HTMLButtonElement>('.le-action')!;
    button.focus();
    button.click();
    fixture.detectChanges();
    await Promise.resolve();
    expect(api.getCandidates.calls.mostRecent().args.slice(-2)).toEqual([30, 30]);
    expect(list.querySelectorAll('.sugg-card').length).toBe(31);
    expect(document.activeElement).toBe(list.querySelectorAll('.sugg-card')[30]);
    component.closeMore();
  });

  it('replaces an in-flight pool request when its filter changes', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const oldPage = new Subject<any>();
    api.getCandidates.and.returnValues(oldPage, of({ cards: [], total: 0 }));
    component.commanderCard = makeCard();
    component.openMore(component.categories[0]);
    expect(oldPage.observed).toBeTrue();
    component.onMoreQuerySearch('new query');
    expect(oldPage.observed).toBeFalse();
    expect(api.getCandidates).toHaveBeenCalledTimes(2);
    expect(api.getCandidates.calls.mostRecent().args[1]).toBe('new query');
    expect(component.moreCards).toEqual([]);
    component.closeMore();
    fixture.destroy();
  });

  // MtgEngine#92: the full list opens over the page, so it is a dialog a keyboard can use.
  it('opens the full list as a labelled dialog with focus inside, and Escape closes it', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    api.getCandidates.and.returnValue(of({ cards: [], total: 0 }));
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    fixture.detectChanges();

    const dialog = document.querySelector<HTMLElement>('.sugg-more-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent!.trim(),
    ).toBe(component.categories[0].label);
    expect(dialog.querySelector('h2')?.id).toBe('sugg-more-title');
    expect(dialog.contains(document.activeElement)).toBeTrue();
    expect(dialog.querySelector('.sugg-more-close')!.getAttribute('aria-label')).toBe('Close');
    // Types are many-of-N, so each is a toggle; mana value and sort are radio groups (#648).
    const typeChips = Array.from(dialog.querySelectorAll('.sugg-chip:not([role="radio"])'));
    expect(typeChips.length).toBe(component.typeFilters.length);
    expect(typeChips.every((c) => c.hasAttribute('aria-pressed'))).toBeTrue();

    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(component.moreCategory).toBeNull();
    expect(document.querySelector('.sugg-more-modal[role=dialog]')).toBeNull();
    fixture.destroy();
  });

  // MtgEngine#648: mana value and sort are each one of N, so radio groups the arrows choose in.
  describe('mana value and sort radio groups', () => {
    let pages: Subject<{ cards: never[]; total: number }>;
    let api: jasmine.SpyObj<CardApiService>;
    const dialog = () => document.querySelector<HTMLElement>('.sugg-more-modal')!;
    const lastQuery = () => api.getCandidates.calls.mostRecent().args[3]!;

    beforeEach(() => {
      api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
      // A page that never answers keeps the list loading from scratch, as on a slow network.
      pages = new Subject();
      api.getCandidates.and.returnValue(pages);
      component.deck = makeDeck();
      component.commanderCard = makeCard();
      fixture.detectChanges();
      component.openMore(component.categories[0]);
      fixture.detectChanges();
    });

    afterEach(() => fixture.destroy());

    it('Mana value starts on Any; Left wraps to 5+ and asks for 5 and up', () => {
      const group = () => radioGroup(dialog(), 'Mana value');
      expect(radios(group()).map((r) => r.textContent!.trim())).toEqual([
        'Any',
        '0–1',
        '2',
        '3',
        '4',
        '5+',
      ]);
      expect(radioStates(group())).toEqual(checkedAt(0, 6));
      radios(group())[0].focus();
      pressKey('ArrowLeft');
      fixture.detectChanges();
      expect(document.activeElement).toBe(radios(group())[5]);
      expect(radioStates(group())).toEqual(checkedAt(5, 6));
      expect([lastQuery().cmcMin, lastQuery().cmcMax]).toEqual([5, null]);
      pressKey('ArrowDown');
      fixture.detectChanges();
      expect(document.activeElement).toBe(radios(group())[0]);
      expect([lastQuery().cmcMin, lastQuery().cmcMax]).toEqual([null, null]);
    });

    it('Sort keeps focus on the order just chosen while the reordered list loads', () => {
      const group = () => radioGroup(dialog(), 'Sort');
      expect(radios(group()).map((r) => r.textContent!.trim())).toEqual(['Relevance', 'Synergy']);
      expect(radioStates(group())).toEqual(checkedAt(0, 2));
      radios(group())[0].focus();
      pressKey('ArrowRight');
      fixture.detectChanges();
      expect(component.moreReloading).withContext('still loading').toBeTrue();
      expect(document.activeElement).toBe(radios(group())[1]);
      expect(radioStates(group())).toEqual(checkedAt(1, 2));
      expect(lastQuery().rank).toBe('synergy');
      // A second arrow while the first order is still loading goes on choosing.
      pressKey('ArrowRight');
      fixture.detectChanges();
      expect(document.activeElement).toBe(radios(group())[0]);
      expect(lastQuery().rank).toBe('relevance');
    });

    // #234 review: Sort stays live while a list loads, so a second order can be chosen before
    // the first answers. The first query is dropped, and its late answer never reaches the list.
    it('a sort chosen mid-load cancels the first query, and its late answer is not shown', () => {
      const candidate = (name: string) => ({
        card: makeCard({ oracleId: `oracle-${name}`, name }),
        scryfallId: null,
        setCode: null,
        setName: null,
        score: 50,
      });
      const synergy = new Subject<{ cards: ReturnType<typeof candidate>[]; total: number }>();
      api.getCandidates.and.returnValue(synergy as never);
      const relevance = pages;
      radios(radioGroup(dialog(), 'Sort'))[0].focus();
      pressKey('ArrowRight');
      fixture.detectChanges();
      expect(relevance.observed)
        .withContext('the relevance query is still listened to')
        .toBeFalse();

      // The delayed first answer lands after the switch, before the new one.
      (relevance as Subject<unknown>).next({ cards: [candidate('Stale Relevance')], total: 9 });
      synergy.next({ cards: [candidate('Synergy Pick')], total: 1 });
      fixture.detectChanges();
      const names = () =>
        Array.from(dialog().querySelectorAll('.sugg-card-name')).map((n) => n.textContent!.trim());
      expect(names()).toEqual(['Synergy Pick']);
      expect(component.moreTotal).toBe(1);
    });
  });

  it('points at Generate only when the commander bar that carries it is on screen', () => {
    component.deck = makeDeck();
    component.commanderCard = makeCard({ name: 'Chief of the Wilds' });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.sugg-generate-btn')).toBeTruthy();
    expect(text()).toContain('Generate');
    expect(emptyButton()).toBeNull();
  });

  it('offers a way to pick a commander when the deck has none', () => {
    component.deck = makeDeck();
    component.commanderCard = null;
    fixture.detectChanges();

    expect(text()).not.toContain('Click Generate');
    const btn = emptyButton();
    expect(btn).toBeTruthy();
    expect(emptyButtonIsPagePrimary())
      .withContext('same button vocabulary as "+ Add Cards" on this page')
      .toBeTrue();
    expect(btn!.textContent).toContain('Choose a Commander');
  });

  it('the commander button asks the deck page to open the picker', () => {
    component.deck = makeDeck();
    component.commanderCard = null;
    fixture.detectChanges();
    const asked = jasmine.createSpy('commanderRequested');
    component.commanderRequested.subscribe(asked);

    emptyButton()!.click();

    expect(asked).toHaveBeenCalled();
  });

  it('says suggestions are Commander-only on a deck of another format, with no button', () => {
    component.deck = makeDeck({ format: 'standard' });
    component.commanderCard = null;
    fixture.detectChanges();

    expect(component.isCommanderDeck).toBeFalse();
    expect(text()).toContain('Commander-only');
    expect(emptyButton()).toBeNull();
  });

  it("fills each category's count chip with that category's accent at 15%", () => {
    component.deck = makeDeck();
    component.suggestions = { latestSet: [], topSynergy: [], gameChangers: [] };
    fixture.detectChanges();

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('.sugg-cat-header'),
    ) as HTMLElement[];
    expect(headers.length).toBe(3);
    for (const header of headers) {
      const fill = getComputedStyle(header.querySelector('.sugg-cat-count')!, '::before');
      expect(fill.backgroundColor).toBe(getComputedStyle(header).color);
      expect(fill.opacity).toBe('0.15');
    }
  });

  describe('commander caption count', () => {
    const entry = (
      id: string,
      quantity: number,
      quantityFoil = 0,
      board = 'main',
      quantityEtched?: number,
    ): CollectionCardDto => ({
      id,
      oracleId: id,
      scryfallId: id,
      quantity,
      quantityFoil,
      quantityEtched,
      notes: null,
      board,
      addedAt: '2026-01-01',
      cardDetails: makeCard(),
    });

    const caption = (cards: CollectionCardDto[]) => {
      component.deck = makeDeck({ cards });
      component.commanderCard = makeCard({ name: 'Chief of the Wilds' });
      fixture.detectChanges();
      return (fixture.nativeElement.querySelector('.sugg-cmdr-sub') as HTMLElement).textContent
        ?.replace(/\s+/g, ' ')
        .trim();
    };

    it('counts copies, not entries: 3 entries holding 17 copies read 17 cards', () => {
      expect(caption([entry('a', 1), entry('b', 6), entry('c', 10)])).toBe(
        'Commander · 17 cards in deck',
      );
    });

    it('adds foil and etched copies to the regular ones', () => {
      expect(caption([entry('a', 2, 3, 'main', 4)])).toBe('Commander · 9 cards in deck');
    });

    it('leaves the sideboard and maybeboard out, as the Card Count chip does', () => {
      expect(caption([entry('a', 1), entry('b', 5, 0, 'side'), entry('c', 7, 0, 'maybe')])).toBe(
        'Commander · 1 card in deck',
      );
    });

    it('reads "1 card", singular, for a single copy', () => {
      expect(caption([entry('a', 1)])).toBe('Commander · 1 card in deck');
    });

    it('reads "1 card" for one foil copy held by a single entry', () => {
      expect(caption([entry('a', 0, 1)])).toBe('Commander · 1 card in deck');
    });

    it('reads "0 cards" for an empty deck', () => {
      expect(caption([])).toBe('Commander · 0 cards in deck');
    });

    it('reads "0 cards" when there is no deck yet', () => {
      component.deck = null;
      component.commanderCard = makeCard({ name: 'Chief of the Wilds' });
      fixture.detectChanges();
      expect(
        (fixture.nativeElement.querySelector('.sugg-cmdr-sub') as HTMLElement).textContent,
      ).toContain('0 cards in deck');
    });
  });
});
