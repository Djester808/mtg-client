import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { NO_ERRORS_SCHEMA, Type } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { BehaviorSubject, of } from 'rxjs';

import { KbComponent } from '../kb/kb.component';
import { CommanderChartsComponent } from '../commanders/commander-charts/commander-charts.component';
import { UserProfileComponent } from '../community/user-profile/user-profile.component';
import { CardPricesPanelComponent } from '../components/card-prices-panel/card-prices-panel.component';
import { CardModalComponent } from '../components/card-modal/card-modal.component';
import { AccountIdentityComponent } from '../components/account-identity/account-identity.component';
import { AccountSafetyComponent } from '../account/account-safety.component';
import { LocationManagerComponent } from '../components/location-manager/location-manager.component';
import { EmailVerificationComponent } from '../components/email-verification/email-verification.component';
import { ManaSuggestPanelComponent } from '../components/mana-suggest-panel/mana-suggest-panel.component';
import { CollectionValueChartComponent } from '../components/collection-value-chart/collection-value-chart.component';
import { KeywordSheetComponent } from '../components/keyword-sheet/keyword-sheet.component';
import { CardHistoryPanelComponent } from '../components/card-history-panel/card-history-panel.component';
import { PrintingsService } from '../services/printings.service';
import { BackgroundPickerComponent } from '../tools/life-counter/background-picker/background-picker.component';
import { LocationSelectComponent } from '../components/location-select/location-select.component';
import { selectIsLoggedIn, selectUsername } from '../store/auth/auth.selectors';
import { forgetWaits } from '../utils/http-error.utils';
import { makeCard } from './test-factories';

const FAULT = 'The server had a fault. Try again in a moment.';
const OFFLINE = 'You are offline. Reconnect, then try again.';
type Kind = 'a 500' | 'offline';
const KINDS: Kind[] = ['a 500', 'offline'];

/** MtgEngine#1035: a failed load says so, says why, and leaves focus somewhere after Try again. */
describe('Failed loads (MtgEngine#1035)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    forgetWaits();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        provideMockStore({
          selectors: [
            { selector: selectUsername, value: null },
            { selector: selectIsLoggedIn, value: true },
          ],
        }),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: new BehaviorSubject(convertToParamMap({ username: 'Nissa' })),
            queryParamMap: of(convertToParamMap({})),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
      ],
    });
    TestBed.overrideComponent(CardModalComponent, { add: { schemas: [NO_ERRORS_SCHEMA] } });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => TestBed.inject(MockStore).resetSelectors());

  const request = (url: string) => {
    const [found] = http.match((r) => r.url === url).filter((r) => !r.cancelled);
    expect(found).withContext(`a request for ${url}`).toBeDefined();
    return found;
  };

  function fail(url: string, kind: Kind): void {
    const req = request(url);
    if (kind === 'offline') {
      spyOnProperty(navigator, 'onLine').and.returnValue(false);
      req.error(new ProgressEvent('error'));
    } else req.flush({}, { status: 500, statusText: 'Server Error' });
  }

  function mount<T>(type: Type<T>, inputs: Record<string, unknown> = {}): ComponentFixture<T> {
    const fixture = TestBed.createComponent(type);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
  }

  const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;

  /** The panels on screen, as "heading | reason". */
  const said = (root: ParentNode) =>
    Array.from(root.querySelectorAll('app-load-error')).map((panel) =>
      [
        panel.querySelector('.empty-title')?.textContent?.trim(),
        panel.querySelector('.empty-sub')?.textContent?.trim(),
      ].join(' | '),
    );

  const retryIn = (root: ParentNode) =>
    root.querySelector('app-load-error .le-action') as HTMLButtonElement;

  for (const kind of KINDS) {
    const why = kind === 'offline' ? OFFLINE : FAULT;

    for (const [what, url, heading, open] of [
      ['section', '/api/rules/groups/509', "That section didn't load", 'group'],
      ['keyword', '/api/rules/keywords/Flying', "That keyword didn't load", 'keyword'],
    ] as const) {
      it(`a rules ${what} that fails to open after ${kind} says why`, () => {
        const f = mount(KbComponent);
        request('/api/rules').flush({
          meta: {},
          sections: [],
          keywords: [],
        });
        if (open === 'group') f.componentInstance.selectGroup(509);
        else f.componentInstance.selectKeyword('Flying');
        fail(url, kind);
        f.detectChanges();
        expect(said(el(f))).toEqual([`${heading} | ${why}`]);
        // On a phone the detail replaces the list only with this class.
        expect(el(f).querySelector('.kb-body')!.classList).toContain('has-selection');
        expect(el(f).querySelector('.detail-empty')).toBeNull();
      });
    }

    for (const [what, part, heading] of [
      ['history', 'history', "Popularity history didn't load"],
      ['similar commanders', 'similar', "Similar commanders didn't load"],
    ] as const) {
      it(`a commander's ${what} that fails after ${kind} says why`, () => {
        const f = mount(CommanderChartsComponent, { oracleId: 'o1' });
        fail(`/api/commanders/o1/${part}`, kind);
        f.detectChanges();
        expect(said(el(f))).toEqual([`${heading} | ${why}`]);
        retryIn(el(f)).click();
        request(`/api/commanders/o1/${part}`).flush([]);
        f.detectChanges();
        expect(said(el(f))).toEqual([]);
      });
    }

    it(`more comments that fail after ${kind} say why and can be asked again`, () => {
      const f = mount(UserProfileComponent);
      request('/api/users/Nissa').flush({
        username: 'Nissa',
        joinedAt: '2026-01-02T03:04:05Z',
        commentCount: 2,
        stats: {
          colorSpread: [],
          decksBuilt: 0,
          decksPublished: 0,
          cardsOwned: 0,
          distinctCards: 0,
          commentsPosted: 2,
          commentsReceived: 0,
        },
        topCommanders: [],
        mostPlayedCards: [],
        publishedDecks: [],
        recentlyActive: [],
        recentComments: [comment('a')],
      });
      f.componentInstance.setTab('comments');
      f.componentInstance.loadMoreComments();
      fail('/api/users/Nissa/comments', kind);
      f.detectChanges();
      expect(said(el(f))).toEqual([`More comments didn't load | ${why}`]);
      expect(el(f).querySelector('.up-more')).toBeNull();
      retryIn(el(f)).click();
      request('/api/users/Nissa/comments').flush({
        items: [comment('b')],
        total: 2,
        page: 2,
      });
      f.detectChanges();
      expect(said(el(f))).toEqual([]);
      expect(el(f).querySelectorAll('.up-comment-row').length).toBe(2);
    });

    it(`price history that fails after ${kind} is not drawn as an empty chart`, () => {
      const f = mount(CardPricesPanelComponent, { viewedScryfallId: 's1' });
      fail('/api/cards/printings/s1/price-history', kind);
      f.detectChanges();
      expect(said(el(f))).toEqual([`Price history didn't load | ${why}`]);
      expect(el(f).querySelector('app-price-history-chart')).toBeNull();
      retryIn(el(f)).click();
      request('/api/cards/printings/s1/price-history').flush([]);
      f.detectChanges();
      expect(said(el(f))).toEqual([]);
      expect(el(f).querySelector('app-price-history-chart')).not.toBeNull();
    });

    it(`printings that fail after ${kind} say why instead of loading for ever`, () => {
      const card = makeCard({ oracleId: 'o1' });
      TestBed.inject(PrintingsService).get('o1').subscribe();
      fail('/api/cards/o1/printings', kind);
      const f = mount(CardModalComponent, { card, printings: [] });
      const modal = el(f);
      const strip = () => said(modal).filter((s) => s.startsWith('Printings'));
      expect(strip()).toEqual([`Printings didn't load | ${why}`]);
      expect(modal.textContent).not.toContain('loading…');

      retryIn(modal.querySelector('.modal-printings-failed')!).click();
      request('/api/cards/o1/printings').flush([printing('p1'), printing('p2')]);
      f.detectChanges();
      expect(strip()).toEqual([]);
      expect(modal.querySelectorAll('.chip-select').length).toBeGreaterThan(0);
      f.destroy();
    });
  }

  const fail500 = (url: string) =>
    request(url).flush({}, { status: 500, statusText: 'Server Error' });

  describe('an old failure does not outlive what it was about', () => {
    it('another commander drops the last one’s failures', () => {
      const f = mount(CommanderChartsComponent, { oracleId: 'o1' });
      fail500('/api/commanders/o1/history');
      fail500('/api/commanders/o1/similar');
      f.detectChanges();
      expect(said(el(f)).length).toBe(2);
      f.componentRef.setInput('oracleId', 'o2');
      f.detectChanges();
      expect(said(el(f))).toEqual([]);
    });

    it('another profile drops the last one’s comment failure', () => {
      const f = mount(UserProfileComponent);
      request('/api/users/Nissa');
      f.componentInstance.commentsFailed = { kind: 'server', message: FAULT };
      const route = TestBed.inject(ActivatedRoute).paramMap as BehaviorSubject<unknown>;
      route.next(convertToParamMap({ username: 'Chandra' }));
      expect(f.componentInstance.commentsFailed).toBeNull();
    });

    it('another price range drops the panel while it loads', () => {
      const f = mount(CardPricesPanelComponent, { viewedScryfallId: 's1' });
      fail500('/api/cards/printings/s1/price-history');
      f.detectChanges();
      const ranges = el(f).querySelectorAll<HTMLButtonElement>('[role=radio]');
      ranges[ranges.length - 1].click();
      f.detectChanges();
      expect(said(el(f))).toEqual([]);
      request('/api/cards/printings/s1/price-history').flush([]);
    });

    it('backdrop search keeps its panel, busy, while Try again is out', () => {
      const f = mount(BackgroundPickerComponent);
      const picker = f.componentInstance;
      picker.onQuery('forest');
      picker.searchFailed = { kind: 'server', message: FAULT };
      picker.onQuery('forest');
      expect(picker.searchFailed).not.toBeNull();
      picker.onQuery('island');
      expect(picker.searchFailed).toBeNull();
      f.destroy();
    });

    it('printings that arrive empty clear the failure and say there are none', () => {
      const service = TestBed.inject(PrintingsService);
      service.get('o1').subscribe();
      fail500('/api/cards/o1/printings');
      const f = mount(CardModalComponent, { card: makeCard({ oracleId: 'o1' }), printings: [] });
      retryIn(el(f).querySelector('.modal-printings-failed')!).click();
      request('/api/cards/o1/printings').flush([]);
      f.detectChanges();
      expect(service.failure('o1')).toBeNull();
      expect(el(f).querySelector('.modal-printings-failed')).toBeNull();
      expect(el(f).querySelector('.modal-printings-loading')!.textContent).toContain('none found');
      f.destroy();
    });
  });

  it('a retry that hangs does not hold the next card’s Try again', () => {
    const service = TestBed.inject(PrintingsService);
    for (const id of ['o1', 'o2']) {
      service.get(id).subscribe();
      fail500(`/api/cards/${id}/printings`);
    }
    const f = mount(CardModalComponent, { card: makeCard({ oracleId: 'o1' }), printings: [] });
    retryIn(el(f).querySelector('.modal-printings-failed')!).click();
    f.componentRef.setInput('card', makeCard({ oracleId: 'o2' }));
    f.detectChanges();
    expect(f.componentInstance.printingsLoading).toBeFalse();
    f.destroy();
  });

  it('a keyword that fails to load still names itself', () => {
    const f = mount(KeywordSheetComponent);
    f.componentInstance.show('Flying');
    f.detectChanges();
    fail500('/api/rules/keywords/Flying');
    f.detectChanges();
    expect(el(f).querySelector('.kws-title')!.textContent!.trim()).toBe('Flying');
    f.destroy();
  });

  it('more of the glossary that fails to load says why and can be asked again', () => {
    const f = mount(KbComponent);
    request('/api/rules').flush({ meta: {}, sections: [], keywords: [] });
    const kb = f.componentInstance;
    kb.setTab('glossary');
    for (const r of http.match((r) => r.url === '/api/rules/glossary')) {
      r.flush({ entries: [{ term: 'Ante', definition: 'x' }], total: 2 });
    }
    f.detectChanges();
    const more = () => el(f).querySelector<HTMLButtonElement>('.kb-more');
    more()!.click();
    fail500('/api/rules/glossary');
    f.detectChanges();
    expect(said(el(f))).toEqual([`Glossary didn't load | ${FAULT}`]);
    expect(more()).toBeNull();
    retryIn(el(f)).click();
    request('/api/rules/glossary').flush({
      entries: [{ term: 'APNAP', definition: 'y' }],
      total: 2,
    });
    f.detectChanges();
    expect(said(el(f))).toEqual([]);
    expect(el(f).textContent).toContain('APNAP');
  });

  it('Location picker: Try again shows it was pressed, then focus is on the search field', () => {
    TestBed.inject(MockStore).overrideSelector(selectUsername, 'me');
    const f = mount(LocationSelectComponent);
    document.body.appendChild(el(f));
    el(f).querySelector<HTMLButtonElement>('app-select-menu button')!.click();
    fail500('/api/storage-locations');
    f.detectChanges();
    const retry = () =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role=alert] button')).find((b) =>
        /again/.test(b.textContent!),
      );
    const button = retry()!;
    button.focus();
    button.click();
    f.detectChanges();
    expect(button.textContent!.trim()).toBe('Trying again…');
    expect(button.getAttribute('aria-busy')).toBe('true');
    request('/api/storage-locations').flush([]);
    f.detectChanges();
    expect(retry()).toBeUndefined();
    expect(document.activeElement!.tagName).toBe('INPUT');
    el(f).remove();
    f.destroy();
  });

  function comment(id: string) {
    return {
      commentId: id,
      forumPostId: 'post-1',
      deckId: 'deck-1',
      deckName: 'Deck',
      content: 'nice',
      createdAt: '2026-08-01T00:00:00Z',
      edited: false,
    };
  }

  function printing(scryfallId: string) {
    return { scryfallId, setCode: 'fdn', setName: 'Foundations', collectorNumber: '1' };
  }

  describe('after Try again works, focus stays on the screen', () => {
    /** Presses Try again from the keyboard, answers, and reports what has focus. */
    async function retried(
      f: ComponentFixture<unknown>,
      answer: () => void,
    ): Promise<HTMLElement | null> {
      const button = retryIn(el(f));
      expect(button).withContext('Try again').not.toBeNull();
      button.focus();
      button.click();
      f.detectChanges();
      // The panel stays up, busy, so focus is still on the button while the answer is out.
      expect(document.activeElement).toBe(button);
      answer();
      f.detectChanges();
      await new Promise((done) => setTimeout(done));
      expect(retryIn(el(f))).toBeNull();
      return document.activeElement === document.body
        ? null
        : (document.activeElement as HTMLElement);
    }

    const fault = (url: string) =>
      request(url).flush({}, { status: 500, statusText: 'Server Error' });

    it('Privacy settings: on the deck privacy button', async () => {
      const f = mount(AccountIdentityComponent);
      fault('/api/account/deck-privacy');
      f.detectChanges();
      const focused = await retried(f, () =>
        request('/api/account/deck-privacy').flush({ hideProfileDecks: false }),
      );
      expect(focused?.id).toBe('deck-privacy');
    });

    it('Hidden and blocked: on its heading', async () => {
      const f = mount(AccountSafetyComponent);
      fault('/api/safety/blocks');
      f.detectChanges();
      const focused = await retried(f, () => {
        request('/api/safety/blocks').flush([]);
        request('/api/safety/hidden').flush([]);
      });
      expect(focused?.id).toBe('account-safety-heading');
    });

    it('Manage locations: on its title', async () => {
      TestBed.inject(MockStore).overrideSelector(selectUsername, 'me');
      const f = mount(LocationManagerComponent);
      fault('/api/storage-locations');
      f.detectChanges();
      const focused = await retried(f, () => request('/api/storage-locations').flush([]));
      expect(focused?.id).toBe('lm-title');
      f.destroy();
    });

    it('Email verification: on its heading', async () => {
      const f = mount(EmailVerificationComponent);
      fault('/api/account');
      f.detectChanges();
      const focused = await retried(f, () =>
        request('/api/account').flush({ email: 'a@b.c', emailVerified: true }),
      );
      expect(focused?.tagName).toBe('H2');
    });

    it('Value history: on the chosen range', async () => {
      const f = mount(CollectionValueChartComponent, { collectionId: 'c1' });
      fault('/api/collections/c1/value-history');
      f.detectChanges();
      const focused = await retried(f, () =>
        request('/api/collections/c1/value-history').flush([]),
      );
      expect(focused?.getAttribute('aria-checked')).toBe('true');
    });

    it('A card’s history: inside the history panel', async () => {
      const f = mount(CardHistoryPanelComponent, { oracleId: 'o1' });
      fault('/api/cards/o1/history');
      f.detectChanges();
      const focused = await retried(f, () => request('/api/cards/o1/history').flush([]));
      expect(focused).toBe(el(f));
    });

    it('Keyword sheet: on the keyword’s name', async () => {
      const f = mount(KeywordSheetComponent);
      f.componentInstance.show('Flying');
      f.detectChanges();
      fault('/api/rules/keywords/Flying');
      f.detectChanges();
      const focused = await retried(f, () =>
        request('/api/rules/keywords/Flying').flush({
          name: 'Flying',
          category: 'Keyword Ability',
          rules: [],
        }),
      );
      expect(focused?.classList).toContain('kws-title');
      f.destroy();
    });

    it('AI insight: on the section’s label', async () => {
      const f = mount(ManaSuggestPanelComponent);
      const panel = f.componentInstance;
      f.componentRef.setInput('deck', { id: 'd1', format: 'commander', cards: [spell()] });
      panel.fineTuneState = 'error';
      panel['cdr'].markForCheck();
      f.detectChanges();
      const focused = await retried(f, () =>
        request('/api/decks/mana-tune').flush({ advice: [], landSuggestions: [] }),
      );
      expect(focused?.classList).toContain('mana-ai-header');
      f.destroy();
    });

    const spell = () => ({ board: 'main', cardDetails: makeCard(), quantity: 1 });
  });
});
