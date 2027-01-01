import { expectRadioCycle } from '../../testing/radio-cycle.spec';
import { forumReducer } from '../../store/forum/forum.reducer';
import { DeckApiService } from '../../services/deck-api.service';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { DebugElement, NO_ERRORS_SCHEMA } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ContentMenuComponent } from '../../components/content-menu/content-menu.component';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { ForumActions } from '../../store/forum/forum.actions';
import { selectActiveForumPost } from '../../store/forum/forum.selectors';
import { selectIsLoggedIn, selectUsername } from '../../store/auth/auth.selectors';
import { provideHttpClient } from '@angular/common/http';
import { ForumDetailComponent } from './forum-detail.component';
import { ForumPostDetail, PublicDeckCard } from '../../models/forum.models';
import { CollectionCardDto } from '../../models/card.models';
import { CardType } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

function makeCollectionCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'cc-1',
    oracleId: 'oracle-1',
    scryfallId: null,
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '2024-01-01',
    cardDetails: makeCard(),
    board: 'main',
    ...overrides,
  };
}

/** A published deck's row: no notes, tags, condition, language or acquisition data (#24). */
function makePublicCard(overrides: Partial<PublicDeckCard> = {}): PublicDeckCard {
  return {
    id: 'cc-1',
    oracleId: 'oracle-1',
    scryfallId: null,
    quantity: 1,
    quantityFoil: 0,
    quantityEtched: 0,
    cardDetails: makeCard(),
    board: 'main',
    ...overrides,
  };
}

function makePost(overrides: Partial<ForumPostDetail> = {}): ForumPostDetail {
  return {
    id: 'post-1',
    deckId: 'deck-1',
    authorUsername: 'player1',
    deckName: 'My Deck',
    deckCoverUri: null,
    deckFormat: 'commander',
    commanderOracleId: null,
    commanderImageUri: null,
    commanderName: null,
    description: null,
    colorIdentity: ['R', 'G'],
    publishedAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    cards: [],
    comments: [],
    ...overrides,
  };
}

const INITIAL_STATE = {
  forum: {
    posts: [],
    activePost: null,
    loading: false,
    postLoading: false,
    publishing: [],
    error: null,
  },
  auth: { isLoggedIn: false, user: null, token: null, loading: false, error: null },
};

async function setup() {
  await TestBed.configureTestingModule({
    imports: [ForumDetailComponent, FormsModule, RouterModule.forRoot([])],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [
      provideMockStore({ initialState: INITIAL_STATE }),
      provideHttpClient(),
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of({ get: () => 'post-1' }) },
      },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(ForumDetailComponent);
  const component = fixture.componentInstance;
  fixture.detectChanges();
  return { component, fixture };
}

it('says how long to wait after a 429 on the forum post', async () => {
  const { fixture } = await setup();
  const forum = forumReducer(
    undefined,
    ForumActions.loadPostFailure({
      error: 'Too many requests. Try again in 37 seconds.',
      status: 429,
      id: 'post-1',
    }),
  );
  TestBed.inject(MockStore).setState({ ...INITIAL_STATE, forum });
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  expect(host.querySelector('app-load-error .empty-sub')!.textContent!.trim()).toBe(
    'Too many requests. Try again in 37 seconds.',
  );
});

for (const status of [404, 0, 503]) {
  it('offers the right recovery for forum post status ' + status, async () => {
    const { fixture } = await setup();
    const store = TestBed.inject(MockStore);
    const navigate = spyOn(TestBed.inject(Router), 'navigate');
    const dispatch = spyOn(store, 'dispatch');
    const failure = { error: 'server', status };
    const forum = forumReducer(undefined, ForumActions.loadPostFailure(failure));
    store.setState({ ...INITIAL_STATE, forum });
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.textContent).toContain(status === 404 ? 'Post not found' : "This post didn't load");
    const button = host.querySelector('app-load-error button') as HTMLButtonElement;
    expect(button?.textContent?.trim()).toBe(
      status === 404 ? 'Back to Community Decks' : 'Try again',
    );
    button.click();
    if (status === 404) expect(navigate).toHaveBeenCalledWith(['/community/forum']);
    else {
      expect(dispatch).toHaveBeenCalledWith(ForumActions.loadPost({ id: 'post-1' }));
      store.setState({
        ...INITIAL_STATE,
        forum: forumReducer(forum, ForumActions.loadPostSuccess({ post: makePost() })),
      });
      fixture.detectChanges();
      expect(host.querySelector('h1')?.textContent?.trim()).toBe('My Deck');
      expect(host.querySelector('app-load-error')).toBeNull();
    }
  });
}

// ── cardCount ─────────────────────────────────────────────────────────────────

describe('ForumDetailComponent — cardCount', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sums quantity and quantityFoil', async () => {
    const { component } = await setup();
    const card = makeCollectionCard({ quantity: 2, quantityFoil: 1 });
    expect(component.cardCount(card)).toBe(3);
  });

  it('returns quantity alone when foil is 0', async () => {
    const { component } = await setup();
    const card = makeCollectionCard({ quantity: 4, quantityFoil: 0 });
    expect(component.cardCount(card)).toBe(4);
  });
});

// ── getCurveData ──────────────────────────────────────────────────────────────

describe('ForumDetailComponent — getCurveData', () => {
  afterEach(() => TestBed.resetTestingModule());

  // The chart's palette is for categories; the curve's bars are one series (MtgEngine#730).
  it('draws every bar of the curve in the accent', async () => {
    const { component } = await setup();
    const colours = component.getCurveData(makePost()).map((bar) => bar.color);
    expect(colours).toEqual(Array(7).fill('var(--accent)'));
  });
});

// ── totalCards ────────────────────────────────────────────────────────────────

describe('ForumDetailComponent — totalCards', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sums all main board cards by default', async () => {
    const { component } = await setup();
    const post = makePost({
      cards: [
        makePublicCard({ id: 'c1', quantity: 2, quantityFoil: 0, board: 'main' }),
        makePublicCard({ id: 'c2', quantity: 1, quantityFoil: 1, board: 'main' }),
      ],
    });
    expect(component.totalCards(post)).toBe(4);
  });

  it('counts only the specified board', async () => {
    const { component } = await setup();
    const post = makePost({
      cards: [
        makePublicCard({ id: 'c1', quantity: 3, board: 'main' }),
        makePublicCard({ id: 'c2', quantity: 2, board: 'side' }),
      ],
    });
    expect(component.totalCards(post, 'side')).toBe(2);
    expect(component.totalCards(post, 'main')).toBe(3);
  });

  it('treats undefined board as main', async () => {
    const { component } = await setup();
    const card = makePublicCard({ quantity: 1, quantityFoil: 0 });
    (card as any).board = undefined;
    const post = makePost({ cards: [card] });
    expect(component.totalCards(post)).toBe(1);
  });
});

// ── board switch ──────────────────────────────────────────────────────────────

describe('ForumDetailComponent — board switch', () => {
  afterEach(() => TestBed.resetTestingModule());

  const mainAndMaybe = () =>
    makePost({
      cards: [
        makePublicCard({ id: 'c1', quantity: 3, board: 'main' }),
        makePublicCard({ id: 'c2', quantity: 0, quantityFoil: 0, board: 'side' }),
        makePublicCard({ id: 'c3', quantity: 2, board: 'maybe' }),
      ],
    });

  it('offers a board only once it holds a card, and counts each board', async () => {
    const { component } = await setup();
    const post = mainAndMaybe();
    expect(component.boards(post)).toEqual(['main', 'maybe']);
    expect(component.boardCounts(post)).toEqual({ main: 3, side: 0, maybe: 2 });
    const empty = makePost({ cards: [] });
    expect(component.boards(empty)).toEqual([]);
  });

  it('recounts when the post changes', async () => {
    const { component } = await setup();
    expect(component.boardCounts(mainAndMaybe()).maybe).toBe(2);
    const more = makePost({
      cards: [makePublicCard({ id: 'c9', quantity: 5, board: 'side' })],
    });
    expect(component.boards(more)).toEqual(['side']);
    expect(component.boardCounts(more)).toEqual({ main: 0, side: 5, maybe: 0 });
  });

  it('hands the switch the same boards and counts while the post is the same', async () => {
    // A fresh array or object on each check would re-render the switch on every change
    // detection pass.
    const { component } = await setup();
    const post = mainAndMaybe();
    expect(component.boards(post)).toBe(component.boards(post));
    expect(component.boardCounts(post)).toBe(component.boardCounts(post));
  });
});

// ── getGroups ─────────────────────────────────────────────────────────────────

describe('ForumDetailComponent — getGroups', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns empty array when no cards match active board', async () => {
    const { component } = await setup();
    const post = makePost({ cards: [] });
    expect(component.getGroups(post)).toHaveSize(0);
  });

  it('groups creatures into Creatures group', async () => {
    const { component } = await setup();
    const creature = makePublicCard({
      cardDetails: makeCard({ cardTypes: [CardType.Creature] }),
    });
    const post = makePost({ cards: [creature] });
    const groups = component.getGroups(post);
    expect(groups.some((g) => g.label === 'Creatures')).toBeTrue();
  });

  it('groups lands into Lands group', async () => {
    const { component } = await setup();
    const land = makePublicCard({
      cardDetails: makeCard({ cardTypes: [CardType.Land], manaCost: '', manaValue: 0 }),
    });
    const post = makePost({ cards: [land] });
    const groups = component.getGroups(post);
    expect(groups.some((g) => g.label === 'Lands')).toBeTrue();
  });

  it('puts cards with no matching type into Other group', async () => {
    const { component } = await setup();
    const other = makePublicCard({
      cardDetails: makeCard({ cardTypes: [] }),
    });
    const post = makePost({ cards: [other] });
    const groups = component.getGroups(post);
    expect(groups.some((g) => g.label === 'Other')).toBeTrue();
  });

  it('only includes cards matching activeTab board', async () => {
    const { component } = await setup();
    const mainCard = makePublicCard({
      id: 'main',
      board: 'main',
      cardDetails: makeCard({ cardTypes: [CardType.Creature] }),
    });
    const sideCard = makePublicCard({
      id: 'side',
      board: 'side',
      cardDetails: makeCard({ cardTypes: [CardType.Creature] }),
    });
    const post = makePost({ cards: [mainCard, sideCard] });
    component.activeTab = 'main';
    const groups = component.getGroups(post);
    const creatures = groups.find((g) => g.label === 'Creatures')!;
    expect(creatures.cards).toHaveSize(1);
    expect(creatures.cards[0].id).toBe('main');
  });

  it('group total reflects card quantities', async () => {
    const { component } = await setup();
    const card = makePublicCard({
      quantity: 3,
      quantityFoil: 1,
      cardDetails: makeCard({ cardTypes: [CardType.Instant] }),
    });
    const post = makePost({ cards: [card] });
    const groups = component.getGroups(post);
    const instants = groups.find((g) => g.label === 'Instants')!;
    // `totalCount` since the page moved onto CardGridFilterService's CardSection.
    expect(instants.totalCount).toBe(4);
  });
});

// ── viewMode ──────────────────────────────────────────────────────────────────

describe('ForumDetailComponent — viewMode', () => {
  // Signed out, a layout or sort choice is kept on the device. Only these specs choose one.
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('pref.guest.display');
  });

  it('defaults to list view', async () => {
    const { component } = await setup();
    expect(component.viewMode).toBe('list');
  });

  it('setViewMode switches to visual', async () => {
    const { component } = await setup();
    component.setViewMode('visual');
    expect(component.viewMode).toBe('visual');
  });

  it('setViewMode switches to text', async () => {
    const { component } = await setup();
    component.setViewMode('text');
    expect(component.viewMode).toBe('text');
  });

  it('setViewMode switches back to list', async () => {
    const { component } = await setup();
    component.setViewMode('visual');
    component.setViewMode('list');
    expect(component.viewMode).toBe('list');
  });

  it('restores a signed-out layout and sort on the next visit', async () => {
    const first = await setup();
    first.component.setViewMode('text');
    first.component.setSortMode('cmc');
    TestBed.resetTestingModule();
    const { component } = await setup();
    expect(component.viewMode).toBe('text');
    expect(component.sortMode).toBe('cmc');
  });
});

// ── card modal ────────────────────────────────────────────────────────────────

describe('ForumDetailComponent — card modal', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('openCard sets selectedCard', async () => {
    const { component } = await setup();
    const card = makeCollectionCard();
    component.openCard(card);
    expect(component.selectedCard).toBe(card);
  });

  it('closeCard clears selectedCard', async () => {
    const { component } = await setup();
    component.selectedCard = makeCollectionCard();
    component.closeCard();
    expect(component.selectedCard).toBeNull();
  });
});

// ── colorClass ────────────────────────────────────────────────────────────────

describe('ForumDetailComponent — colorClass', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('maps each color letter to its pip class', async () => {
    const { component } = await setup();
    expect(component.colorClass('W')).toBe('pip-w');
    expect(component.colorClass('U')).toBe('pip-u');
    expect(component.colorClass('B')).toBe('pip-b');
    expect(component.colorClass('R')).toBe('pip-r');
    expect(component.colorClass('G')).toBe('pip-g');
    expect(component.colorClass('C')).toBe('pip-c');
  });

  it('falls back to pip-c for unknown color', async () => {
    const { component } = await setup();
    expect(component.colorClass('X')).toBe('pip-c');
  });
});

// ── formatLabel ───────────────────────────────────────────────────────────────

describe('ForumDetailComponent — formatLabel', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('capitalises first letter', async () => {
    const { component } = await setup();
    expect(component.formatLabel('commander')).toBe('Commander');
  });

  it('returns empty string for null or undefined', async () => {
    const { component } = await setup();
    expect(component.formatLabel(null)).toBe('');
    expect(component.formatLabel(undefined)).toBe('');
  });
});

describe('Forum copy finish preservation', () => {
  it('shortens a long deck name to fit the limit with (Copy), without splitting a character', async () => {
    const { component } = await setup();
    const create = spyOn(TestBed.inject(DeckApiService), 'createDeck').and.returnValue(
      new Subject<any>(),
    );
    component.copyDeck(makePost({ deckName: 'd'.repeat(192) + '😀' + 'tail' }));
    expect(create.calls.first().args[0].name).toBe('d'.repeat(192) + ' (Copy)');
  });

  it('copies etched counts and starts each add only after the previous one completes', async () => {
    const { component } = await setup();
    const api = TestBed.inject(DeckApiService),
      router = TestBed.inject(Router);
    const create = spyOn(api, 'createDeck').and.returnValue(of({ id: 'copy' } as any));
    const first = new Subject<CollectionCardDto>();
    const add = spyOn(api, 'addCard').and.returnValues(first, of(makeCollectionCard()));
    spyOn(router, 'navigate').and.resolveTo(true);
    component.copyDeck(
      makePost({
        secondaryCommanderOracleId: 'partner',
        cards: [makePublicCard({ quantityEtched: 2 }), makePublicCard({ id: 'second' })],
      }),
    );
    expect(create.calls.first().args[0].secondaryCommanderOracleId).toBe('partner');
    expect(add.calls.count()).toBe(1);
    expect(add.calls.first().args[1].quantityEtched).toBe(2);
    // A copy is the deck list only: the author's notes are not in the public row, and the
    // add request does not carry a notes field at all (#24).
    expect('notes' in add.calls.first().args[1]).toBeFalse();
    first.next(makeCollectionCard());
    first.complete();
    expect(add.calls.count()).toBe(2);
    expect(router.navigate).toHaveBeenCalledWith(['/deck', 'copy']);
  });
});

describe('Forum detail report, hide and block (MtgEngine#139)', () => {
  // overrideSelector changes the shared memoized selector; undo it or later suites see this viewer.
  afterEach(() => {
    TestBed.inject(MockStore).resetSelectors();
    TestBed.resetTestingModule();
  });

  const comment = (id: string, authorUsername: string) => ({
    id,
    authorUsername,
    content: 'text',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
  });

  async function render(viewer: string | null) {
    await setup();
    const store = TestBed.inject(MockStore);
    store.overrideSelector(selectIsLoggedIn, viewer !== null);
    store.overrideSelector(selectUsername, viewer);
    store.overrideSelector(
      selectActiveForumPost,
      makePost({ comments: [comment('c1', 'player1'), comment('c2', 'bob')] }),
    );
    store.refreshState();
    const fixture = TestBed.createComponent(ForumDetailComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return {
      fixture,
      store,
      postMenu: () => el.querySelector('.post-menu'),
      commentMenus: () =>
        Array.from(el.querySelectorAll('.comment')).map((c) => !!c.querySelector('.comment-menu')),
    };
  }

  it('offers nothing to a signed-out reader', async () => {
    const page = await render(null);
    expect(page.postMenu()).toBeNull();
    expect(page.commentMenus()).toEqual([false, false]);
  });

  it("offers the menu on someone else's deck and comments, never on your own", async () => {
    const page = await render('bob');
    expect(page.postMenu()).not.toBeNull();
    expect(page.commentMenus()).toEqual([true, false]);
  });

  it("the deck's author gets the menu on the deck, for their own deck", async () => {
    const page = await render('player1');
    expect(page.postMenu()!.querySelector('.content-menu-btn')!.getAttribute('aria-label')).toBe(
      'More actions for your deck',
    );
    expect(page.commentMenus()).toEqual([false, true]);
  });

  // MtgEngine#733: the author's menu opens their deck in the deck builder, then Delete post. The
  // author keeps Copy to My Decks (a duplicate of their own deck is a legitimate copy), and their
  // own comments keep inline Edit and Delete.
  describe("the post's More menu", () => {
    async function openPostMenu(viewer: string) {
      const page = await render(viewer);
      const el = page.fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLButtonElement>('.post-menu .content-menu-btn')!.click();
      page.fixture.detectChanges();
      const items = Array.from(
        document.querySelectorAll<HTMLButtonElement>('.content-menu [role=menuitem]'),
      );
      return { ...page, el, items, labels: items.map((b) => b.textContent!.trim()) };
    }

    it('offers the author Edit deck and then Delete post, beside Copy to My Decks', async () => {
      const { el, labels } = await openPostMenu('player1');
      expect(labels).toEqual(['Edit deck', 'Delete post']);
      expect(el.querySelector('.header-actions .copy-deck-btn')).not.toBeNull();
      expect(el.querySelectorAll('.comment-actions .comment-action-btn').length).toBe(2);
    });

    it("Edit deck opens the post's own deck in the deck builder", async () => {
      const { items } = await openPostMenu('player1');
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      items.find((b) => b.textContent!.includes('Edit deck'))!.click();
      expect(navigate).toHaveBeenCalledOnceWith(['/deck', 'deck-1']);
    });

    it('offers a reader no Edit deck', async () => {
      const { labels } = await openPostMenu('bob');
      expect(labels.some((l) => l.includes('Edit deck'))).toBeFalse();
      expect(labels.length).toBe(3);
    });
  });

  const commentMenu = (fixture: { debugElement: DebugElement }, index = 0) =>
    fixture.debugElement
      .queryAll(By.css('.comment-menu'))
      [index].injector.get(ContentMenuComponent);

  it("a removed comment leaves the store; blocking its author drops the author's comments in place", async () => {
    const { fixture, store } = await render('alice');
    const dispatch = spyOn(store, 'dispatch');
    commentMenu(fixture).removed.emit();
    expect(dispatch).toHaveBeenCalledWith(
      ForumActions.commentHidden({ postId: 'post-1', commentId: 'c1' }),
    );
    commentMenu(fixture, 1).blockedChange.emit(true);
    expect(dispatch).toHaveBeenCalledWith(
      ForumActions.commentAuthorBlocked({ postId: 'post-1', username: 'bob' }),
    );
    expect(dispatch).not.toHaveBeenCalledWith(
      jasmine.objectContaining({ type: '[Forum] Load Post' }),
    );
    dispatch.calls.reset();
    commentMenu(fixture, 1).blockedChange.emit(false);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('moves focus to the Comments heading when the focused comment goes, not to <body>', async () => {
    const { fixture, store } = await render('bob');
    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.comment-menu .content-menu-btn')!;
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    commentMenu(fixture).removed.emit();
    store.overrideSelector(selectActiveForumPost, makePost({ comments: [comment('c2', 'bob')] }));
    store.refreshState();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));

    const heading = el.querySelector<HTMLElement>('.comments-heading')!;
    expect(trigger.isConnected).toBeFalse();
    expect(document.activeElement).toBe(heading);
    expect(heading.tabIndex).toBe(-1);
  });

  it('leaving a hidden deck refreshes the list and goes back to it', async () => {
    const { fixture, store } = await render('bob');
    const dispatch = spyOn(store, 'dispatch');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.componentInstance.leavePost();
    expect(dispatch).toHaveBeenCalledWith(ForumActions.loadPosts());
    expect(navigate).toHaveBeenCalledWith(['/community/forum']);
  });

  // A comment is gone for good once deleted, so one tap on Delete must not do it: it asks
  // first, in the shared dialog (MtgEngine#539). Only the confirmation dispatches.
  describe('Delete comment', () => {
    const deleteAction = ForumActions.deleteComment({ postId: 'post-1', commentId: 'c1' });

    async function tapDelete() {
      const ctx = await render('player1');
      const dispatch = spyOn(ctx.store, 'dispatch');
      const el = ctx.fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLButtonElement>('.comment-actions .danger')!.click();
      ctx.fixture.detectChanges();
      // The dialog re-parents itself to <body>.
      const dialog = () => document.querySelector<HTMLElement>('app-confirm-dialog [role]');
      return { ...ctx, dispatch, dialog };
    }

    it('sends nothing on the first tap and asks, with Cancel focused', async () => {
      const { dispatch, dialog } = await tapDelete();
      expect(dispatch).not.toHaveBeenCalledWith(deleteAction);
      expect(dialog()!.getAttribute('role')).toBe('alertdialog');
      expect(dialog()!.textContent).toContain('Delete comment?');
      expect(document.activeElement).toBe(
        document.querySelector('app-confirm-dialog .confirm-cancel'),
      );
    });

    it('deletes that comment once confirmed, and closes the question', async () => {
      const { fixture, dispatch, dialog } = await tapDelete();
      document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-ok')!.click();
      fixture.detectChanges();
      expect(dispatch).toHaveBeenCalledOnceWith(deleteAction);
      expect(dialog()).toBeNull();
    });

    it('keeps the comment when the question is cancelled', async () => {
      const { fixture, dispatch, dialog } = await tapDelete();
      document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-cancel')!.click();
      fixture.detectChanges();
      expect(dispatch).not.toHaveBeenCalledWith(deleteAction);
      expect(dialog()).toBeNull();
    });
  });

  // A post is gone for good once deleted. The native confirm() is not the app's dialog and
  // cannot be styled or tested, so Delete post, the author's More menu item, asks in the shared one
  // (MtgEngine#542, MtgEngine#717).
  describe('Delete post', () => {
    const deleteAction = ForumActions.deletePost({ id: 'post-1' });

    async function tapDeletePost() {
      const ctx = await render('player1');
      const dispatch = spyOn(ctx.store, 'dispatch');
      // The native dialog must never open: an unanswered one would block the browser.
      const nativeConfirm = spyOn(window, 'confirm').and.returnValue(true);
      const el = ctx.fixture.nativeElement as HTMLElement;
      const button = el.querySelector<HTMLButtonElement>('.post-menu .content-menu-btn')!;
      button.focus();
      button.click();
      ctx.fixture.detectChanges();
      Array.from(document.querySelectorAll<HTMLButtonElement>('.content-menu [role=menuitem]'))
        .find((b) => b.textContent!.includes('Delete post'))!
        .click();
      ctx.fixture.detectChanges();
      const dialog = () => document.querySelector<HTMLElement>('app-confirm-dialog [role]');
      return { ...ctx, dispatch, nativeConfirm, button, dialog };
    }

    it('sends nothing on the first tap and asks in the shared dialog, with Cancel focused', async () => {
      const { dispatch, nativeConfirm, dialog } = await tapDeletePost();
      expect(nativeConfirm).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalledWith(deleteAction);
      expect(dialog()!.getAttribute('role')).toBe('alertdialog');
      expect(dialog()!.textContent).toContain('Delete post?');
      expect(document.activeElement).toBe(
        document.querySelector('app-confirm-dialog .confirm-cancel'),
      );
    });

    it('deletes the post once confirmed, and closes the question', async () => {
      const { fixture, dispatch, dialog } = await tapDeletePost();
      document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-ok')!.click();
      fixture.detectChanges();
      expect(dispatch).toHaveBeenCalledOnceWith(deleteAction);
      expect(dialog()).toBeNull();
    });

    it('keeps the post when cancelled, and gives focus back to the More menu', async () => {
      const { fixture, dispatch, dialog, button } = await tapDeletePost();
      document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-cancel')!.click();
      fixture.detectChanges();
      expect(dispatch).not.toHaveBeenCalledWith(deleteAction);
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(button);
    });

    it('keeps the post on Escape, and gives focus back to the More menu', async () => {
      const { fixture, dispatch, dialog, button } = await tapDeletePost();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(dispatch).not.toHaveBeenCalledWith(deleteAction);
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(button);
    });
  });
});

describe('Forum detail public rows', () => {
  // One spec here clicks through the layouts, which a visitor keeps on the device.
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('pref.guest.display');
  });

  it('does not offer grouping by acquisition month, which a published deck does not carry', async () => {
    const { component } = await setup();
    expect(component.sortOptions.some((o) => o.value === 'month')).toBeFalse();
    expect(component.sortOptions.some((o) => o.value === 'type')).toBeTrue();
  });

  it('cycles through the published deck layouts', async () => {
    const { fixture, component } = await setup();
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      forum: { ...INITIAL_STATE.forum, activePost: makePost() },
    });
    component.viewMode = 'list';
    fixture.detectChanges();
    // Below $bp-wide the clusters are in a menu, and nothing hidden takes focus.
    fixture.nativeElement.querySelector('.cgf-menu-btn').click();
    fixture.detectChanges();
    expectRadioCycle(fixture, 'Layout', 3);
  });

  it('renders public rows through the shared grid without owner fields', async () => {
    const { component } = await setup();
    const post = makePost({
      cards: [
        makePublicCard({ id: 'p1', cardDetails: makeCard({ cardTypes: [CardType.Creature] }) }),
      ],
    });
    const row = component.getGroups(post)[0].cards[0];
    expect(row.id).toBe('p1');
    expect(row.notes).toBeNull();
    expect(row.priceUsdAtAdd).toBeUndefined();
    expect(row.finishData).toBeUndefined();
  });
});
