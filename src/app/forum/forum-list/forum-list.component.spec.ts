import { expectRadioCycle } from '../../testing/radio-cycle.spec';
import { forumReducer } from '../../store/forum/forum.reducer';
import { ForumActions } from '../../store/forum/forum.actions';
import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { ForumListComponent } from './forum-list.component';
import { ForumPostSummary } from '../../models/forum.models';

function makePost(overrides: Partial<ForumPostSummary> = {}): ForumPostSummary {
  return {
    id: 'post-1',
    deckId: 'deck-1',
    authorUsername: 'player1',
    deckName: 'My Deck',
    deckCoverUri: null,
    deckFormat: 'commander',
    description: null,
    colorIdentity: ['R', 'G'],
    cardCount: 100,
    commentCount: 5,
    publishedAt: new Date().toISOString(),
    ...overrides,
  };
}

const INITIAL_STATE = {
  forum: {
    posts: [],
    activePost: null,
    loading: false,
    postLoading: false,
    publishLoading: false,
    error: null,
  },
  auth: { isLoggedIn: false, user: null, token: null, loading: false, error: null },
};

async function setup() {
  await TestBed.configureTestingModule({
    imports: [ForumListComponent, FormsModule, RouterModule.forRoot([])],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [provideMockStore({ initialState: INITIAL_STATE })],
  }).compileComponents();

  const fixture = TestBed.createComponent(ForumListComponent);
  const component = fixture.componentInstance;
  fixture.detectChanges();
  return { component, fixture };
}

for (const offset of [0, 50]) {
  it('retries Community Decks at offset ' + offset + ' and keeps existing decks', async () => {
    const { fixture } = await setup();
    const store = TestBed.inject(MockStore);
    const dispatch = spyOn(store, 'dispatch');
    const first = forumReducer(undefined, ForumActions.loadPostsSuccess({ posts: [makePost()] }));
    const failure = { error: 'offline', offset };
    const forum = forumReducer(first, ForumActions.loadPostsFailure(failure));
    store.setState({ ...INITIAL_STATE, forum });
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('.empty-title')?.textContent).toBe(
      offset ? "More decks didn't load" : "Decks didn't load",
    );
    const error = host.querySelector('app-load-error')!;
    const post = host.querySelector('.post-card, .post-row')!;
    expect(error.compareDocumentPosition(post) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      offset ? 0 : Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(host.textContent).not.toContain('No decks match');
    expect(host.textContent).toContain('My Deck');
    host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(dispatch).toHaveBeenCalledWith(
      offset ? ForumActions.loadMorePosts({ offset }) : ForumActions.loadPosts(),
    );
    store.setState({
      ...INITIAL_STATE,
      forum: forumReducer(forum, ForumActions.loadPostsSuccess({ posts: [], offset })),
    });
    fixture.detectChanges();
    expect(host.querySelector('app-load-error')).toBeNull();
    expect(host.textContent).toContain(offset ? 'My Deck' : 'No decks match your filters.');
  });
}

it('says no deck matches the filters when a refresh fails over cached decks (MtgEngine#915)', async () => {
  const { component, fixture } = await setup();
  const store = TestBed.inject(MockStore);
  const first = forumReducer(undefined, ForumActions.loadPostsSuccess({ posts: [makePost()] }));
  const forum = forumReducer(first, ForumActions.loadPostsFailure({ error: 'offline', offset: 0 }));
  store.setState({ ...INITIAL_STATE, forum });
  component.searchQuery = 'no such deck';
  component.cdr.markForCheck();
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  expect(host.querySelector('.empty-title')?.textContent).toBe("Decks didn't load");
  expect(host.textContent).toContain('No decks match your filters.');
});

// ── manaClass ────────────────────────────────────────────────────────────────

describe('ForumListComponent — manaClass', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns correct class for each color', async () => {
    const { component } = await setup();
    expect(component.manaClass('W')).toBe('ms-w');
    expect(component.manaClass('U')).toBe('ms-u');
    expect(component.manaClass('B')).toBe('ms-b');
    expect(component.manaClass('R')).toBe('ms-r');
    expect(component.manaClass('G')).toBe('ms-g');
    expect(component.manaClass('C')).toBe('ms-c');
  });

  it('falls back to ms-c for unknown color', async () => {
    const { component } = await setup();
    expect(component.manaClass('X')).toBe('ms-c');
  });
});

// ── colour toggles ───────────────────────────────────────────────────────────

describe('ForumListComponent — colour toggles', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function toggles() {
    await setup();
    const fixture = TestBed.createComponent(ForumListComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const buttons = () => Array.from(el.querySelectorAll('.ff-color-btn')) as HTMLElement[];
    return { fixture, buttons };
  }

  it('names each toggle by its colour from the shared vocabulary, without Multicolor', async () => {
    const { buttons } = await toggles();
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'White',
      'Blue',
      'Black',
      'Red',
      'Green',
      'Colorless',
    ]);
    expect(buttons()[2].querySelector('.ms')!.classList).toContain('ms-b');
  });

  it('marks only the pressed colour as pressed', async () => {
    const { fixture, buttons } = await toggles();
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(Array(6).fill('false'));
    buttons()[1].click();
    fixture.detectChanges();
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(fixture.componentInstance.selectedColors.has('U')).toBeTrue();
  });
});

// ── formatLabel ───────────────────────────────────────────────────────────────

describe('ForumListComponent — formatLabel', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('capitalises first letter', async () => {
    const { component } = await setup();
    expect(component.formatLabel('commander')).toBe('Commander');
    expect(component.formatLabel('standard')).toBe('Standard');
  });

  it('returns empty string for null', async () => {
    const { component } = await setup();
    expect(component.formatLabel(null)).toBe('');
  });
});

// ── timeAgo ───────────────────────────────────────────────────────────────────

describe('ForumListComponent — timeAgo', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns "just now" for dates within the last minute', async () => {
    const { component } = await setup();
    expect(component.timeAgo(new Date().toISOString())).toBe('just now');
  });

  it('returns minutes for dates within the last hour', async () => {
    const { component } = await setup();
    const d = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    expect(component.timeAgo(d)).toBe('5m ago');
  });

  it('returns hours for dates within the last day', async () => {
    const { component } = await setup();
    const d = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    expect(component.timeAgo(d)).toBe('3h ago');
  });

  it('returns days for dates within the last month', async () => {
    const { component } = await setup();
    const d = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    expect(component.timeAgo(d)).toBe('10d ago');
  });
});

// ── filteredPosts — search ────────────────────────────────────────────────────

describe('ForumListComponent — filteredPosts search', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns all posts when search is empty', async () => {
    const { component } = await setup();
    const posts = [makePost({ deckName: 'Burn' }), makePost({ id: 'p2', deckName: 'Control' })];
    component.searchQuery = '';
    expect(component.filteredPosts(posts)).toHaveSize(2);
  });

  it('filters by deck name (case-insensitive)', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ deckName: 'Burn Aggro' }),
      makePost({ id: 'p2', deckName: 'Control' }),
    ];
    component.searchQuery = 'burn';
    expect(component.filteredPosts(posts)).toHaveSize(1);
    expect(component.filteredPosts(posts)[0].deckName).toBe('Burn Aggro');
  });

  it('filters by author username (case-insensitive)', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ authorUsername: 'Alice' }),
      makePost({ id: 'p2', authorUsername: 'Bob' }),
    ];
    component.searchQuery = 'alice';
    expect(component.filteredPosts(posts)).toHaveSize(1);
    expect(component.filteredPosts(posts)[0].authorUsername).toBe('Alice');
  });

  it('returns empty array when no posts match search', async () => {
    const { component } = await setup();
    const posts = [makePost({ deckName: 'Burn' })];
    component.searchQuery = 'xyz';
    expect(component.filteredPosts(posts)).toHaveSize(0);
  });
});

// ── filteredPosts — color filter ──────────────────────────────────────────────

describe('ForumListComponent — filteredPosts color filter', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns all posts when no colors selected', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ colorIdentity: ['R'] }),
      makePost({ id: 'p2', colorIdentity: ['U', 'B'] }),
    ];
    expect(component.filteredPosts(posts)).toHaveSize(2);
  });

  // Was "keeps posts that include any selected color", which pinned the behaviour this
  // filter was reported for. Colour selection now means "within these colours" everywhere
  // — see utils/color-filter.ts.
  it('keeps only posts whose whole identity fits inside the selection', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'p1', colorIdentity: ['R', 'G'] }),
      makePost({ id: 'p2', colorIdentity: ['U', 'B'] }),
      makePost({ id: 'p3', colorIdentity: ['R'] }),
    ];
    component.toggleColor('R');
    // p1 is Gruul: it contains red, but Gruul is not a red deck.
    expect(component.filteredPosts(posts)).toHaveSize(1);
    expect(component.filteredPosts(posts)[0].id).toBe('p3');
  });

  it('matches posts with any of multiple selected colors (OR logic)', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'p1', colorIdentity: ['R'] }),
      makePost({ id: 'p2', colorIdentity: ['U'] }),
      makePost({ id: 'p3', colorIdentity: ['G'] }),
    ];
    component.toggleColor('R');
    component.toggleColor('U');
    expect(component.filteredPosts(posts)).toHaveSize(2);
  });

  it('toggleColor removes color when already selected', async () => {
    const { component } = await setup();
    component.toggleColor('R');
    expect(component.selectedColors.has('R')).toBeTrue();
    component.toggleColor('R');
    expect(component.selectedColors.has('R')).toBeFalse();
  });
});

// ── filteredPosts — format filter ─────────────────────────────────────────────

describe('ForumListComponent — filteredPosts format filter', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('filters by format (case-insensitive normalisation)', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'p1', deckFormat: 'commander' }),
      makePost({ id: 'p2', deckFormat: 'standard' }),
    ];
    component.toggleFormat('Commander');
    expect(component.filteredPosts(posts)).toHaveSize(1);
    expect(component.filteredPosts(posts)[0].id).toBe('p1');
  });

  it('excludes posts with null format when a format is selected', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'p1', deckFormat: null }),
      makePost({ id: 'p2', deckFormat: 'modern' }),
    ];
    component.toggleFormat('Modern');
    expect(component.filteredPosts(posts)).toHaveSize(1);
  });
});

// ── filteredPosts — sort ──────────────────────────────────────────────────────

describe('ForumListComponent — filteredPosts sort', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sorts by newest publishedAt by default', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'old', publishedAt: '2024-01-01T00:00:00Z' }),
      makePost({ id: 'new', publishedAt: '2024-06-01T00:00:00Z' }),
    ];
    const result = component.filteredPosts(posts);
    expect(result[0].id).toBe('new');
  });

  it('sorts by comment count descending when sortBy is comments', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'few', commentCount: 2 }),
      makePost({ id: 'many', commentCount: 10 }),
    ];
    component.setSortBy('comments');
    const result = component.filteredPosts(posts);
    expect(result[0].id).toBe('many');
  });

  it('reorders the list by the sort option picked by its label', async () => {
    await setup();
    const posts = [
      makePost({ deckName: 'Fresh', publishedAt: '2024-06-01T00:00:00Z', commentCount: 1 }),
      makePost({ deckName: 'Talked', publishedAt: '2024-03-01T00:00:00Z', commentCount: 9 }),
      makePost({ deckName: 'Big', publishedAt: '2024-01-01T00:00:00Z', cardCount: 250 }),
    ];
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      forum: { ...INITIAL_STATE.forum, posts },
    });
    const fixture = TestBed.createComponent(ForumListComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const firstAfter = (label: string) => {
      Array.from(el.querySelectorAll<HTMLButtonElement>('.ff-sort-btn'))
        .find((button) => button.textContent!.trim() === label)!
        .click();
      fixture.detectChanges();
      return el.querySelector('.post-deck-name')!.textContent!.trim();
    };

    expect(firstAfter('Most comments')).toBe('Talked');
    expect(firstAfter('Most cards')).toBe('Big');
    expect(firstAfter('Newest')).toBe('Fresh');
  });

  it('sorts by card count descending when sortBy is cards', async () => {
    const { component } = await setup();
    const posts = [
      makePost({ id: 'small', cardCount: 40 }),
      makePost({ id: 'large', cardCount: 100 }),
    ];
    component.setSortBy('cards');
    const result = component.filteredPosts(posts);
    expect(result[0].id).toBe('large');
  });
});

// ── clearFilters ──────────────────────────────────────────────────────────────

describe('ForumListComponent — clearFilters', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('resets all filter state', async () => {
    const { component } = await setup();
    component.searchQuery = 'burn';
    component.toggleColor('R');
    component.toggleFormat('Commander');
    component.clearFilters();
    expect(component.searchQuery).toBe('');
    expect(component.selectedColors.size).toBe(0);
    expect(component.selectedFormats.size).toBe(0);
  });

  it('hasActiveFilters is false after clearFilters', async () => {
    const { component } = await setup();
    component.searchQuery = 'test';
    component.clearFilters();
    expect(component.hasActiveFilters).toBeFalse();
  });

  it('hasActiveFilters is true when search is non-empty', async () => {
    const { component } = await setup();
    component.searchQuery = 'something';
    expect(component.hasActiveFilters).toBeTrue();
  });
});

describe('Forum filter identity', () => {
  it('reuses the sorted result until filter input changes', () => {
    const c = new ForumListComponent(
      { select: () => of([]) } as any,
      { markForCheck: () => undefined } as any,
    );
    const posts: ForumPostSummary[] = [];
    const first = c.filteredPosts(posts);
    expect(c.filteredPosts(posts)).toBe(first);
    c.searchQuery = 'new';
    expect(c.filteredPosts(posts)).not.toBe(first);
  });
});

it('moves through forum sort and layout separately with one Tab stop each', async () => {
  const { fixture, component } = await setup();
  component.filtersOpen = true;
  component.viewMode = 'grid';
  fixture.changeDetectorRef.markForCheck();
  fixture.detectChanges();
  expectRadioCycle(fixture, 'Sort', 3);
  expectRadioCycle(fixture, 'Layout', 2);
  localStorage.removeItem('forum-list-view');
});
