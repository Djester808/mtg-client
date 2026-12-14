import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ContentMenuComponent } from './content-menu.component';
import { ToastService } from '../../services/toast.service';
import { ContentKind } from '../../models/safety.models';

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
    TestBed.configureTestingModule({ imports: [ContentMenuComponent, HttpClientTestingModule] });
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

  it('offers no hide on a profile, and Unblock once the player is blocked', () => {
    create('Profile', true);
    expect(trigger().getAttribute('aria-label')).toBe("More actions for alice's profile");
    open();
    expect(items().map((b) => b.textContent!.trim().replace(/\s+/g, ' '))).toEqual([
      'Report profile',
      'Unblock alice',
    ]);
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
    expect(parseFloat(menu.style.right)).toBeCloseTo(
      document.documentElement.clientWidth - r.right,
      0,
    );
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
    expect(toasts).toEqual(['ERR That did not go through. Check your connection and try again.']);
    expect(trigger().disabled).toBeFalse();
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
    expect(document.querySelector('.confirm-ok')).toBeNull();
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
});
