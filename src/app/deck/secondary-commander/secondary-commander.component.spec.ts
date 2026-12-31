import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';

import { SecondaryCommanderComponent } from './secondary-commander.component';
import { signal } from '@angular/core';
import { OfflineNoticeService } from '../../shared/offline-notice.service';

import { DeckDetailDto } from '../../services/deck-api.service';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';
import { DeckCommanders } from '../deck-commanders';

function card(id: string, legendary = true, board = 'main'): CollectionCardDto {
  return {
    id,
    oracleId: id,
    board,
    quantity: 1,
    quantityFoil: 0,
    cardDetails: makeCard({ name: id, supertypes: legendary ? ['Legendary'] : [] }),
  } as CollectionCardDto;
}

describe('SecondaryCommanderComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });
  function open(format = 'commander') {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    const first = '0000cccc-0000-4000-8000-000000000001';
    fixture.componentRef.setInput('deck', {
      commanderOracleId: first,
      format,
      cards: [card(first)],
    });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const request = (q = '', offset = 0) =>
      TestBed.inject(HttpTestingController).expectOne(
        '/api/commanders/' +
          first +
          '/partners?format=' +
          format +
          '&q=' +
          q +
          '&limit=20&offset=' +
          offset,
      );
    return { root, fixture, request };
  }

  it('pins the named partner, then legal main-deck matches only', () => {
    const { root, fixture, request } = open();
    const first = fixture.componentInstance.deck.cards[0];
    first.cardDetails!.oracleText = 'Partner with Zed (Reminder)';
    fixture.componentRef.setInput('deck', {
      ...fixture.componentInstance.deck,
      cards: [first, card('second'), card('side', true, 'side'), card('unrelated')],
    });
    fixture.detectChanges();
    request().flush({
      canPair: true,
      total: 4,
      cards: ['Zed', 'Alpha', 'side', 'second'].map((oracleId) =>
        makeCard({ oracleId, name: oracleId }),
      ),
    });
    fixture.detectChanges();
    const rows = Array.from(root.querySelectorAll('.partner-row'));
    expect(rows.map((row) => row.querySelector('.partner-name')?.textContent?.trim())).toEqual([
      'Zed',
      'second',
      'Alpha',
      'side',
    ]);
    expect(rows[1].textContent).toContain('In deck');
    expect(root.querySelector('app-select-menu')).toBeNull();
  });
  it('keeps the named partner first, pages by offset and retries the typed name', fakeAsync(() => {
    const { root, fixture, request } = open();
    const cards = Array.from({ length: 20 }, (_, i) =>
      makeCard({ oracleId: String(i), name: i ? 'A ' + i : 'Zed' }),
    );
    expect(root.textContent).toContain('Loading partners…');
    request().flush({ canPair: true, total: 21, cards });
    fixture.detectChanges();
    const names = () =>
      Array.from(root.querySelectorAll('.partner-name'), (row) => row.textContent!.trim());
    const shown = names().length;
    expect([8, 20]).toContain(shown);
    expect(names()).toEqual(cards.slice(0, shown).map((c) => c.name));
    for (let n = shown; n < 20; n += 8) {
      root.querySelector<HTMLButtonElement>('.load-more-btn')!.click();
      fixture.componentRef.setInput('saving', false);
      fixture.detectChanges();
    }
    expect(names()).toEqual(cards.map((c) => c.name));
    root.querySelector<HTMLButtonElement>('.load-more-btn')!.click();
    request('', 20).flush({
      canPair: true,
      total: 21,
      cards: [makeCard({ oracleId: '21', name: 'Zoe' })],
    });
    fixture.detectChanges();
    expect(names().at(-1)).toBe('Zoe');
    expect(root.querySelector('.load-more-btn')).toBeNull();
    tick(); // Let the initial ngModel value reach the field before typing.
    const input = root.querySelector('input')!;
    input.value = 'Zoe';
    input.dispatchEvent(new Event('input'));
    tick(300);
    request('Zoe').flush({}, { status: 500, statusText: 'Failed' });
    fixture.detectChanges();
    expect(names()).toEqual([]);
    Array.from(root.querySelectorAll('button'))
      .find((el) => el.textContent?.trim() === 'Try again')!
      .click();
    request('Zoe').flush({ canPair: true, total: 0, cards: [] });
    fixture.detectChanges();
    expect(input.value).toBe('Zoe');
    expect(root.textContent).toContain('No partners found');
    tick();
  }));

  // The largest real partner list is 60, one full page.
  for (const [query, name, position, total, expected] of [
    ['gi', 'The One Ring', -1, 58, [0]],
    [' GI ', 'Giant', 45, 58, [0]],
    ['gi', 'Gíant', 149, 155, [0, 60, 120]],
    ['e', 'The One Ring', -1, 400, [0, 60, 120]],
  ] as const) {
    it(
      'reads a typed query for ' + name + ' at ' + position + ' of ' + total + ' in few pages',
      fakeAsync(() => {
        const { fixture, root } = open();
        const first = fixture.componentInstance.deck.cards[0];
        fixture.componentRef.setInput('deck', {
          ...fixture.componentInstance.deck,
          cards: [
            first,
            card(name),
            ...Array.from({ length: 98 }, (_, i) => card('Land ' + i, false)),
          ],
        });
        fixture.detectChanges();
        const all = Array.from({ length: total }, (_, i) => {
          const label =
            i === position
              ? name
              : (i < position ? 'A' : 'Z') + ' giant ' + String(i).padStart(3, '0');
          return makeCard({ name: label, oracleId: label, cardId: label });
        });
        const http = TestBed.inject(HttpTestingController);
        const answer = (q: string) => {
          const offsets: number[] = [];
          for (;;) {
            const pending = http.match((req) => req.url.endsWith('/partners'));
            expect(pending.length).toBeLessThanOrEqual(1);
            const [next] = pending;
            if (!next) break;
            const { params, url, method } = next.request;
            expect([method, url, params.get('format'), params.get('q')]).toEqual([
              'GET',
              '/api/commanders/' + first.oracleId + '/partners',
              'commander',
              q,
            ]);
            const start = Number(params.get('offset'));
            const limit = Number(params.get('limit'));
            if (q) expect(limit).toBe(60);
            offsets.push(start);
            next.flush({
              canPair: true,
              total: all.length,
              cards: all.slice(start, start + limit),
            });
          }
          return offsets;
        };
        expect(answer('')).toEqual(total === 58 ? [0, 20] : [0, 20, 80]);
        fixture.detectChanges();
        tick();
        const input = root.querySelector('input')!;
        input.value = query;
        input.dispatchEvent(new Event('input'));
        tick(300);
        const offsets = answer(query.trim());
        fixture.detectChanges();
        expect(offsets).toEqual([...expected]);
        const top = root.querySelector('.partner-row')!;
        expect(top.querySelector('.partner-name')!.textContent!.trim()).toBe(
          position === -1 ? all[0].name : name,
        );
        expect(top.textContent!.includes('In deck')).toBe(position !== -1);
        expect(root.querySelector('.load-more-btn')).not.toBeNull();
      }),
    );
  }

  it('stops hunting for a deck match after two more reads and shows the list', () => {
    const { root, fixture, request } = open();
    fixture.componentRef.setInput('deck', {
      ...fixture.componentInstance.deck,
      cards: [fixture.componentInstance.deck.cards[0], card('no-partner')],
    });
    fixture.detectChanges();
    const page = (from: number, size: number) => ({
      canPair: true,
      total: 1000,
      cards: Array.from({ length: size }, (_, i) => makeCard({ oracleId: 'p' + (from + i) })),
    });
    request().flush(page(0, 20));
    const http = TestBed.inject(HttpTestingController);
    const next = (offset: number) =>
      http.expectOne(
        (req) => req.params.get('offset') === String(offset) && req.params.get('limit') === '60',
      );
    next(20).flush(page(20, 60));
    next(80).flush(page(80, 60));
    http.expectNone((req) => req.url.endsWith('/partners'));
    fixture.detectChanges();
    expect(root.querySelectorAll('.partner-row').length).toBeGreaterThan(0);
  });

  it('explains why Brawl has no second search', () => {
    const { root, fixture, request } = open('brawl');
    request().flush({ canPair: false, total: 0, cards: [] });
    fixture.detectChanges();
    expect(root.textContent).toContain('This commander can’t pair with another card.');
    expect(root.querySelector('input,app-select-menu')).toBeNull();
    const solo = open();
    solo.request().flush({ canPair: false, total: 0, cards: [] });
    solo.fixture.detectChanges();
    expect(solo.root.textContent).toContain('This commander can’t pair with another card.');
    expect(solo.root.querySelector('input,app-select-menu')).toBeNull();
    // Nothing to choose, so no heading over the one line.
    expect(solo.root.querySelector<HTMLElement>('.label')!.hidden).toBe(true);
  });

  it('offers unique main-deck legendary cards other than the primary commander', () => {
    const deck = {
      commanderOracleId: 'first',
      cards: [
        card('first'),
        card('second'),
        card('second'),
        card('ordinary', false),
        card('side', true, 'side'),
      ],
    } as DeckDetailDto;
    expect(DeckCommanders.candidates(deck).map((c) => c.oracleId)).toEqual(['second']);
  });

  it('emits selection, removal and card details through the shared controls', () => {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    const second = card('second');
    fixture.componentRef.setInput('deck', {
      secondaryCommanderOracleId: 'second',
      cards: [second],
    });
    fixture.detectChanges();
    const removed = spyOn(fixture.componentInstance.removeRequested, 'emit');
    const details = spyOn(fixture.componentInstance.details, 'emit');
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('app-chosen-commander .remove')!.click();
    expect(removed).toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('button:has(app-tile-art)')!.click();
    expect(details).toHaveBeenCalledWith(second);
  });

  // #129: the server judges the pair (CR 702.124) and the picker says so in words.
  it('says the pair cannot share command only when the server reports it', () => {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    const text = (issues: string[] | null) => {
      fixture.componentRef.setInput('deck', {
        secondaryCommanderOracleId: 'second',
        cards: [card('second')],
        legality: issues && { isLegal: issues.length === 0, cardCount: 100, issues, cards: [] },
      });
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('p')?.textContent?.trim();
    };
    // Before the server has judged the deck there is nothing to warn about.
    expect(text(null)).toBeUndefined();
    expect(text(['DeckSize'])).toBeUndefined();
    expect(text(['IncompatiblePair'])).toBe(
      'These two cannot be commanders together: their partner abilities do not match.',
    );
  });

  /** The line under a lone commander whose own row carries `own`. */
  function ineligibleLine(own: string[], board = 'main') {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    fixture.componentRef.setInput('deck', {
      commanderOracleId: 'first',
      format: 'commander',
      cards: [card('first', true, board)],
      legality: {
        isLegal: false,
        cardCount: 100,
        issues: ['IneligibleCommander'],
        cards: own.length
          ? [{ oracleId: 'first', name: 'first', copies: 1, issues: own, outsideColors: [] }]
          : [],
      },
    });
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('.problem')?.textContent?.trim();
  }

  it('says a card may not be a commander when the server reports it', () => {
    expect(ineligibleLine([])).toBe('This card cannot be a commander.');
    // A fault of another kind is not why it cannot command, so the line stays.
    expect(ineligibleLine(['TooManyCopies'])).toBe('This card cannot be a commander.');
  });

  it('reads the fault off a row on the commander board, as the server counts it', () => {
    expect(ineligibleLine(['Banned'], 'commander')).toBeUndefined();
  });

  for (const issue of ['Banned', 'NotLegal']) {
    it('leaves one line for one cause when the commander itself is ' + issue, () => {
      expect(ineligibleLine([issue])).toBeUndefined();
    });
  }

  it('shares commander membership across views and excludes sideboard matches', () => {
    const first = card('first'),
      second = card('second'),
      other = card('other');
    const deck = {
      commanderOracleId: 'first',
      secondaryCommanderOracleId: 'second',
      cards: [first, second, other, card('first', true, 'side')],
    } as DeckDetailDto;
    expect(DeckCommanders.cards(deck)).toEqual([first, second]);
    expect(DeckCommanders.isSelected(deck, other)).toBeFalse();
  });
});

describe('SecondaryCommanderComponent — states', () => {
  const offline = signal(false);
  const first = '0000cccc-0000-4000-8000-000000000001';
  beforeEach(() => {
    offline.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: OfflineNoticeService, useValue: { offline, answered: () => false } },
      ],
    });
  });
  function open(extra: Partial<DeckDetailDto> = {}, format = 'commander') {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    fixture.componentRef.setInput('deck', {
      commanderOracleId: first,
      format,
      cards: [card(first), card('second')],
      ...extra,
    });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const request = () =>
      TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/partners'));
    const field = () => root.querySelector<HTMLInputElement>('input');
    return { fixture, root, request, field };
  }

  it('keeps a set second card and Remove, with the reason and no Change, when it cannot pair', () => {
    const { fixture, root, request } = open({ secondaryCommanderOracleId: 'second' });
    request().flush({ canPair: false, total: 0, cards: [] });
    fixture.detectChanges();
    expect(root.querySelector('app-chosen-commander .remove')).not.toBeNull();
    expect(root.querySelector('app-chosen-commander .change')).toBeNull();
    expect(root.textContent).toContain('These two can’t be commanders together.');
  });

  it('offers a Brawl pair the server allows', () => {
    const { fixture, root, request } = open({}, 'brawl');
    request().flush({ canPair: true, total: 1, cards: [makeCard({ oracleId: 'p', name: 'Pal' })] });
    fixture.detectChanges();
    expect(root.querySelector('.partner-row')!.textContent).toContain('Pal');
  });

  it('keeps the field and its focus offline, says why, and searches again online', () => {
    const { fixture, root, request, field } = open();
    request().flush({ canPair: true, total: 0, cards: [] });
    fixture.detectChanges();
    document.body.appendChild(root);
    const input = field()!;
    input.focus();
    offline.set(true);
    TestBed.flushEffects();
    fixture.detectChanges();
    expect(field()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(root.textContent).toContain('Search needs a connection.');
    offline.set(false);
    TestBed.flushEffects();
    fixture.detectChanges();
    request().flush({ canPair: true, total: 0, cards: [] });
    root.remove();
  });

  it('limits the partner search to 200 characters', () => {
    const { fixture, request, field } = open();
    request().flush({ canPair: true, total: 0, cards: [] });
    fixture.detectChanges();
    expect(field()!.maxLength).toBe(200);
  });

  it('cancels the running partner request as soon as the reader types', () => {
    const { fixture, request, field } = open();
    request().flush({ canPair: true, total: 0, cards: [] });
    fixture.detectChanges();
    fixture.componentInstance.load();
    const running = request();
    field()!.value = 'a';
    field()!.dispatchEvent(new Event('input'));
    expect(running.cancelled).toBeTrue();
    fixture.destroy();
  });
});

describe('SecondaryCommanderComponent — one reason, and a busy slot', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }),
  );
  function open(issues: string[]) {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    fixture.componentRef.setInput('deck', {
      commanderOracleId: 'first',
      secondaryCommanderOracleId: 'second',
      format: 'commander',
      cards: [card('first'), card('second')],
      legality: { isLegal: !issues.length, cardCount: 100, issues, cards: [] },
    });
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/partners'))
      .flush({ canPair: false, total: 0, cards: [] });
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('says an unpairable second once, in the words of the legality answer', () => {
    const { root } = open(['IncompatiblePair']);
    expect(Array.from(root.querySelectorAll('p'), (p) => p.textContent!.trim())).toEqual([
      'These two cannot be commanders together: their partner abilities do not match.',
    ]);
  });

  it('picks no partner while a commander is being added', () => {
    const fixture = TestBed.createComponent(SecondaryCommanderComponent);
    fixture.componentRef.setInput('deck', {
      commanderOracleId: 'first',
      format: 'commander',
      cards: [card('first')],
    });
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/partners'))
      .flush({ canPair: true, total: 1, cards: [card('pal').cardDetails] });
    fixture.detectChanges();
    const picked = spyOn(fixture.componentInstance.picked, 'emit');
    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.partner-row',
    )!;
    row.click();
    expect(picked).not.toHaveBeenCalled();
    fixture.componentRef.setInput('busy', false);
    fixture.detectChanges();
    row.click();
    expect(picked).toHaveBeenCalledTimes(1);
  });

  it('takes no Remove while a commander is being added', () => {
    const { fixture, root } = open([]);
    const removed = spyOn(fixture.componentInstance.removeRequested, 'emit');
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    const remove = root.querySelector<HTMLButtonElement>('.remove')!;
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    remove.click();
    expect(removed).not.toHaveBeenCalled();
  });
});
