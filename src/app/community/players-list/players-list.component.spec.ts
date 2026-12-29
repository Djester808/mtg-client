import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { PlayersListComponent } from './players-list.component';
import { PlayerSummary } from '../../models/profile.models';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';

function player(overrides: Partial<PlayerSummary>): PlayerSummary {
  return {
    username: 'someone',
    displayName: null,
    tagline: null,
    avatarUrl: null,
    joinedAt: '2026-01-01T00:00:00Z',
    deckCount: 0,
    commentCount: 0,
    ...overrides,
  };
}

describe('PlayersListComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PlayersListComponent, HttpClientTestingModule],
      providers: [provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function load(players: PlayerSummary[]) {
    const fixture = TestBed.createComponent(PlayersListComponent);
    fixture.detectChanges();
    http.expectOne('/api/users').flush(players);
    fixture.detectChanges();
    return fixture;
  }

  it('retries the player list before suggesting a different search', () => {
    jasmine.clock().install();
    const fixture = TestBed.createComponent(PlayersListComponent);
    fixture.detectChanges();
    http
      .expectOne('/api/users')
      .flush(
        { detail: 'Too many requests. Try again in 37 seconds.' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.textContent).toContain("Players didn't load");
    expect(host.querySelector('app-load-error .empty-sub')?.textContent).toBe(
      'Too many requests. Try again in 37 seconds.',
    );
    expect(host.textContent).not.toContain('Try a different search');
    jasmine.clock().tick(37000);
    jasmine.clock().uninstall();
    host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    http.expectOne('/api/users').flush([]);
    fixture.detectChanges();
    expect(host.textContent).toContain('No players found');
    expect(host.textContent).toContain('Try a different search.');
  });

  it('lists players and shows a display name over the handle', () => {
    const fixture = load([player({ username: 'xX_bolt_Xx', displayName: 'Ravnica Rachel' })]);

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ravnica Rachel');
  });

  it('searches display names and taglines, not just usernames', () => {
    // Someone who set a display name is far more findable by it than by the handle they
    // registered with.
    const fixture = load([
      player({ username: 'aaa', displayName: 'Ravnica Rachel' }),
      player({ username: 'bbb', tagline: 'Group hug enjoyer' }),
      player({ username: 'ccc' }),
    ]);
    const page = fixture.componentInstance;

    page.searchQuery = 'rachel';
    expect(page.filteredPlayers.map((p) => p.username)).toEqual(['aaa']);

    page.searchQuery = 'hug';
    expect(page.filteredPlayers.map((p) => p.username)).toEqual(['bbb']);
  });

  it('sorts by decks, comments and name', () => {
    const fixture = load([
      player({ username: 'zoe', deckCount: 1, commentCount: 9 }),
      player({ username: 'amy', deckCount: 5, commentCount: 0 }),
    ]);
    const page = fixture.componentInstance;

    page.setSortBy('decks');
    expect(page.filteredPlayers[0].username).toBe('amy');

    page.setSortBy('comments');
    expect(page.filteredPlayers[0].username).toBe('zoe');

    page.setSortBy('name');
    expect(page.filteredPlayers[0].username).toBe('amy');
  });

  it('draws Sort as a radio group whose check, Tab stop and thumb follow the order chosen', () => {
    // MtgEngine#638: one order of three is a radio group named by its "Sort" caption; the
    // segmented control's thumb sits under the checked option.
    const fixture = load([player({ username: 'amy' })]);
    const root = fixture.nativeElement as HTMLElement;
    const group = radioGroup(root, 'Sort');
    expect(radios(group).map((r) => r.textContent!.trim())).toEqual(['Decks', 'Comments', 'A–Z']);
    expect(radios(group).map((r) => r.title)).toEqual([
      'Sort by most decks published',
      'Sort by most comments posted',
      'Sort alphabetically by username',
    ]);

    const states: unknown[] = [];
    const thumbs: string[] = [];
    const orders: string[] = [];
    for (const k of [0, 1, 2, 0]) {
      radios(group)[k].click();
      fixture.detectChanges();
      states.push(radioStates(group));
      thumbs.push(group.style.getPropertyValue('--seg-index'));
      orders.push(fixture.componentInstance.sortBy);
    }
    expect(states).toEqual([checkedAt(0, 3), checkedAt(1, 3), checkedAt(2, 3), checkedAt(0, 3)]);
    expect(thumbs).toEqual(['0', '1', '2', '0']);
    expect(orders).toEqual(['decks', 'comments', 'name', 'decks']);
  });

  it('chooses the next order with an arrow key and sorts the list by it', () => {
    const fixture = load([
      player({ username: 'zoe', deckCount: 1, commentCount: 9 }),
      player({ username: 'amy', deckCount: 5, commentCount: 0 }),
    ]);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    const group = radioGroup(root, 'Sort');
    radios(group)[0].focus();
    pressKey('ArrowRight');
    fixture.detectChanges();
    expect(radioStates(group)).toEqual(checkedAt(1, 3));
    expect(document.activeElement).toBe(radios(group)[1]);
    expect(fixture.componentInstance.filteredPlayers.map((p) => p.username)).toEqual([
      'zoe',
      'amy',
    ]);
    root.remove();
  });

  it('returns the same array instance until an input changes', () => {
    // The getter is bound by the template, so it runs on every change-detection pass.
    // Re-filtering and re-sorting the list each time is what the memo exists to stop.
    const fixture = load([player({ username: 'amy' }), player({ username: 'zoe' })]);
    const page = fixture.componentInstance;

    const first = page.filteredPlayers;
    expect(page.filteredPlayers).toBe(first);

    page.setSortBy('name');
    expect(page.filteredPlayers).not.toBe(first);
  });

  it('stops loading even when the request fails', () => {
    const fixture = TestBed.createComponent(PlayersListComponent);
    fixture.detectChanges();
    http.expectOne('/api/users').flush(null, { status: 500, statusText: 'Server Error' });

    expect(fixture.componentInstance.loading).toBeFalse();
  });
});
