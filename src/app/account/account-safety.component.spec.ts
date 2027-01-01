import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AccountSafetyComponent } from './account-safety.component';

const BLOCKS = [
  { username: 'alice', blockedAt: '2026-12-01T00:00:00Z' },
  { username: 'mallory', blockedAt: '2026-11-01T00:00:00Z' },
];
const HIDDEN = [
  {
    kind: 'Comment',
    id: 'c-1',
    postId: 'p-1',
    authorUsername: 'eve',
    excerpt: 'Buy cheap cards',
    hiddenAt: '2026-12-02T00:00:00Z',
  },
  {
    kind: 'Post',
    id: 'p-2',
    postId: 'p-2',
    authorUsername: 'eve',
    excerpt: 'Spam deck',
    hiddenAt: '2026-12-01T00:00:00Z',
  },
];

describe('AccountSafetyComponent (MtgEngine#139)', () => {
  let fixture: ComponentFixture<AccountSafetyComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AccountSafetyComponent, HttpClientTestingModule],
      providers: [provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AccountSafetyComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const load = (blocks: object[] = BLOCKS, hidden: object[] = HIDDEN) => {
    http.expectOne('/api/safety/blocks').flush(blocks);
    http.expectOne('/api/safety/hidden').flush(hidden);
    fixture.detectChanges();
  };
  const rows = () => Array.from(el.querySelectorAll('.safety-row')).map((r) => r.textContent!);
  const button = (label: string) =>
    el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it('says it is loading until both lists arrive', () => {
    expect(el.textContent).toContain('Loading');
    load();
    expect(el.textContent).not.toContain('Loading');
  });

  it('lists blocked players and hidden items, each linked to where it lives', () => {
    load();
    expect(rows().length).toBe(4);
    expect(rows()[0]).toContain('alice');
    expect(rows()[2]).toContain('Buy cheap cards');
    expect(rows()[2]).toContain('Comment by eve');
    expect(rows()[3]).toContain('Deck by eve');
    const links = Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/u/alice', '/u/mallory', '/forum/p-1', '/forum/p-2']);
  });

  it('says a block takes their comments off your decks for everyone (MtgEngine#994)', () => {
    load([], []);
    expect(el.querySelector('.safety-lead')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      "Blocked players' decks and comments don't appear for you in the forum, and they can't comment on your decks. " +
        'Their comments leave your decks for everyone until you unblock them. Nobody is told when you block, hide or report.',
    );
  });

  it('says in one line that nothing is blocked or hidden (MtgEngine#1200)', () => {
    load([], []);
    expect(el.textContent).toContain("You haven't blocked or hidden anything.");
    expect(el.querySelector('h3')).toBeNull();
  });

  it('keeps both headings when only one list is empty', () => {
    load([], HIDDEN);
    expect(el.textContent).toContain("You haven't blocked anyone.");
    fixture.destroy();
  });

  it('puts focus on that one line when the last row of all leaves', () => {
    load([BLOCKS[0]], []);
    expect(el.textContent).toContain('Nothing hidden.');
    button('Unblock alice').focus();
    button('Unblock alice').click();
    http.expectOne('/api/safety/blocks/alice').flush(null);
    fixture.detectChanges();
    expect(document.activeElement).toBe(el.querySelector('.safety-none p'));
  });

  it('unblocks one player and drops only that row', () => {
    load();
    button('Unblock alice').click();
    fixture.detectChanges();
    expect(button('Unblock alice').disabled).toBeTrue();
    expect(button('Unblock mallory').disabled).toBeFalse();
    const req = http.expectOne('/api/safety/blocks/alice');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    fixture.detectChanges();
    expect(rows().some((r) => r.includes('alice'))).toBeFalse();
    expect(rows().some((r) => r.includes('mallory'))).toBeTrue();
  });

  it('shows a hidden comment again', () => {
    load();
    button('Show comment again').click();
    const req = http.expectOne('/api/safety/hidden/Comment/c-1');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    fixture.detectChanges();
    expect(rows().some((r) => r.includes('Buy cheap cards'))).toBeFalse();
    expect(rows().some((r) => r.includes('Spam deck'))).toBeTrue();
  });

  describe('focus after a row leaves the list', () => {
    const remove = (label: string, url: string) => {
      button(label).focus();
      button(label).click();
      http.expectOne(url).flush(null);
      fixture.detectChanges();
    };
    const heading = (group: string) =>
      el.querySelector<HTMLElement>(`[data-safety-heading="${group}"]`)!;

    const THREE = [...BLOCKS, { username: 'trent', blockedAt: '2026-10-01T00:00:00Z' }];

    it('moves to the next row when a middle row is removed', () => {
      load(THREE);
      remove('Unblock mallory', '/api/safety/blocks/mallory');
      expect(document.activeElement).toBe(button('Unblock trent'));
    });

    it('moves to the next row when the first row is removed', () => {
      load(THREE);
      remove('Unblock alice', '/api/safety/blocks/alice');
      expect(document.activeElement).toBe(button('Unblock mallory'));
    });

    it('moves to the previous row when the last row is removed', () => {
      load(THREE);
      remove('Unblock trent', '/api/safety/blocks/trent');
      expect(document.activeElement).toBe(button('Unblock mallory'));
    });

    it('moves to the list heading when the list is now empty', () => {
      load([BLOCKS[0]], HIDDEN);
      remove('Unblock alice', '/api/safety/blocks/alice');
      expect(document.activeElement).toBe(heading('blocked'));
    });

    it('does the same for hidden items, within the hidden list', () => {
      const third = { ...HIDDEN[0], id: 'c-3', excerpt: 'Third' };
      load(BLOCKS, [HIDDEN[0], HIDDEN[1], third]);
      remove('Show deck again', '/api/safety/hidden/Post/p-2');
      expect(document.activeElement).toBe(el.querySelectorAll('[data-safety-action=hidden]')[1]);
      remove('Show comment again', '/api/safety/hidden/Comment/c-1');
      expect(document.activeElement).toBe(el.querySelector('[data-safety-action=hidden]'));
      remove('Show comment again', '/api/safety/hidden/Comment/c-3');
      expect(document.activeElement).toBe(heading('hidden'));
    });
  });

  it('keeps the row and says what failed when an undo fails', () => {
    load();
    button('Show deck again').click();
    http
      .expectOne('/api/safety/hidden/Post/p-2')
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(rows().some((r) => r.includes('Spam deck'))).toBeTrue();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(button('Show deck again').disabled).toBeFalse();
  });

  it('keeps a player blocked and says what failed when an unblock fails', () => {
    load();
    button('Unblock alice').click();
    http
      .expectOne('/api/safety/blocks/alice')
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(rows().some((r) => r.includes('alice'))).toBeTrue();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(button('Unblock alice').disabled).toBeFalse();
  });

  it('offers Try again when the lists do not load, and loads again', () => {
    const hidden = http.expectOne('/api/safety/hidden');
    http.expectOne('/api/safety/blocks').flush(null, { status: 500, statusText: 'Server Error' });
    expect(hidden.cancelled).toBeTrue();
    fixture.detectChanges();
    const panel = el.querySelector('app-load-error')!;
    expect(panel.textContent).toContain("Hidden and blocked didn't load");
    expect(panel.textContent).toContain('The server had a fault. Try again in a moment.');
    panel.querySelector('button')!.click();
    load();
    expect(rows().length).toBe(4);
  });
});
