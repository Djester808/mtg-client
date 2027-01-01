import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { Location } from '@angular/common';
import { provideRouter } from '@angular/router';
import { ContentMenuComponent } from './content-menu.component';
import { ToastService } from '../../services/toast.service';
import { ContentKind } from '../../models/safety.models';
import { SignInOffer } from '../../services/sign-in-offer.service';

@Component({ standalone: true, template: '' })
class DeckBuilderStubComponent {}

describe('ContentMenuComponent (MtgEngine#139)', () => {
  let fixture: ComponentFixture<ContentMenuComponent>;
  let http: HttpTestingController;
  let toasts: string[];
  let removed: number;
  let blocked: boolean[];

  function create(kind: ContentKind, isBlocked = false) {
    fixture = TestBed.createComponent(ContentMenuComponent);
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('targetId', 'id-1');
    fixture.componentRef.setInput('author', 'alice');
    fixture.componentRef.setInput('blocked', isBlocked);
    fixture.componentInstance.removed.subscribe(() => removed++);
    fixture.componentInstance.blockedChange.subscribe((b) => blocked.push(b));
    fixture.detectChanges();
  }

  beforeEach(() => {
    toasts = [];
    removed = 0;
    blocked = [];
    TestBed.configureTestingModule({
      imports: [ContentMenuComponent, HttpClientTestingModule],
      // The deck builder, where Edit deck goes.
      providers: [provideRouter([{ path: 'deck/:id', component: DeckBuilderStubComponent }])],
    });
    http = TestBed.inject(HttpTestingController);
    const toast = TestBed.inject(ToastService);
    spyOn(toast, 'show').and.callFake((m: string) => (toasts.push(m), 0));
    spyOn(toast, 'error').and.callFake((m: string) => void toasts.push('ERR ' + m));
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  const trigger = () =>
    fixture.nativeElement.querySelector('.content-menu-btn') as HTMLButtonElement;
  const open = () => {
    trigger().click();
    fixture.detectChanges();
  };
  /** The open menu lives in <body>. */
  const items = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('.content-menu [role=menuitem]'));
  const item = (text: string) => items().find((b) => b.textContent!.includes(text))!;

  it('names what it acts on and opens a menu of report, hide and block for a comment', () => {
    create('Comment');
    expect(trigger().getAttribute('aria-label')).toBe('More actions for comment by alice');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    open();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(items().map((b) => b.textContent!.trim().replace(/\s+/g, ' '))).toEqual([
      'Report comment',
      'Hide this comment',
      'Block alice',
    ]);
  });

  // MtgEngine#732: the trigger is a control like the buttons beside it, `--ctl-h` on each side
  // (36 px with a mouse, 44 px on touch and on a phone), not a fixed 44 px tap target.
  // The token is set here because CI's headless Chrome reports no mouse, so it would read 44 px
  // there; playwright/content-menu-trigger.spec.ts measures a real mouse and a real touch screen.
  it('is a square of the control height, 36 px or 44 px', () => {
    const root = document.documentElement;
    const box = () => trigger().getBoundingClientRect();
    try {
      create('Post');
      for (const size of [36, 44]) {
        root.style.setProperty('--ctl-h', `${size}px`);
        expect(box().height).toBe(size);
        expect(box().width).toBe(size);
      }
    } finally {
      root.style.removeProperty('--ctl-h');
    }
  });

  it('offers no hide on a profile, and Unblock once the player is blocked', () => {
    create('Profile', true);
    expect(trigger().getAttribute('aria-label')).toBe("More actions for alice's profile");
    open();
    expect(items().map((b) => b.textContent!.trim().replace(/\s+/g, ' '))).toEqual([
      'Report profile',
      'Unblock alice',
    ]);
  });

  // MtgEngine#717: the author's menu replaces the Delete Post button that wrapped under Copy.
  describe("on the member's own post", () => {
    function createOwn(deckId: string | null = null) {
      create('Post');
      fixture.componentRef.setInput('own', true);
      fixture.componentRef.setInput('deckId', deckId);
      fixture.detectChanges();
    }

    const labels = () => items().map((b) => b.textContent!.trim());

    it('offers only Delete post without a deck the member owns, and names the post as theirs', () => {
      createOwn();
      expect(trigger().getAttribute('aria-label')).toBe('More actions for your deck');
      open();
      expect(labels()).toEqual(['Delete post']);
      expect(item('Delete post').classList).toContain('menu-item-danger');
    });

    // MtgEngine#733: the author can open the deck the post shares, in the deck builder.
    it('offers Edit deck first, then Delete post, when the member owns the deck', () => {
      createOwn('deck-9');
      open();
      expect(labels()).toEqual(['Edit deck', 'Delete post']);
      expect(item('Edit deck').classList).not.toContain('menu-item-danger');
      expect(item('Delete post').classList).toContain('menu-item-danger');
    });

    it("never offers Edit deck on someone else's post, whatever deck it is handed", () => {
      create('Post');
      fixture.componentRef.setInput('deckId', 'deck-9');
      fixture.detectChanges();
      open();
      expect(labels().map((l) => l.replace(/\s+/g, ' '))).toEqual([
        'Report deck',
        'Hide this deck',
        'Block alice',
      ]);
    });

    it('Edit deck closes the menu and opens the deck in the deck builder, sending nothing', async () => {
      createOwn('deck-9');
      let asked = 0;
      fixture.componentInstance.deleteRequested.subscribe(() => asked++);
      open();
      item('Edit deck').click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(TestBed.inject(Location).path()).toBe('/deck/deck-9');
      expect(items().length).toBe(0);
      expect(fixture.componentInstance.open).toBeFalse();
      // The page is being left: focus does not go back to a trigger that is about to go.
      expect(document.activeElement).not.toBe(trigger());
      expect(asked).toBe(0);
      http.expectNone(() => true);
    });

    it('the keyboard starts on Edit deck, and Down, Up, Home and End move between the two', () => {
      createOwn('deck-9');
      trigger().focus();
      open();
      const panel = document.querySelector<HTMLElement>('.content-menu')!;
      const press = (key: string) =>
        panel.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const focused = () => (document.activeElement as HTMLElement).textContent!.trim();
      expect(focused()).toBe('Edit deck');
      press('ArrowDown');
      expect(focused()).toBe('Delete post');
      press('ArrowDown');
      expect(focused()).toBe('Edit deck');
      press('ArrowUp');
      expect(focused()).toBe('Delete post');
      press('Home');
      expect(focused()).toBe('Edit deck');
      press('End');
      expect(focused()).toBe('Delete post');
    });

    // Two 44 px rows and a 2 px border: 90 px. Room of 98 px below (90 + gap + edge) fits it.
    it('sizes the open menu for its two items when it offers Edit deck', () => {
      const root = document.documentElement;
      try {
        createOwn('deck-9');
        const host = fixture.nativeElement as HTMLElement;
        host.style.position = 'fixed';
        Object.assign(host.style, { top: '200px', left: '0' });
        const r = trigger().getBoundingClientRect();
        root.style.setProperty('--safe-bottom', `${root.clientHeight - (r.bottom + 98)}px`);
        open();
        const panel = () => document.querySelector<HTMLElement>('.content-menu')!;
        expect(panel().style.bottom).toBe('');
        fixture.componentInstance.close(false);
        root.style.setProperty('--safe-bottom', `${root.clientHeight - (r.bottom + 97)}px`);
        open();
        expect(panel().style.top).toBe('');
      } finally {
        root.style.removeProperty('--safe-bottom');
      }
    });

    it('asks the host to delete, closes, and returns focus to the trigger; it sends nothing itself', () => {
      createOwn();
      let asked = 0;
      fixture.componentInstance.deleteRequested.subscribe(() => asked++);
      open();
      item('Delete post').click();
      fixture.detectChanges();
      expect(asked).toBe(1);
      expect(items().length).toBe(0);
      expect(document.activeElement).toBe(trigger());
      expect(removed).toBe(0);
      http.expectNone(() => true);
    });

    it('sizes the open menu for its one item', () => {
      createOwn();
      open();
      const panel = document.querySelector<HTMLElement>('.content-menu')!;
      expect(panel.getBoundingClientRect().height).toBeLessThan(60);
    });

    // Room for one 44 px row under the trigger, not for the reader's three: it opens below.
    it('opens under the trigger when the room below fits its one item', () => {
      createOwn();
      const host = fixture.nativeElement as HTMLElement;
      host.style.position = 'fixed';
      host.style.right = '0';
      // 70 px under the trigger, whatever its height.
      host.style.top = `${document.documentElement.clientHeight - trigger().offsetHeight - 70}px`;
      open();
      const panel = document.querySelector<HTMLElement>('.content-menu')!;
      expect(panel.style.bottom).toBe('');
      expect(parseFloat(panel.style.top)).toBeCloseTo(
        trigger().getBoundingClientRect().bottom + 4,
        0,
      );
    });

    // At 200% text the 200 px panel broke "Delete post" onto two lines with room to spare
    // (MtgEngine#717 review): the width follows the text size.
    it('widens with the text size so Delete post stays on one line', () => {
      const root = document.documentElement;
      root.style.setProperty('--text-scale', '2');
      try {
        createOwn();
        const host = fixture.nativeElement as HTMLElement;
        host.style.position = 'fixed';
        host.style.top = '0';
        host.style.right = '0';
        expect(root.clientWidth).toBeGreaterThan(420);
        open();
        const panel = document.querySelector<HTMLElement>('.content-menu')!;
        expect(panel.style.width).toBe('400px');
        // The label's own text node: one client rect per line it is drawn on.
        const label = Array.from(item('Delete post').childNodes).find((n) =>
          n.textContent!.includes('Delete post'),
        )!;
        const text = document.createRange();
        text.selectNodeContents(label);
        expect(text.getClientRects().length).toBe(1);
      } finally {
        root.style.removeProperty('--text-scale');
      }
    });
  });

  it('closes on a second click of the trigger and on a click elsewhere', () => {
    create('Post');
    open();
    open();
    expect(items().length).toBe(0);
    open();
    document.body.click();
    fixture.detectChanges();
    expect(items().length).toBe(0);
  });

  it('opens under the trigger with the right edges aligned', () => {
    create('Post');
    const host = fixture.nativeElement as HTMLElement;
    host.style.position = 'fixed';
    host.style.top = '0';
    host.style.right = '20px';
    const r = trigger().getBoundingClientRect();
    open();
    const menu = document.querySelector<HTMLElement>('.content-menu')!;
    expect(menu.parentElement).toBe(document.body);
    expect(parseFloat(menu.style.top)).toBeCloseTo(r.bottom + 4, 0);
    expect(menu.style.bottom).toBe('');
    expect(menu.style.transformOrigin).toBe('right top');
    expect(menu.style.width).toBe('200px');
    expect(parseFloat(menu.style.left)).toBeCloseTo(r.right - 200, 0);
    expect(menu.getBoundingClientRect().right).toBeCloseTo(r.right, 0);
  });

  it('follows the trigger when the page scrolls under an open menu', () => {
    create('Post');
    const host = fixture.nativeElement as HTMLElement;
    host.style.position = 'fixed';
    host.style.top = '0';
    host.style.right = '0';
    open();
    const menu = () => document.querySelector<HTMLElement>('.content-menu')!;
    const before = parseFloat(menu().style.top);
    host.style.top = '30px';
    document.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(parseFloat(menu().style.top)).toBeCloseTo(before + 30, 0);
    fixture.componentInstance.close(false);
    host.style.top = '60px';
    document.dispatchEvent(new Event('scroll'));
    expect(fixture.componentInstance.top).toBeCloseTo(before + 30, 0);
  });

  it('opens above the trigger when there is no room below', () => {
    create('Post');
    const host = fixture.nativeElement as HTMLElement;
    host.style.position = 'fixed';
    host.style.bottom = '0';
    host.style.right = '0';
    const r = trigger().getBoundingClientRect();
    open();
    const menu = document.querySelector<HTMLElement>('.content-menu')!;
    expect(menu.style.top).toBe('');
    expect(menu.style.transformOrigin).toBe('right bottom');
    expect(parseFloat(menu.style.bottom)).toBeCloseTo(
      document.documentElement.clientHeight - r.top + 4,
      0,
    );
  });

  describe('a trigger on the left, and the safe area', () => {
    const root = document.documentElement;
    const safe = (edge: string, px: number) => root.style.setProperty(`--safe-${edge}`, `${px}px`);
    const menu = () => document.querySelector<HTMLElement>('.content-menu')!;
    const place = (styles: Partial<CSSStyleDeclaration>) => {
      create('Comment');
      const host = fixture.nativeElement as HTMLElement;
      host.style.position = 'fixed';
      Object.assign(host.style, styles);
      return trigger().getBoundingClientRect();
    };

    afterEach(() =>
      ['top', 'right', 'bottom', 'left'].forEach((e) => root.style.removeProperty(`--safe-${e}`)),
    );

    it('opens rightward from a trigger on the left, left edges aligned', () => {
      const r = place({ top: '0', left: '20px' });
      open();
      expect(parseFloat(menu().style.left)).toBeCloseTo(r.left, 0);
      expect(menu().style.right).toBe('');
      expect(menu().style.transformOrigin).toBe('left top');
      expect(menu().getBoundingClientRect().left).toBeCloseTo(r.left, 0);
      expect(menu().style.width).toBe('200px');
      // Downward, it may grow to the foot of the safe area, less the 4px edge.
      expect(parseFloat(menu().style.maxHeight)).toBeCloseTo(
        root.clientHeight - 4 - (r.bottom + 4),
        0,
      );
    });

    it('keeps a left-edge menu off the glass and out of a left inset', () => {
      place({ top: '0', left: '0' });
      open();
      expect(menu().style.left).toBe('4px');
      fixture.componentInstance.close(false);
      safe('left', 40);
      open();
      expect(menu().style.left).toBe('44px');
    });

    it('keeps a right-edge menu out of a right inset', () => {
      safe('right', 30);
      place({ top: '0', right: '0' });
      open();
      expect(parseFloat(menu().style.left)).toBeCloseTo(root.clientWidth - 34 - 200, 0);
      expect(menu().getBoundingClientRect().right).toBeCloseTo(root.clientWidth - 34, 0);
    });

    it('narrows to the room it has rather than running off the screen', () => {
      safe('right', root.clientWidth - 150);
      place({ top: '0', left: '0' });
      open();
      expect(menu().style.left).toBe('4px');
      expect(menu().style.width).toBe('142px');
      expect(menu().getBoundingClientRect().right).toBeLessThanOrEqual(150 - 4 + 0.5);
    });

    it('measures the room for a right-aligned menu from the safe left edge', () => {
      safe('left', root.clientWidth - 200);
      place({ top: '0', right: '0' });
      open();
      expect(parseFloat(menu().style.left)).toBeCloseTo(root.clientWidth - 196, 0);
      expect(menu().style.width).toBe('192px');
    });

    it('opens above when a bottom inset leaves no room below, pinned by its bottom edge', () => {
      safe('bottom', root.clientHeight - 260);
      const r = place({ top: '200px', left: '0' });
      open();
      expect(menu().style.top).toBe('');
      expect(menu().style.transformOrigin).toBe('left bottom');
      expect(parseFloat(menu().style.bottom)).toBeCloseTo(root.clientHeight - r.top + 4, 0);
      // It may grow up to the top of the safe area, less the 4px edge, and no further.
      expect(parseFloat(menu().style.maxHeight)).toBeCloseTo(r.top - 4 - 4, 0);
    });

    it('stops an upward menu at the top inset', () => {
      safe('top', 60);
      safe('bottom', root.clientHeight - 260);
      const r = place({ top: '200px', left: '0' });
      open();
      expect(parseFloat(menu().style.maxHeight)).toBeCloseTo(r.top - 4 - (60 + 4), 0);
    });

    it('opens below when the top inset leaves less room above than below', () => {
      safe('top', 150);
      safe('bottom', root.clientHeight - 300);
      place({ top: '160px', left: '0' });
      open();
      expect(menu().style.bottom).toBe('');
    });

    // The room below is measured from the trigger's bottom edge, whatever the trigger's height
    // (`--ctl-h`, MtgEngine#732).
    it('opens below with exactly the room it needs, even with more above', () => {
      const r = place({ top: '200px', left: '0' });
      // 3 items of 44px, two gaps of 4px and a 2px border: 142px.
      safe('bottom', root.clientHeight - (r.bottom + 142));
      open();
      expect(menu().style.bottom).toBe('');
      expect(menu().style.top).toBe(`${r.bottom + 4}px`);
    });

    it('opens above when the room below is one pixel short and there is more above', () => {
      const r = place({ top: '200px', left: '0' });
      safe('bottom', root.clientHeight - (r.bottom + 141));
      open();
      expect(menu().style.top).toBe('');
    });

    it('opens below when the room is the same both ways', () => {
      // 100px above the trigger, 100px below it: neither fits, and below wins the tie.
      const r = place({ top: '100px', left: '0' });
      safe('bottom', root.clientHeight - (r.bottom + 100));
      open();
      expect(menu().style.bottom).toBe('');
      expect(menu().style.top).toBe(`${r.bottom + 4}px`);
    });

    /** A trigger whose centre is `offset` px right of the screen's middle. */
    const centred = (offset: number) => {
      const w = place({ top: '0', left: '0' }).width;
      (fixture.nativeElement as HTMLElement).style.left =
        `${root.clientWidth / 2 - w / 2 + offset}px`;
      return trigger().getBoundingClientRect();
    };

    it('treats a trigger centred on the screen as right-hand', () => {
      const r = centred(0);
      expect(r.left + r.width / 2).toBeCloseTo(root.clientWidth / 2, 0);
      open();
      expect(menu().style.transformOrigin).toBe('right top');
      expect(parseFloat(menu().style.left)).toBeCloseTo(r.right - 200, 0);
    });

    it('treats a trigger whose centre is just left of the middle as left-hand', () => {
      const r = centred(-1);
      open();
      expect(menu().style.transformOrigin).toBe('left top');
      expect(parseFloat(menu().style.left)).toBeCloseTo(r.left, 0);
    });

    it('sizes a profile menu, two items, for its own height', () => {
      create('Profile');
      const host = fixture.nativeElement as HTMLElement;
      host.style.position = 'fixed';
      Object.assign(host.style, { top: '200px', left: '0' });
      const r = trigger().getBoundingClientRect();
      // Two 44px items and a 2px border: 90px. Room of 98px below (90 + gap + edge) fits.
      safe('bottom', root.clientHeight - (r.bottom + 98));
      open();
      expect(menu().style.bottom).toBe('');
      fixture.componentInstance.close(false);
      safe('bottom', root.clientHeight - (r.bottom + 97));
      open();
      expect(menu().style.top).toBe('');
    });
  });

  it('gives focus back to the trigger when the menu closes from the keyboard', () => {
    create('Comment');
    open();
    (document.activeElement as HTMLElement | null)?.blur();
    fixture.componentInstance.close();
    expect(document.activeElement).toBe(trigger());
    open();
    (document.activeElement as HTMLElement | null)?.blur();
    fixture.componentInstance.close(false);
    expect(document.activeElement).not.toBe(trigger());
  });

  it('stays open on a click inside the menu that is not an item', () => {
    create('Comment');
    open();
    document.querySelector<HTMLElement>('.content-menu')!.click();
    fixture.detectChanges();
    expect(items().length).toBe(3);
    expect(fixture.componentInstance.open).toBeTrue();
  });

  it('stops following the page once closed, and when destroyed', () => {
    create('Post');
    const add = spyOn(document, 'addEventListener').and.callThrough();
    const remove = spyOn(document, 'removeEventListener').and.callThrough();
    open();
    expect(add).toHaveBeenCalledWith('scroll', jasmine.any(Function), true);
    const listener = add.calls.mostRecent().args[1];
    fixture.componentInstance.close(false);
    expect(remove).toHaveBeenCalledWith('scroll', listener, true);
    remove.calls.reset();
    fixture.componentInstance.ngOnDestroy();
    expect(remove).toHaveBeenCalledWith('scroll', listener, true);
  });

  it('a second Hide while the first is in flight sends nothing more', () => {
    create('Comment');
    open();
    item('Hide').click();
    fixture.detectChanges();
    expect(trigger().getAttribute('aria-disabled')).toBe('true');
    fixture.componentInstance.hide();
    http.expectOne('/api/safety/hidden/Comment/id-1').flush(null);
    fixture.detectChanges();
    expect(trigger().getAttribute('aria-disabled')).toBeNull();
  });

  it('a click on the trigger while a request is in flight opens no menu', () => {
    create('Profile', true);
    open();
    item('Unblock').click();
    fixture.detectChanges();
    open();
    expect(document.querySelector('.content-menu:not([data-leaving])')).toBeNull();
    http.expectOne('/api/safety/blocks/alice').flush(null);
  });

  it('keeps focus on the trigger while an unblock is in flight, and after it', () => {
    create('Profile', true);
    open();
    item('Unblock').click();
    fixture.detectChanges();
    expect(trigger().disabled).toBeFalse();
    expect(document.activeElement).toBe(trigger());
    http.expectOne('/api/safety/blocks/alice').flush(null);
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger());
  });

  it('keeps focus on the trigger while a confirmed block is in flight, and after it', () => {
    create('Profile');
    open();
    item('Block').click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
    fixture.detectChanges();
    expect(trigger().disabled).toBeFalse();
    expect(document.activeElement).toBe(trigger());
    http.expectOne('/api/safety/blocks/alice').flush(null);
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger());
  });

  it('a profile cannot be hidden, even by a direct call', () => {
    create('Profile');
    fixture.componentInstance.hide();
    http.expectNone('/api/safety/hidden/Profile/id-1');
    expect(removed).toBe(0);
  });

  it('cancelling the block confirmation gives focus back to the trigger', () => {
    create('Comment');
    open();
    item('Block').click();
    fixture.detectChanges();
    (document.activeElement as HTMLElement | null)?.blur();
    fixture.componentInstance.cancelDialog();
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger());
  });

  it('hides a comment, says how to bring it back, and tells the host it is gone', () => {
    create('Comment');
    open();
    item('Hide').click();
    const req = http.expectOne('/api/safety/hidden/Comment/id-1');
    expect(req.request.method).toBe('PUT');
    expect(removed).toBe(0);
    req.flush(null);
    expect(removed).toBe(1);
    expect(toasts).toEqual(['Hidden. Account & security can bring the comment back.']);
  });

  it('reports a failed hide and keeps the item', () => {
    create('Post');
    open();
    item('Hide').click();
    http
      .expectOne('/api/safety/hidden/Post/id-1')
      .flush(null, { status: 500, statusText: 'Server Error' });
    expect(removed).toBe(0);
    expect(toasts).toEqual(['That did not go through. Try again.']);
    expect(trigger().getAttribute('aria-disabled')).toBeNull();
  });

  // MtgEngine#1059: each kind of answer says what happened, never more than the API meant to.
  const offline = 'That did not go through. Check your connection and try again.';
  const retry = 'That did not go through. Try again.';
  const html = { 'content-type': 'text/html' };
  const answers: [string, number, unknown, Record<string, string>, string][] = [
    ['a refused request (400)', 400, { detail: 'You cannot hide your own.' }, {}, ''],
    ['a missing target (404)', 404, { detail: 'That content was not found.' }, {}, ''],
    ['a conflict (409)', 409, { detail: 'Not right now.' }, {}, ''],
    ['a rate limit (429)', 429, { detail: 'Too many requests. Try again in 9 seconds.' }, {}, ''],
    ['no connection', 0, null, {}, offline],
    ['a proxy in front of a stopped API', 502, '<html>Bad gateway</html>', html, offline],
    ['a crash (500)', 500, { detail: 'System.NullReferenceException' }, {}, retry],
    ['a text body that is not the API', 404, 'upstream says no', {}, retry],
  ];
  for (const [name, status, body, headers, text] of answers) {
    it(`says the right thing for ${name}`, () => {
      create('Post');
      open();
      item('Hide').click();
      http
        .expectOne('/api/safety/hidden/Post/id-1')
        .flush(body as object, { status, statusText: 'x', headers });
      expect(toasts).toEqual([text || (body as { detail: string }).detail]);
    });
  }

  it('puts focus back on the trigger after a failed hide', () => {
    create('Comment');
    open();
    item('Hide').focus();
    item('Hide').click();
    fixture.detectChanges();
    http.expectOne('/api/safety/hidden/Comment/id-1').flush(null, { status: 409, statusText: 'x' });
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger());
  });

  it('takes the old failure down when the action is tried again', () => {
    const toast = TestBed.inject(ToastService);
    (toast.show as jasmine.Spy).and.callThrough();
    let up: string[] = [];
    const watch = toast.toasts$.subscribe((t) => (up = t.map((x) => x.message)));
    create('Comment');
    const hide = () => {
      open();
      item('Hide').click();
      return http.expectOne('/api/safety/hidden/Comment/id-1');
    };
    hide().flush({ detail: 'First.' }, { status: 409, statusText: 'x' });
    expect(up).toEqual(['First.']);
    const second = hide();
    expect(up).toEqual([]);
    second.flush({ detail: 'Second.' }, { status: 409, statusText: 'x' });
    expect(up).toEqual(['Second.']);
    watch.unsubscribe();
  });

  it('blocks only after the confirmation, then removes the comment', () => {
    create('Comment');
    open();
    item('Block').click();
    fixture.detectChanges();
    http.expectNone('/api/safety/blocks/alice');
    const confirm = document.querySelector<HTMLButtonElement>('.confirm-ok')!;
    expect(document.querySelector('.confirm-subject')?.textContent).toContain('alice');
    confirm.click();
    const req = http.expectOne('/api/safety/blocks/alice');
    expect(req.request.method).toBe('PUT');
    req.flush(null);
    expect(blocked).toEqual([true]);
    expect(removed).toBe(1);
    expect(toasts).toEqual(['You blocked alice.']);
  });

  it('cancelling the block confirmation sends nothing', () => {
    create('Comment');
    open();
    item('Block').click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.confirm-cancel')!.click();
    fixture.detectChanges();
    expect(document.querySelector('[role=alertdialog] .confirm-ok')).toBeNull();
    expect(blocked).toEqual([]);
  });

  it('blocking from a profile keeps the profile on screen', () => {
    create('Profile');
    open();
    item('Block').click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
    http.expectOne('/api/safety/blocks/alice').flush(null);
    expect(blocked).toEqual([true]);
    expect(removed).toBe(0);
  });

  it('offers Sign in where an ended session refused an unblock', () => {
    create('Profile', true);
    open();
    item('Unblock').click();
    http
      .expectOne('/api/safety/blocks/alice')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(TestBed.inject(SignInOffer).refused()?.failure.message).toBe(
      'Sign in to unblock this player',
    );
  });

  it('unblocks straight away, with no confirmation', () => {
    create('Profile', true);
    open();
    item('Unblock').click();
    const req = http.expectOne('/api/safety/blocks/alice');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    expect(blocked).toEqual([false]);
    expect(toasts).toEqual(['You unblocked alice.']);
  });

  it('a sent report removes a comment but not a profile', () => {
    create('Comment');
    open();
    item('Report').click();
    fixture.detectChanges();
    expect(document.querySelector('app-report-dialog')).not.toBeNull();
    fixture.componentInstance.reported();
    fixture.detectChanges();
    expect(document.querySelector('app-report-dialog')).toBeNull();
    expect(removed).toBe(1);
    expect(toasts).toEqual(['Report sent. Thanks for flagging it.']);

    fixture.destroy();
    create('Profile');
    fixture.componentInstance.reported();
    expect(removed).toBe(1);
  });

  it('reports a profile by username', async () => {
    create('Profile');
    open();
    item('Report').click();
    fixture.detectChanges();
    await fixture.whenStable();
    document.querySelector<HTMLInputElement>('.report-reason input')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.report-send')!.click();
    const req = http.expectOne('/api/safety/reports');
    expect(req.request.body).toEqual(
      jasmine.objectContaining({ kind: 'Profile', targetId: 'alice', reason: 'Spam' }),
    );
    req.flush(null);
  });

  // MtgEngine#994: a block takes the player's comments off your own decks for everyone, and
  // while it stands they can't be reported.
  describe('what blocking does, and reporting first (MtgEngine#994)', () => {
    const lead = () => document.querySelector('.confirm-lead')!.textContent!.trim();
    const link = () => document.querySelector<HTMLButtonElement>('.confirm-link');
    const cancel = () => document.querySelector<HTMLButtonElement>('.confirm-cancel')!;
    const escape = () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
    };
    const note = () => document.querySelector('.confirm-note')?.textContent!.trim() ?? null;
    const BLOCK =
      "You won't see their decks or comments. They can't comment on your decks, " +
      'and their comments there are hidden from everyone until you unblock them in ' +
      "Account & security. They aren't told.";

    const openBlock = (kind: ContentKind) => {
      create(kind);
      document.body.appendChild(fixture.nativeElement);
      open();
      item('Block').click();
      fixture.detectChanges();
    };
    const sendReport = async () => {
      await fixture.whenStable();
      document.querySelector<HTMLInputElement>('.report-reason input')!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      document.querySelector<HTMLButtonElement>('.report-send')!.click();
      const req = http.expectOne('/api/safety/reports');
      expect(req.request.body).toEqual(
        jasmine.objectContaining({ kind: 'Comment', targetId: 'id-1' }),
      );
      req.flush(null);
      fixture.detectChanges();
    };

    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    it('opened from a comment, says so and offers to report that comment first', () => {
      openBlock('Comment');
      expect(lead()).toBe(BLOCK);
      expect(note()).toBe(
        "Report this comment first if a moderator should see it. You can't once they're blocked.",
      );
      expect(link()!.textContent!.trim()).toBe('Report this comment first');
      // Cancel still takes focus: Enter on arrival changes nothing.
      expect(document.activeElement).toBe(cancel());
    });

    for (const kind of ['Post', 'Profile'] as const) {
      it(`opened from a ${kind}, gives the advice without a report button`, () => {
        openBlock(kind);
        expect(lead()).toBe(BLOCK);
        expect(note()).toBe(
          "Report a comment of theirs first if a moderator should see it. You can't once they're blocked.",
        );
        expect(link()).toBeNull();
      });
    }

    it('opens the one report dialog for that comment, and Escape steps back to the question', () => {
      openBlock('Comment');
      link()!.click();
      fixture.detectChanges();
      expect(document.querySelectorAll('app-report-dialog').length).toBe(1);
      expect(document.querySelector('[role=alertdialog]')).toBeNull();
      expect(document.querySelector('.report-subject')!.textContent).toContain('alice');

      escape();
      expect(document.querySelector('app-report-dialog')).toBeNull();
      expect(document.querySelector('[role=alertdialog]')).not.toBeNull();
      expect(document.activeElement).toBe(link());

      escape();
      expect(document.querySelector('[role=alertdialog]')).toBeNull();
      expect(document.activeElement).toBe(trigger());
      expect(removed).toBe(0);
      http.expectNone(() => true);
    });

    it('a sent report returns to the question, without the advice, and Block still blocks', async () => {
      openBlock('Comment');
      link()!.click();
      fixture.detectChanges();
      await sendReport();
      expect(toasts).toEqual(['Report sent. Thanks for flagging it.']);
      // The comment stays on the page until the question is answered: its menu holds the dialog.
      expect(removed).toBe(0);
      expect(lead()).toBe(BLOCK);
      expect(note()).toBeNull();
      expect(link()).toBeNull();
      expect(document.activeElement).toBe(cancel());

      document.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
      fixture.detectChanges();
      expect(document.activeElement).toBe(trigger());
      http.expectOne('/api/safety/blocks/alice').flush(null);
      expect(blocked).toEqual([true]);
      expect(removed).toBe(1);
    });

    it('cancelling after a sent report takes the reported comment away', async () => {
      openBlock('Comment');
      link()!.click();
      fixture.detectChanges();
      await sendReport();
      cancel().click();
      fixture.detectChanges();
      expect(removed).toBe(1);
      expect(blocked).toEqual([]);
    });

    it('after a failed Block still knows the comment is reported', async () => {
      openBlock('Comment');
      link()!.click();
      fixture.detectChanges();
      await sendReport();
      document.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
      fixture.detectChanges();
      http
        .expectOne('/api/safety/blocks/alice')
        .flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();
      expect(removed).toBe(0);

      open();
      item('Block').click();
      fixture.detectChanges();
      expect(note()).toBeNull();
      expect(link()).toBeNull();
      cancel().click();
      expect(removed).toBe(1);
      expect(blocked).toEqual([]);
    });

    it('a report from the menu after that closes on Escape and asks nothing about blocking', () => {
      openBlock('Comment');
      link()!.click();
      fixture.detectChanges();
      escape();
      escape();
      open();
      item('Report').click();
      fixture.detectChanges();
      escape();
      expect(document.querySelector('[role=alertdialog]')).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });
  });
});
